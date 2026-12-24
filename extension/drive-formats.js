// What the player of Google Drive offers for one file, and what the answer of
// Google about downloading means. No network in this file.
const DRIVE = {
  ALLOWED: "DOWNLOAD_ALLOWED",
  RESTRICTED: "DOWNLOAD_RESTRICTED",
  AUTH: "AUTH_REQUIRED",
  UNKNOWN: "PERMISSION_UNKNOWN",
};
const DRIVE_REASONS = {
  [DRIVE.RESTRICTED]: "ERR_DRIVE_DENIED",
  [DRIVE.AUTH]: "ERR_DRIVE_LOGIN",
  [DRIVE.UNKNOWN]: "ERR_DRIVE_UNKNOWN",
};
// Every reader goes through here. A missing or strange record means that the
// permission is unknown: neither granted nor refused.
function driveAccess(access) {
  if (!access)
    return { state: DRIVE.UNKNOWN, error: "", pending: true, ready: false };
  const state = Object.values(DRIVE).includes(access.state)
    ? access.state
    : DRIVE.UNKNOWN;
  const error = access.error || DRIVE_REASONS[state] || "";
  return {
    ...access,
    state,
    error,
    pending: false,
    ready: state === DRIVE.ALLOWED && !error,
  };
}
// The official pages of a file: "download" or "view".
function driveAddress(page, { id, user, key }) {
  const down = page === "download";
  const url = new URL(
    down ? "/uc" : "/file/d/" + id + "/view",
    "https://drive.google.com",
  );
  url.search = new URLSearchParams({
    ...(down && { export: "download", id }),
    ...(user && { authuser: user }),
    ...(key && { resourcekey: key }),
  });
  return url.href;
}
const ITAGS = {
  18: [360, "av"],
  22: [720, "av"],
  37: [1080, "av"],
  59: [480, "av"],
  133: [240, "video"],
  134: [360, "video"],
  135: [480, "video"],
  136: [720, "video"],
  137: [1080, "video"],
  139: [0, "audio"],
  140: [0, "audio"],
  141: [0, "audio"],
  160: [144, "video"],
  249: [0, "audio"],
  250: [0, "audio"],
  251: [0, "audio"],
  264: [1440, "video"],
  266: [2160, "video"],
  298: [720, "video"],
  299: [1080, "video"],
};
// The address stays exactly as the player got it.
function driveMedia(url) {
  try {
    const u = new URL(url);
    return (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.port &&
      u.href.length <= 16384 &&
      /(^|\.)(googlevideo\.com|googleusercontent\.com|drive\.google\.com)$/.test(
        u.hostname,
      ) &&
      /\/videoplayback(\/|$)/.test(u.pathname)
    );
  } catch {
    return false;
  }
}
// The player's own small requests repeat what the Drive entry already lists.
const withoutParts = (items) =>
  items.some((x) => x.drive)
    ? items.filter((x) => x.drive || !driveMedia(x.url))
    : items;
