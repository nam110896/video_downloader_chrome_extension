// Playback metadata only; deliberately never reads currentSrc, manifests,
// private page objects, cookies, credentials, network entries or audio.
function playbackSnapshot() {
  const cap = (v, max) => Number.isFinite(v) && v > 0 && v <= max ? v : 0;
  const players = [...document.querySelectorAll("video")].slice(0, 40).map(v => {
    const r = v.getBoundingClientRect();
    return {
      width: cap(v.videoWidth, 32768),
      height: cap(v.videoHeight, 32768),
      duration: cap(v.duration, 864000),
      playing: !v.paused && !v.ended,
      position: cap(v.currentTime, 864000),
      live: v.duration === Infinity,
      ended: !!v.ended,
      visibleArea: Math.max(0, r.width) * Math.max(0, r.height),
      protected: !!v.mediaKeys,
    };
  });
  players.sort((a,b) =>
    Number(b.visibleArea > 0) - Number(a.visibleArea > 0) ||
    Number(b.playing) - Number(a.playing) ||
    b.visibleArea - a.visibleArea);
  return {title: String(document.title || "").slice(0, 300), player: players[0] || null};
}
function directQuality(item) {
  const tag = mediaTag(item.url);
  const w = Number(item.player?.width) || 0;
  const h = Number(item.player?.height) || 0;
  const lines = w && h ? Math.min(w,h) : h || tag?.lines || 0;
  return {w, h, lines, seconds: item.player?.duration || tag?.seconds || 0};
}
function directCandidates(items) {
  return items.filter(x => !excludedItem(x) && !x.unverified && !x.blockedByPlayer &&
    !stream(x) && !isAudio(x) && !isSub(x) && !inParts(x) &&
    mediaTag(x.url)?.part !== "audio" && !pastExpiry(x.url) &&
    ["mp4","webm","mov","m4v"].includes(x.type));
}
function highestDirect(items, ceiling = 0) {
  let rows = directCandidates(items);
  const rated = rows.filter(x => directQuality(x).lines > 0);
  if (rated.length) {
    rows = rated;
    if (ceiling > 0) {
      const fits = rows.filter(x => directQuality(x).lines <= ceiling);
      if (fits.length) rows = fits;
      else return rows.slice().sort((a,b) => directQuality(a).lines-directQuality(b).lines)[0];
    }
    return rows.slice().sort((a,b) => directQuality(b).lines-directQuality(a).lines ||
      Number(!!b.player?.playing)-Number(!!a.player?.playing))[0];
  }
  // No dimensions: do not infer quality from byte size or file extension.
  return rows.length === 1 ? rows[0] : undefined;
}
function formatVariant(v) {
  return {
    resolution: v.width && v.height ? v.width + " × " + v.height : qualityName(v) || "—",
    codec: v.video || v.codec && v.codec !== "unknown" && v.codec.toUpperCase() || "—",
    bitrate: v.bandwidth > 0 ? Math.round(v.bandwidth / 1000).toLocaleString("vi-VN") + " kb/s" : "—",
    audio: {embedded:"Gộp",separate:"Riêng",none:"Không có",unknown:"Chưa rõ"}[v.audio] || "Chưa rõ",
  };
}


// Identify a public YouTube watch page by its browser-visible address only.
// This is not an extractor or a media URL; provider exclusions remain unchanged.
function youtubePage(address) {
  try {
    const u = new URL(address);
    if (!/^https?:$/.test(u.protocol)) return null;
    const host = u.hostname.toLowerCase().replace(/\.$/, "");
    const regular = host === "youtube.com" || host.endsWith(".youtube.com");
    const embed = host === "youtube-nocookie.com" || host.endsWith(".youtube-nocookie.com");
    const short = host === "youtu.be";
    if (!regular && !embed && !short) return null;
    let kind = "Trang YouTube", raw = "";
    if (short) { raw = u.pathname.split("/")[1] || ""; kind = "Video"; }
    else if (regular && u.pathname === "/watch") { raw = u.searchParams.get("v") || ""; kind = "Video"; }
    else {
      const m = u.pathname.match(/^\/(shorts|live|embed)\/([^/]+)\/?$/);
      if (m) {
        raw = m[2];
        kind = { shorts:"Shorts", live:"Phát trực tiếp", embed:"Video nhúng" }[m[1]];
      }
    }
    const id = /^[A-Za-z0-9_-]{11}$/.test(raw) ? raw : "";
    return { kind, id, watch: !!id };
  } catch { return null; }
}
