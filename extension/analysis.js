function bestVariant(variants = []) {
  const side = (v) => Math.min(v.width || v.height || 0, v.height || v.width || 0);
  return variants
    .filter((v) => !v.disabled)
    .sort(
      (a, b) =>
        side(b) - side(a) ||
        (Number(b.bandwidth) || 0) - (Number(a.bandwidth) || 0),
    )[0];
}
const CODECS = [
  [/^(avc1|avc3|h264)/, "video", "h264", "H.264"],
  [/^(hvc1|hev1|dvh1|dvhe|hevc)/, "video", "hevc", "HEVC"],
  [/^av01|^av1$/, "video", "av1", "AV1"],
  [/^(vp09|vp9)/, "video", "vp9", "VP9"],
  [/^(vp08|vp8)/, "video", "vp8", "VP8"],
  [/^mp4a\.(69|6b)/, "audio", "mp3", "MP3"],
  [/^mp4a/, "audio", "aac", "AAC"],
  [/^(ac-3|ec-3|opus|flac|vorbis|mp3)/, "audio", "", ""],
];
function readCodecs(value) {
  const out = { listed: !!value, codec: "unknown", video: "", audio: false };
  for (const c of String(value || "").split(",")) {
    const hit = CODECS.find(([re]) => re.test(c.trim().toLowerCase()));
    if (!hit) continue;
    if (hit[1] === "audio") out.audio = true;
    else [out.codec, out.video] = [hit[2], hit[3]];
  }
  return out;
}
// A manifest writes 60, 59.940 or 60000/1001.
function readFps(value) {
  const m = String(value || "").match(/^(\d+(?:\.\d+)?)(?:\/(\d+))?$/);
  const n = m ? m[1] / (m[2] || 1) : 0;
  return n > 0 && n <= 1000 ? Math.round(n * 100) / 100 : 0;
}
const NAMES = { 4320: "8K", 2160: "4K", 1440: "2K", 1080: "Full HD" };
Object.assign(NAMES, { 720: "HD", 480: "Tiêu chuẩn", 360: "Trung bình" });
// Portrait video is named by its short side, like landscape video.
function qualityName(v) {
  const lines = v.width && v.width < v.height ? v.width : v.height;
  return lines ? lines + "p" + (v.fps >= 48 ? Math.round(v.fps) : "") : "";
}
function qualityLabel(v) {
  const lines = v.width && v.width < v.height ? v.width : v.height;
  return [
    qualityName(v) || "Video",
    NAMES[lines],
    v.video,
    v.bandwidth && Math.round(v.bandwidth / 1000) + " kb/s",
    v.audio === "none" && "không có tiếng",
  ]
    .filter(Boolean)
    .join(" · ");
}
// Keep the best entry of each identical representation. Ids stay untouched
// because they are positions in the original playlist.
function dropRepeats(variants, keys) {
  const best = new Map();
  variants.forEach((v, i) => {
    const old = best.get(keys[i]);
    if (!old || v.bandwidth > old.bandwidth) best.set(keys[i], v);
  });
  return variants.filter((v, i) => best.get(keys[i]) === v);
}
function textTrack(format, name, lang, uris, extra = {}) {
  return {
    format,
    name: String(name || "").slice(0, 120),
    lang: languageTag(lang),
    kind: trackKind(name),
    uris,
    ...extra,
  };
}
function parseHls(text) {
  if (!text.trimStart().startsWith("#EXTM3U"))
    throw Error("ERR_MANIFEST_INVALID");
  if (/^#EXT-X-(SESSION-)?KEY:(?!METHOD=NONE(?:,|$))/im.test(text))
    throw Error("Luồng được bảo vệ hoặc mã hóa");
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  // A quoted value may contain commas, for example in a URI.
  const attr = (line, k) => {
    const m = line.match(new RegExp("[:,]" + k + '=(?:"([^"]*)"|([^,]*))'));
    return m?.[1] || m?.[2] || "";
  };
  const media = lines
    .filter((l) => l.startsWith("#EXT-X-MEDIA:"))
    .map((l) => ({
      type: attr(l, "TYPE"),
      group: attr(l, "GROUP-ID"),
      name: attr(l, "NAME"),
      lang: attr(l, "LANGUAGE"),
      uri: attr(l, "URI"),
      main: attr(l, "DEFAULT") === "YES",
    }));
  const tracks = media.map((m) =>
    [m.type, m.name, m.lang].filter(Boolean).join(" · "),
  );
  const audio = media.filter((m) => m.type === "AUDIO");
  const found = [],
    keys = [],
    children = media.filter((m) => m.uri).map((m) => m.uri);
  lines.forEach((line, i) => {
    if (!line.startsWith("#EXT-X-STREAM-INF:")) return;
    const [w, h] = attr(line, "RESOLUTION").split("x").map(Number);
    const codecs = readCodecs(attr(line, "CODECS"));
    const group = attr(line, "AUDIO");
    const linked = audio.filter((m) => group && m.group === group);
    const v = {
      id: String(found.length),
      width: w || 0,
      height: h || 0,
      fps: readFps(attr(line, "FRAME-RATE")),
      bandwidth:
        Number(attr(line, "AVERAGE-BANDWIDTH") || attr(line, "BANDWIDTH")) || 0,
      codec: codecs.codec,
      video: codecs.video,
      audio: linked.length
        ? linked.some((m) => m.uri)
          ? "separate"
          : "embedded"
        : codecs.listed
          ? codecs.audio
            ? "embedded"
            : "none"
          : "unknown",
    };
    v.label = qualityLabel(v);
    found.push(v);
    // The same video listed once per audio group, or once per backup server.
    const { id, bandwidth, ...same } = v;
    const next = lines.slice(i + 1).find(Boolean) || "#";
    const uri = next.startsWith("#") ? "#" + id : next;
    const full = v.height && bandwidth ? [same, bandwidth] : [uri, id];
    keys.push({ uri, full: JSON.stringify(full) });
  });
  let variants = dropRepeats(
    found,
    keys.map((k) => k.uri),
  );
  variants = dropRepeats(
    variants,
    variants.map((v) => keys[Number(v.id)].full),
  );
  let blocked = "";
  if (found.length)
    children.push(...lines.filter((t) => t && !t.startsWith("#")));
  else if (!text.includes("#EXT-X-ENDLIST"))
    blocked = "Chỉ hỗ trợ video đã kết thúc.";
  else if (
    /^#EXT-X-(BYTERANGE|DISCONTINUITY|GAP|PART|PART-INF|PRELOAD-HINT)(?=:|\s|$)|^#EXT-X-MAP:.*BYTERANGE/m.test(
      text,
    )
  )
    blocked = "Chưa hỗ trợ HLS chia byte hoặc ngắt quãng.";
  if (!variants.length)
    variants = [{ id: "0", audio: "unknown", label: "HLS · Chất lượng nguồn" }];
  const subs = media.filter((m) => m.type === "SUBTITLES" && m.uri);
  return {
    variants: variants.map((v) => ({ ...v, ...(found.length && keys[Number(v.id)]?.uri && !keys[Number(v.id)].uri.startsWith("#") ? { uri: keys[Number(v.id)].uri } : {}) })),
    tracks,
    children,
    blocked,
    kind: found.length ? "Master HLS" : "Playlist HLS",
    audios: audio
      .map((m, i) => ({ id: String(i), ...m }))
      .filter((m) => m.uri)
      .map(({ id, name, lang, main }) => ({
        id,
        name,
        lang: languageTag(lang),
        main,
      })),
    subtitles: subs.map((m) => textTrack("hls", m.name, m.lang, [m.uri])),
  };
}
function parseDash(text) {
  if (/<!DOCTYPE/i.test(text)) throw Error("XML không hỗ trợ");
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.documentElement.localName !== "MPD")
    throw Error("ERR_MANIFEST_INVALID");
  if (doc.getElementsByTagNameNS("*", "ContentProtection").length)
    throw Error("DASH có ContentProtection");
  const variants = [],
    tracks = [],
    audios = [],
    subtitles = [];
  let blocked = "";
  if (
    doc.documentElement.getAttribute("type") === "dynamic" ||
    doc.getElementsByTagNameNS("*", "Period").length !== 1
  )
    blocked = "Chỉ hỗ trợ DASH tĩnh có một Period.";
  const child = (node, name) =>
    [...node.children].find((t) => t.localName === name);
  // Companion merges SegmentTemplate from MPD, Period, AdaptationSet and Representation.
  const supported = (node) => {
    let media = false,
      init = false;
    for (; node; node = node.parentElement)
      for (const t of node.children)
        if (t.localName === "SegmentTemplate") {
          media ||= t.hasAttribute("media");
          init ||= t.hasAttribute("initialization");
        }
    return media && init;
  };
  let audio;
  for (const r of doc.getElementsByTagNameNS("*", "Representation")) {
    const set = r.parentElement;
    const get = (k) => r.getAttribute(k) || set.getAttribute(k) || "";
    const mime = get("mimeType");
    const kind = get("contentType") || mime.split("/")[0];
    const name = child(set, "Label")?.textContent.trim() || get("label");
    if (kind === "text" || /ttml|vtt/.test(mime + get("codecs"))) {
      const uris = [];
      let segmented = false;
      for (let n = r; n; n = n.parentElement) {
        const b = child(n, "BaseURL")?.textContent.trim();
        if (b) uris.unshift(b);
        segmented ||= !!(
          child(n, "SegmentTemplate") || child(n, "SegmentList")
        );
      }
      const plain =
        /^(text\/vtt|application\/(ttml|ttaf)\+xml|application\/x-subrip)$/;
      const role = [...set.children]
        .filter((t) => t.localName === "Role")
        .map((t) => t.getAttribute("value"));
      tracks.push(["SUBTITLES", name, get("lang")].filter(Boolean).join(" · "));
      subtitles.push(
        textTrack(
          /vtt/.test(mime) ? "vtt" : /ttml|ttaf/.test(mime) ? "ttml" : "mp4",
          name || (role.includes("caption") ? "Caption" : ""),
          get("lang"),
          uris,
          segmented || !uris.length || !plain.test(mime)
            ? { disabled: true }
            : {},
        ),
      );
    } else if (kind === "video" || get("height")) {
      const codecs = readCodecs(get("codecs"));
      variants.push({
        id: r.getAttribute("id") || "",
        width: Number(get("width")) || 0,
        height: Number(get("height")) || 0,
        fps: readFps(get("frameRate")),
        bandwidth: Number(get("bandwidth")) || 0,
        codec: codecs.codec,
        video: codecs.video,
        audio: codecs.audio ? "embedded" : codecs.listed ? "none" : "unknown",
        disabled: !supported(r),
      });
    } else {
      const label = [kind, get("lang"), Math.round(+get("bandwidth") / 1000)];
      tracks.push(label.filter(Boolean).join(" · ") + " kb/s");
      if (kind === "audio") {
        audio ??= r;
        if (supported(r))
          audios.push({
            id: r.getAttribute("id") || "",
            name,
            lang: languageTag(get("lang")),
            main: !audios.length,
            bandwidth: Number(get("bandwidth")) || 0,
          });
      }
    }
  }
  if (audio && !supported(audio) && !audios.length)
    blocked ||= "Âm thanh DASH không dùng SegmentTemplate được hỗ trợ.";
  for (const v of variants) {
    if (audios.length) v.audio = "separate";
    v.label = qualityLabel(v);
  }
  return {
    variants: dropRepeats(
      variants,
      variants.map(({ id, ...same }) => JSON.stringify([same, !id])),
    ),
    tracks,
    children: [],
    blocked,
    kind: "DASH",
    audios: audios.sort((a, b) => b.bandwidth - a.bandwidth),
    subtitles,
  };
}
// One entry for each language or name that a person can tell apart.
function audioChoices(audios = []) {
  const seen = new Set();
  return audios.filter((a) => {
    const k = JSON.stringify([a.name, a.lang]);
    return !seen.has(k) && seen.add(k);
  });
}
function parseMedia(type, text) {
  const r = type === "hls" ? parseHls(text) : parseDash(text);
  if (!r.variants.some((v) => !v.disabled))
    r.blocked ||= "Không có video với SegmentTemplate được hỗ trợ.";
  if (
    r.variants.length > 100 ||
    r.tracks.length > 100 ||
    r.children.length > 300
  )
    throw Error("ERR_UNSUPPORTED_FORMAT");
  r.tracks = r.tracks.map((s) => s.slice(0, 140));
  return r;
}
const MIMES =
  "application/vnd.apple.mpegurl application/x-mpegurl audio/mpegurl audio/x-mpegurl application/dash+xml video/mp2t video/mp4 audio/mp4 audio/m4a audio/x-m4a audio/mpeg audio/mp3 audio/x-mp3 audio/aac audio/x-aac application/octet-stream application/xml text/xml application/json text/html text/plain other missing".split(
    " ",
  );
