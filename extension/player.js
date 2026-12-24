// Runs once on an explicit popup click in the isolated world of permitted frames.
function readPlayers() {
  return [...document.querySelectorAll("video")].slice(0, 20).map((v) => {
    const r = v.getBoundingClientRect();
    const style = getComputedStyle(v);
    const visible =
      r.width > 0 &&
      r.height > 0 &&
      style.visibility === "visible" &&
      style.opacity !== "0";
    const src = v.currentSrc || v.src || "";
    return {
      width: v.videoWidth,
      height: v.videoHeight,
      duration: Number.isFinite(v.duration) ? Math.round(v.duration) : 0,
      area: visible ? Math.round(r.width * r.height) : 0,
      playing: !v.paused && !v.ended,
      ready: v.readyState,
      protected: !!v.mediaKeys,
      blob: src.startsWith("blob:"),
      url: /^https?:/.test(src) && src.length <= 16384 ? src : "",
      tracks: [...v.querySelectorAll("track")]
        .filter((t) => ["subtitles", "captions"].includes(t.kind))
        .slice(0, 50)
        .map((t) => ({
          url: t.src,
          lang: t.srclang.slice(0, 40),
          label: t.label.slice(0, 120),
        })),
    };
  });
}
// A <track> element names its language. It may not have been requested yet.
function addTrack(items, t, frame) {
  const url = t.url.split("#")[0];
  const track = { lang: languageTag(t.lang), name: t.label };
  const old = items.find((x) => isSub(x) && x.frame === frame && x.url === url);
  if (old) old.track = track;
  else if (items.length < 200) {
    const u = new URL(url);
    const ext = u.pathname.toLowerCase().match(/\.(srt|ttml|dfxp)$/)?.[1];
    items.push({
      id: crypto.randomUUID(),
      url,
      domain: u.host,
      type: ext === "srt" ? "srt" : ext ? "ttml" : "vtt",
      mime: "",
      size: 0,
      frame,
      track,
    });
  }
}
async function scanPlayers(tabId) {
  if (!(await L.get({ enabled: true })).enabled) throw Error("ERR_DISABLED");
  const page = await chrome.tabs.get(tabId);
  let frames;
  try {
    frames = await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      func: readPlayers,
    });
  } catch {
    throw Error("ERR_FRAME_PERMISSION");
  }
  const found = frames
    .flatMap((f) =>
      (f.result || []).map((player) => ({ ...player, frame: f.frameId })),
    )
    .slice(0, 120);
  await flush(tabId);
  if ((await chrome.tabs.get(tabId)).url !== page.url)
    throw Error("ERR_INVALID_MEDIA_URL");
  return serialize(async () => {
    const key = "tab" + tabId;
    const data = (await jobFor(key)) || { items: [], frames: {}, segments: [] };
    for (const x of data.items) {
      delete x.player;
      delete x.guarded;
    }
    const summary = {
      frames: frames.length,
      videos: found.length,
      visible: 0,
      blob: 0,
      matched: 0,
      unmatched: 0,
      tracks: 0,
      protected: 0,
      at: Date.now(),
    };
    for (const video of found) {
      if (!video.area) continue;
      summary.visible++;
      for (const t of video.tracks || []) {
        if (!publicAddress(t.url)) continue;
        summary.tracks++;
        addTrack(data.items, t, video.frame);
      }
      if (video.protected) summary.protected++;
      if (video.blob) {
        summary.blob++;
        // The player uses keys, but which playlist it reads is not known.
        if (video.protected)
          for (const x of data.items)
            if (stream(x) && x.frame === video.frame) x.guarded = true;
        continue;
      }
      if (!video.url) continue;
      const u = new URL(video.url);
      if (u.username || u.password) continue;
      u.hash = "";
      const match = data.items.find(
        (x) =>
          x.frame === video.frame &&
          x.url.split("#")[0] === u.href &&
          !isSub(x),
      );
      if (!match) {
        summary.unmatched++;
        continue;
      }
      const { width, height, area, duration, playing, ready } = video;
      match.player = { width, height, area, duration, playing, ready };
      if (video.protected) match.blockedByPlayer = true;
      summary.matched++;
    }
    data.scan = summary;
    data.time = Date.now();
    await S.set({ [key]: data });
    return summary;
  });
}