function driveStream(f, group) {
  const meta = f.transcodeMetadata || {};
  if (!driveMedia(f.url)) return null;
  const query = new URL(f.url).searchParams;
  const mime = String(f.mimeType || meta.mimeType || query.get("mime") || "");
  const itag = Number(f.itag || query.get("itag")) || 0;
  const [lines = 0, known] = ITAGS[itag] || [];
  const codecs = [
    mime.match(/codecs="?([^"]*)/)?.[1],
    meta.videoCodecString,
    meta.audioCodecString,
  ]
    .filter(Boolean)
    .join(",");
  const read = readCodecs(codecs);
  const kind =
    group === "av"
      ? "av"
      : /^audio/.test(mime)
        ? "audio"
        : read.video
          ? read.audio
            ? "av"
            : "video"
          : read.audio
            ? "audio"
            : known || (/^video/.test(mime) ? "video" : "");
  if (!kind || !itag) return null;
  const n = (...list) => {
    const v = Math.round(Number(list.find((x) => Number(x) > 0)) || 0);
    return whole(v, 1e14) ? v : 0;
  };
  const webm = /webm/.test(mime);
  return {
    itag,
    url: f.url,
    kind,
    width: kind === "audio" ? 0 : n(f.width, meta.width),
    height: kind === "audio" ? 0 : n(f.height, meta.height, lines),
    fps: kind === "audio" ? 0 : n(f.fps, meta.videoFps),
    video: kind === "audio" ? "" : read.video,
    bandwidth: n(f.averageBitrate, f.bitrate, meta.bitrate),
    size: n(f.contentLength, meta.contentLength, query.get("clen")),
    ext: webm
      ? kind === "audio"
        ? "weba"
        : "webm"
      : kind === "audio"
        ? "m4a"
        : "mp4",
    expires: n(query.get("expire")) * 1000,
  };
}
// Google has answered in two shapes so far. Both are read.
function parsePlayback(text) {
  const root = JSON.parse(text.replace(/^\)\]\}'\s*/, ""));
  const media = root.mediaStreamingData || {};
  const inner = media.serializedHouseBrandPlayerResponse;
  const player =
    (typeof inner === "string" ? JSON.parse(inner) : inner)?.streamingData ||
    {};
  const own = media.formatStreamingData || {};
  const seen = new Set();
  const streams = [
    [player.formats, "av"],
    [own.progressiveTranscodes, "av"],
    [player.adaptiveFormats, ""],
    [own.adaptiveTranscodes, ""],
  ]
    .flatMap(([list, group]) =>
      (Array.isArray(list) ? list : []).map((f) => driveStream(f, group)),
    )
    .filter((s) => s && !seen.has(s.itag) && seen.add(s.itag))
    .slice(0, 40);
  const about = root.mediaMetadata || {};
  const ms = Number([...(player.formats || [])][0]?.approxDurationMs) || 0;
  return {
    title: typeof about.title === "string" ? about.title.slice(0, 200) : "",
    duration: Math.round(parseFloat(about.duration) || ms / 1000) || 0,
    streams,
  };
}
// One entry for each picture height, highest first. A file that already has
// sound needs no merging, so it wins over a separate pair of the same height.
function driveChoices(streams = []) {
  const best = (list) =>
    [...list].sort(
      (a, b) =>
        (b.video === "H.264") - (a.video === "H.264") ||
        b.bandwidth - a.bandwidth ||
        b.size - a.size,
    )[0];
  const sounds = streams.filter((s) => s.kind === "audio");
  const soundFor = (s) => {
    const web = (x) => /^web/.test(x.ext);
    const same = sounds.filter((x) => web(x) === web(s));
    return best(same.length ? same : sounds);
  };
  const out = [];
  const heights = new Set(
    streams.filter((s) => s.kind !== "audio").map(linesOf),
  );
  for (const lines of [...heights].sort((a, b) => b - a)) {
    const here = streams.filter(
      (s) => s.kind !== "audio" && linesOf(s) === lines,
    );
    const whole = best(here.filter((s) => s.kind === "av"));
    const picture = whole || best(here);
    const sound = whole ? null : soundFor(picture);
    const parts = [picture, sound].filter(Boolean);
    out.push({
      id: "v" + picture.itag,
      lines,
      parts,
      size: parts.every((s) => s.size)
        ? parts.reduce((n, s) => n + s.size, 0)
        : 0,
      label: [
        qualityName(picture) || "Video",
        NAMES[lines],
        picture.video,
        !whole && (sound ? "tự ghép tiếng" : "không có tiếng"),
      ]
        .filter(Boolean)
        .join(" · "),
    });
  }
  const sound = best(sounds);
  if (sound)
    out.push({
      id: "audio",
      lines: 0,
      parts: [sound],
      size: sound.size,
      label: "Chỉ tiếng · " + (sound.ext === "weba" ? "WebM" : "M4A"),
    });
  return out;
}