// An error with facts for the popup and the report: words from fixed lists and
// numbers, never an address.
function requestError(url, stage, started, e, res) {
  const facts = { backend: "chrome", stage, requestMs: Date.now() - started };
  if (!res) return Object.assign(e, { failure: facts });
  if (res.type === "opaqueredirect")
    return Object.assign(Error("ERR_REDIRECT_BLOCKED"), {
      failure: { ...facts, redirects: 1 },
    });
  const { status } = res;
  const mime = (res.headers.get("content-type") || "missing")
    .split(";")[0]
    .trim()
    .toLowerCase();
  const wait = Number(res.headers.get("retry-after")) || 0;
  Object.assign(facts, {
    status,
    redirects: 0,
    mime: MIMES.includes(mime) ? mime : "other",
    ...(wait && { wait }),
  });
  let text = "HTTP " + status;
  if ([401, 403, 410].includes(status) && pastExpiry(url))
    text = "ERR_URL_EXPIRED";
  else if (
    [401, 403].includes(status) &&
    res.headers.get("cf-mitigated") === "challenge"
  ) {
    text = "ERR_ACCESS_DENIED";
    facts.reason = "challenge";
  } else if (status === 401 && res.headers.get("www-authenticate")) {
    text = "ERR_ACCESS_DENIED";
    facts.reason = "login";
  }
  return Object.assign(Error(text), { failure: facts });
}
// One more try for a lost connection or a busy server. A refusal is final.
const PASSING = [429, 500, 502, 503, 504];
async function readSource(url, observed = () => {}) {
  let res;
  for (let last = false; ; last = true) {
    const started = Date.now();
    let delay = 1000;
    try {
      res = await fetch(url, {
        credentials: "omit",
        redirect: "manual",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(15000),
      });
    } catch (e) {
      if (last || e?.name === "TimeoutError")
        throw requestError(url, "playlist", started, e);
      res = null;
    }
    if (res) {
      observed(res.status);
      if (res.ok) break;
      const e = requestError(url, "playlist", started, null, res);
      delay = Math.max(delay, (e.failure.wait || 0) * 1000);
      await res.body?.cancel();
      if (last || !PASSING.includes(res.status) || delay > 10000) throw e;
    }
    await new Promise((r) => setTimeout(r, delay));
  }
  const reader = res.body.getReader(),
    decoder = new TextDecoder();
  let size = 0,
    text = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) return text + decoder.decode();
    if ((size += value.length) > 4194304) {
      await reader.cancel();
      throw Error("Tệp vượt 4 MB");
    }
    text += decoder.decode(value, { stream: true });
  }
}
async function checkVideo(url) {
  const started = Date.now();
  const res = await fetch(url, {
    headers: { Range: "bytes=0-1048575" },
    redirect: "manual",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(15000),
  }).catch((e) => {
    throw requestError(url, "download", started, e);
  });
  if (!res.ok) {
    if (res.body) {
      const errorReader = res.body.getReader();
      try {
        const { value } = await errorReader.read();
        if (
          value &&
          new TextDecoder()
            .decode(value.slice(0, 4096))
            .includes("UserProjectAccountProblem")
        )
          throw Error("ERR_STORAGE_PROVIDER");
      } finally {
        await errorReader.cancel();
      }
    }
    throw requestError(url, "download", started, null, res);
  }
  const reader = res.body.getReader();
  let data = "";
  try {
    while (data.length < 1048576) {
      const { done, value } = await reader.read();
      if (done) break;
      data += new TextDecoder("latin1").decode(value);
    }
  } finally {
    await reader.cancel();
  }
  if (/pssh|encv|enca|<ContentProtection/.test(data))
    throw Error("ERR_PROTECTION_UNCONFIRMED");
  // A piece of an MP4 without its header opens in no player.
  if (
    /^(moof|styp|sidx|mdat)$/.test(data.slice(4, 8)) &&
    !data.includes("moov")
  )
    throw Error("ERR_ONLY_A_PIECE");
  if (!data || /^\s*(?:<|#EXTM3U)/.test(data))
    throw Error("Phản hồi không phải video trực tiếp");
}
