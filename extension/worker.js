importScripts("shared.js", "analysis.js");
const S = chrome.storage.session,
  L = chrome.storage.local;
const mimeMap = {
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "application/vnd.apple.mpegurl": "hls",
  "application/x-mpegurl": "hls",
  "audio/mpegurl": "hls",
  "application/dash+xml": "dash",
  "text/vtt": "vtt",
  "application/x-subrip": "srt",
};
function publicIP(ip = "") {
  if (ip.includes(":"))
    return /^[23][\da-f]{3}:/i.test(ip) && !/^200[12]:/i.test(ip);
  const [a, b] = ip.split(".").map(Number);
  return (
    a > 0 &&
    a < 224 &&
    ![10, 127].includes(a) &&
    !(
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && [0, 168].includes(b)) ||
      (a === 198 && [18, 19].includes(b))
    )
  );
}
async function fingerprint(url) {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(url),
  );
  return Array.from(new Uint8Array(hash), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
}
const pending = new Map();
let queue = Promise.resolve();
function warn(code) {
  console.warn(code);
}
function serialize(fn) {
  const result = queue.then(fn);
  queue = result.catch(() => warn("ERR_STORAGE_FAILED"));
  return result;
}
function badge(id, count) {
  return chrome.action
    .setBadgeText({ tabId: id, text: count ? String(count) : "" })
    .catch(() => warn("Tab closed"));
}
function clearTab(id, closed = false) {
  clearTimeout(pending.get(id)?.timer);
  pending.delete(id);
  return serialize(async () => {
    await S.remove("tab" + id);
    if (!closed) await badge(id, 0);
  });
}
function flush(id) {
  const batch = pending.get(id);
  if (!batch) return queue;
  pending.delete(id);
  clearTimeout(batch.timer);
  return serialize(async () => {
    const key = "tab" + id;
    const { enabled, limit } = await L.get({ enabled: true, limit: 200 });
    if (!enabled) return;
    const old = (await S.get(key))[key] || { items: [], frames: {} };
    const map = new Map(old.items.map((x) => [identity(x), x]));
    const frames = Object.fromEntries(
      Object.entries({ ...old.frames, ...batch.frames }).slice(-60),
    );
    for (const [k, x] of batch.items) {
      const prev = map.get(k);
      map.set(k, {
        ...prev,
        ...x,
        id: prev?.id || crypto.randomUUID(),
        iframe: frames[x.frame],
      });
    }
    const items = [...map.values()].slice(-Math.min(200, limit));
    const masters = items.filter((i) => i.childKeys?.length);
    if (masters.length)
      for (const item of items) {
        if (item.type !== "hls" || item.childKeys?.length) continue;
        const key = await fingerprint(item.url);
        item.group = masters.find(
          (i) => i.frame === item.frame && i.childKeys.includes(key),
        )?.id;
      }
    const segments = [
      ...new Set([...(old.segments || []), ...batch.segments]),
    ].slice(-40);
    if (
      !batch.items.size &&
      !Object.keys(batch.frames).length &&
      old.time > Date.now() - 30000 &&
      segments.every((s) => old.segments?.includes(s))
    )
      return;
    const value = { items, frames, segments, time: Date.now() };
    try {
      await S.set({ [key]: value });
    } catch {
      const all = await S.get(null);
      const oldest = Object.keys(all)
        .filter((k) => /^tab\d+$/.test(k) && k !== key)
        .sort((a, b) => all[a].time - all[b].time)[0];
      if (!oldest) throw Error("ERR_STORAGE_FAILED");
      await S.remove(oldest);
      await badge(Number(oldest.slice(3)), 0);
      await S.set({ [key]: value });
    }
    await badge(id, items.filter((x) => !isSub(x) && !x.group).length);
  });
}
function flushAll() {
  for (const id of pending.keys()) flush(id);
  return queue;
}
function batchFor(id) {
  if (!pending.has(id))
    pending.set(id, {
      items: new Map(),
      segments: new Set(),
      frames: {},
      timer: setTimeout(() => flush(id), 120),
    });
  return pending.get(id);
}
function detect(d) {
  const id = d.tabId;
  if (id < 0) return;
  if (d.type === "main_frame") {
    clearTab(id);
    return;
  }
  if (
    d.statusCode < 200 ||
    d.statusCode >= 300 ||
    !publicIP(d.ip) ||
    d.url.length > 16384
  )
    return;
  const u = new URL(d.url);
  if (
    !["http:", "https:"].includes(u.protocol) ||
    u.username ||
    u.password ||
    u.hostname.endsWith(".local")
  )
    return;
  if (d.type === "sub_frame") {
    const b = batchFor(id);
    if (Object.keys(b.frames).length < 60) b.frames[d.frameId] = u.origin;
    return;
  }
  const header = (n) =>
    d.responseHeaders?.find((h) => h.name.toLowerCase() === n)?.value || "";
  const mime = header("content-type").split(";")[0].trim().toLowerCase();
  const p = u.pathname.toLowerCase();
  if (mime === "text/html") return;
  const audio =
    /\.(m4a|cmfa|aac)$/.test(p) || /^audio\/(?!.*mpegurl)/.test(mime);
  if (
    audio ||
    /\.(ts|m4s|cmfv)$|\/(init|seg(ment)?|chunk|frag)[-_.\d].*\.mp4$/.test(p) ||
    ["video/mp2t", "video/iso.segment", "application/mp4-segment"].includes(
      mime,
    )
  ) {
    const b = batchFor(id);
    if (b.segments.size < 40)
      b.segments.add(
        [d.frameId, u.host, audio ? "audio" : "segment"].join("|"),
      );
    return;
  }
  const ext = p.match(/\.(mp4|mov|m4v|webm|m3u8|mpd|vtt|webvtt|srt)$/)?.[1];
  const type =
    { m3u8: "hls", mpd: "dash", webvtt: "vtt" }[ext] ||
    mimeMap[mime] ||
    {
      "video/x-m4v": "m4v",
      "audio/x-mpegurl": "hls",
      "application/mpegurl": "hls",
      "application/webvtt": "vtt",
    }[mime] ||
    ext;
  if (!type) return;
  const size =
    Number(header("content-range").split("/")[1] || header("content-length")) ||
    0;
  const item = {
    url: d.url,
    domain: u.host,
    type,
    mime,
    size,
    frame: d.frameId,
    parent: d.parentFrameId,
    vi:
      /^vi\b/i.test(header("content-language")) ||
      /(?:^|[\/._?&=-])(vi|vie|vietnamese)(?:[\/._?&=-]|$)/i.test(u.href),
  };
  const b = batchFor(id);
  if (b.items.size < 200) b.items.set(identity(item), item);
}
chrome.webRequest.onResponseStarted.addListener(
  (d) => {
    try {
      detect(d);
    } catch {
      warn("ERR_INVALID_MEDIA_URL");
    }
  },
  { urls: ["http://*/*", "https://*/*"] },
  ["responseHeaders"],
);
chrome.tabs.onRemoved.addListener((id) => clearTab(id, true));
function alarm() {
  chrome.alarms
    .create("clean", { periodInMinutes: 5 })
    .catch(() => warn("ERR_STORAGE_FAILED"));
}
chrome.runtime.onInstalled.addListener(alarm);
chrome.runtime.onStartup.addListener(alarm);
chrome.alarms.onAlarm.addListener(() =>
  serialize(async () => {
    const { ttl } = await L.get({ ttl: 60 });
    for (const [k, v] of Object.entries(await S.get(null))) {
      if (/^tab\d+$/.test(k) && Date.now() - v.time > ttl * 60000) {
        await S.remove(k);
        await badge(Number(k.slice(3)), 0);
      }
      if (
        k.startsWith("job:") &&
        !active(v.state) &&
        Date.now() - v.updated > 3600000
      )
        await S.remove(k);
    }
  }),
);
importScripts("downloads.js");
