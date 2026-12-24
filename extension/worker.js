importScripts(
  "shared.js",
  "provider.js",
  "analysis.js",
  "subtitles.js",
  "tasks.js",
  "adapters.js",
  "drive-formats.js",
);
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
  "application/ttml+xml": "ttml",
  "application/ttaf+xml": "ttml",
};
function publicIP(ip = "") {
  if (ip.includes(":")) {
    // 2000::/3 except 2001::/23, 2001:db8::/32, 2002::/16 and 3fff::/20.
    const [a, b] = ip.split(":").map((x) => parseInt(x || "0", 16));
    return (
      a >= 0x2000 &&
      a < 0x4000 &&
      !(
        (a === 0x2001 && (b < 0x200 || b === 0xdb8)) ||
        a === 0x2002 ||
        (a === 0x3fff && b < 0x1000)
      )
    );
  }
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
// A cached response has no IP. It must not lock a source already verified.
function merge(prev, x) {
  if (!prev) return x;
  const out = {
    ...prev,
    ...x,
    unverified: !!(prev.unverified && x.unverified),
  };
  if (prev.drive && x.drive) {
    delete out.access; // Remove cached data from releases before 1.15.2.
    const sameAccount =
      prev.drive.user === x.drive.user && prev.drive.key === x.drive.key;
    if (sameAccount) {
      // Keep the metadata for formats arriving in separate responses.
      // Keys are scoped to the same Drive file and account, not playback URLs.
      const formats = new Map();
      for (const { url, ...metadata } of [
        ...prev.drive.streams,
        ...x.drive.streams,
      ])
        formats.set(metadata.itag, metadata);
      out.drive = {
        ...prev.drive,
        ...x.drive,
        streams: [...formats.values()].slice(-40),
        duration: x.drive.duration || prev.drive.duration,
      };
    } else {
      delete out.name;
      if (x.name) out.name = x.name;
    }
  }
  return out;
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
importScripts("live.js", "diagnostics.js");
function warn(code) {
  console.warn(code);
}
function serialize(fn) {
  const result = queue.then(fn);
  queue = result.catch(() => {
    storageFailure();
    warn("ERR_STORAGE_FAILED");
  });
  return result;
}
async function badge(id, count) {
  const { badge: shown } = await L.get({ badge: true });
  if (!shown) count = 0;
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
        ...merge(prev, x),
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
    const { names } = old;
    const value = {
      items,
      frames,
      segments,
      ...(names && { names }),
      time: Date.now(),
    };
    try {
      await S.set({ [key]: value });
    } catch {
      storageFailure();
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
    if (batch.items.size) {
      Suggest.tell(id);
    }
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
  if (id < 0) return "noTab";
  if (d.type === "main_frame") clearTab(id);
  // Media of these services is never listed.
  if (providerOf(d.type === "main_frame" ? d.url : d.initiator))
    return "provider";
  if (d.statusCode < 200 || d.statusCode >= 300) return "http";
  if (d.url.length > 16384) return "invalid";
  const u = new URL(d.url);
  if (
    !["http:", "https:"].includes(u.protocol) ||
    u.username ||
    u.password ||
    u.hostname.endsWith(".local") ||
    /(^|\.)localhost$/i.test(u.hostname)
  )
    return "unsafe";
  if (d.ip && !publicIP(d.ip)) return "privateIP";
  if (!d.ip && (/^[\d.]+$/.test(u.hostname) || u.hostname.startsWith("[")))
    return "unsafe";
  if (d.type === "sub_frame") {
    const b = batchFor(id);
    if (Object.keys(b.frames).length < 60) b.frames[d.frameId] = u.origin;
  }
  const header = (n) =>
    d.responseHeaders?.find((h) => h.name.toLowerCase() === n)?.value || "";
  const mime = header("content-type").split(";")[0].trim().toLowerCase();
  const p = u.pathname.toLowerCase();
  if (mime === "text/html") return "html";
  // The sound of a post is listed, because its picture needs it.
  const audio =
    !mediaTag(d.url)?.video &&
    (/\.(m4a|cmfa|aac)$/.test(p) || /^audio\/(?!.*mpegurl)/.test(mime));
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
    return audio ? "audio" : "segment";
  }
  const ext = p.match(
    /\.(mp4|mov|m4v|webm|m3u8|mpd|vtt|webvtt|srt|ttml|dfxp)$/,
  )?.[1];
  const type =
    { m3u8: "hls", mpd: "dash", webvtt: "vtt", dfxp: "ttml" }[ext] ||
    mimeMap[mime] ||
    {
      "video/x-m4v": "m4v",
      "audio/x-mpegurl": "hls",
      "application/mpegurl": "hls",
      "application/webvtt": "vtt",
    }[mime] ||
    ext;
  if (!type) {
    // YouTube's own container. It holds pieces of a session, not a file and
    // not a playlist. Noted, so the popup can say why it has no source.
    if (mime === "application/vnd.yt-ump") {
      batchFor(id).segments.add([d.frameId, u.host, "own"].join("|"));
      return "ownFormat";
    }
    return d.type === "media" ? "unknown" : "other";
  }
  if (
    driveMedia(d.url) &&
    /^(https:\/\/)(drive|docs)\.google\.com(?:[/:]|$)/.test(d.initiator || "")
  )
    return "drivePart";
  const url = fileAddress(d.url);
  // The length of one piece is not the size of the file.
  const size =
    (url === d.url &&
      Number(
        header("content-range").split("/")[1] || header("content-length"),
      )) ||
    0;
  const item = {
    url,
    unverified: !d.ip,
    domain: u.host,
    type,
    mime,
    size,
    frame: d.frameId,
    parent: d.parentFrameId,
    at: Date.now(),
    lang: languageTag(header("content-language")),
    vi:
      /^vi\b/i.test(header("content-language")) ||
      /(?:^|[\/._?&=-])(vi|vie|vietnamese)(?:[\/._?&=-]|$)/i.test(u.href),
  };
  const b = batchFor(id);
  if (b.items.size >= 200 && !b.items.has(identity(item))) return "full";
  b.items.set(identity(item), merge(b.items.get(identity(item)), item));
  return type;
}
function onResponse(d) {
  let reason = "invalid";
  try {
    reason = detect(d);
  } catch {
    warn("ERR_INVALID_MEDIA_URL");
  }
  reportResponse(d, reason);
  if (reason !== "provider") Live.observe(d, reason, d.statusCode);
}
chrome.webRequest.onResponseStarted.addListener(onResponse, urls, [
  "responseHeaders",
]);
chrome.tabs.onRemoved.addListener((id) => {
  expireTrace(id);
  Live.clear(id);
  Suggest.forget(id);
  clearTab(id, true);
});
function alarm() {
  chrome.alarms
    .create("clean", { periodInMinutes: 5 })
    .catch(() => warn("ERR_STORAGE_FAILED"));
}
chrome.runtime.onInstalled.addListener((d) => {
  alarm();
  if (d?.reason === "install")
    chrome.tabs
      .create({ url: chrome.runtime.getURL("setup.html") })
      .catch(() => warn("ERR_STORAGE_FAILED"));
});
chrome.runtime.onStartup.addListener(alarm);
chrome.alarms.onAlarm.addListener(() =>
  serialize(async () => {
    expireTrace();
    Live.prune();
    const { ttl } = await L.get({ ttl: 60 });
    for (const [k, v] of Object.entries(await S.get(null))) {
      if (/^tab\d+$/.test(k) && Date.now() - v.time > ttl * 60000) {
        await S.remove(k);
        await badge(Number(k.slice(3)), 0);
      }
      if (
        /^(job|subs):/.test(k) &&
        !active(v.state) &&
        Date.now() - v.updated > 3600000
      )
        await S.remove(k);
    }
  }),
);
importScripts(
  "suggest.js",
  "player.js",
  "downloads.js",
  "drive.js",
  "links.js",
);
if (chrome.offscreen) importScripts("capture-worker.js");
