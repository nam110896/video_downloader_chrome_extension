// Only one tab is measured at a time. No request bodies, headers, hosts or URLs in reports.
let trace = null,
  traceTimer,
  storageFaults = 0,
  unassigned = 0;
const duration = 10 * 60 * 1000;
const traceKey = "diagnostic-v1";
let traceWrites = Promise.resolve();
function storageFailure() {
  storageFaults++;
}
const restored = S.get(traceKey)
  .then((data) => {
    const old = data[traceKey];
    if (old && old.until > Date.now()) {
      trace = old;
      trace.counts.restarts = (trace.counts.restarts || 0) + 1;
    }
  })
  .catch(storageFailure);
function saveTrace() {
  clearTimeout(traceTimer);
  traceTimer = null;
  traceWrites = traceWrites
    .then(() => (trace ? S.set({ [traceKey]: trace }) : S.remove(traceKey)))
    .catch(storageFailure);
  return traceWrites;
}
function note(id, reason, meta) {
  if (id < 0 || !trace || trace.tab !== id || Date.now() > trace.until) return;
  const c = trace.counts;
  const bump = (k) => {
    c[k] = (c[k] || 0) + 1;
  };
  bump(reason);
  if (meta) {
    bump("responses");
    if (meta.frame > 0) bump("inFrame");
    if (meta.cache) bump("cached");
    if (meta.candidate) bump("candidates");
    if (meta.status === 403 || meta.status === 401) bump("denied");
    if (!meta.hasIP) bump("noIP");
    if (
      [
        "other",
        "html",
        "http",
        "unsafe",
        "privateIP",
        "invalid",
        "full",
        "segment",
        "audio",
        "unknown",
        "provider",
      ].includes(reason)
    )
      bump("filtered");
    if (
      meta.candidate ||
      meta.kind === "media" ||
      meta.kind === "main_frame" ||
      meta.kind === "sub_frame" ||
      meta.status >= 400
    ) {
      trace.recent.push({ ...meta, reason });
      trace.recent = trace.recent.slice(-12);
    }
  }
  if (!traceTimer) traceTimer = setTimeout(saveTrace, 600);
}
function record(id, reason, meta) {
  if (id < 0) return;
  if (trace) note(id, reason, meta);
  else if (!loaded) restored.then(() => note(id, reason, meta));
}
let loaded = false;
restored.then(() => {
  loaded = true;
});
function beforeRequest(d) {
  Live.nav(d);
  record(d.tabId, "requests");
}
function onFailure(d) {
  if (!providerOf(d.initiator) && !providerOf(d.url)) Live.observe(d, "", 0);
  record(d.tabId, "networkErrors");
  if (d.type === "sub_frame") record(d.tabId, "frameErrors");
  if (d.type === "media") record(d.tabId, "mediaErrors");
  if (d.error === "net::ERR_CONNECTION_REFUSED") record(d.tabId, "refused");
  if (d.error === "net::ERR_BLOCKED_BY_CLIENT")
    record(d.tabId, "clientBlocked");
}
const urls = { urls: ["http://*/*", "https://*/*"] };
chrome.webRequest.onBeforeRequest.addListener(beforeRequest, urls);
chrome.webRequest.onErrorOccurred.addListener(onFailure, urls);
function reportResponse(d, reason) {
  if (d.tabId < 0) {
    if (trace && Date.now() <= trace.until) unassigned++;
    return;
  }
  if (loaded && trace?.tab !== d.tabId) return;
  const raw = d.responseHeaders
    ?.find((h) => h.name.toLowerCase() === "content-type")
    ?.value?.split(";")[0]
    .trim()
    .toLowerCase();
  const mime = [
    "video/mp4",
    "audio/mp4",
    "audio/mpeg",
    "audio/aac",
    "video/mp2t",
    "video/webm",
    "application/octet-stream",
    "application/dash+xml",
    "application/vnd.apple.mpegurl",
    "application/x-mpegurl",
    "text/html",
    "text/plain",
    "text/vtt",
    "application/json",
    "application/vnd.yt-ump",
  ].includes(raw)
    ? raw
    : raw
      ? "other"
      : "missing";
  const candidate =
    d.type === "media" ||
    [
      "mp4",
      "mov",
      "webm",
      "m4v",
      "m4a",
      "mp3",
      "aac",
      "hls",
      "dash",
      "srt",
      "vtt",
      "audio",
      "segment",
      "unknown",
    ].includes(reason) ||
    /^(video|audio)\//.test(raw || "") ||
    /mpegurl|dash\+xml/.test(raw || "") ||
    /\.(mp4|m3u8|mpd|webm|m4v|m4s|ts)(?:[?#]|$)/i.test(d.url);
  record(d.tabId, reason, {
    frame: d.frameId,
    kind: d.type,
    status: d.statusCode || 0,
    cache: !!d.fromCache,
    hasIP: !!d.ip,
    mime,
    candidate,
  });
}
async function diagnostic(m) {
  await restored;
  if (m.action === "traceStart") {
    trace = {
      tab: m.tab,
      started: Date.now(),
      until: Date.now() + duration,
      counts: {},
      recent: [],
    };
    unassigned = 0;
    await saveTrace();
  }
  if (m.action === "traceClear" && trace?.tab === m.tab) {
    trace = null;
    await saveTrace();
  }
  if (m.action === "traceClear") await Live.clear(m.tab);
  await flush(m.tab).catch(storageFailure);
  const out = {
    registered: chrome.webRequest.onResponseStarted.hasListener(onResponse),
    before: chrome.webRequest.onBeforeRequest.hasListener(beforeRequest),
    active: false,
    trace: null,
  };
  if (trace?.tab === m.tab) {
    out.active = Date.now() < trace.until;
    out.trace = {
      started: trace.started,
      until: trace.until,
      counts: { ...trace.counts },
      recent: trace.recent,
      unassignedSinceWorkerStart: unassigned,
    };
  }
  try {
    const t = await chrome.tabs.get(m.tab);
    out.provider = providerOf(t.url);
    if (/^https?:/.test(t.url || "")) {
      const u = new URL(t.url);
      out.page = await chrome.permissions.contains({
        origins: [u.protocol + "//" + u.hostname + "/*"],
      });
    }
    out.allSites = await chrome.permissions.contains({ origins: urls.urls });
    out.network = await chrome.permissions.contains({
      permissions: ["webRequest"],
    });
  } catch {
    out.permissionCheckFailed = true;
  }
  try {
    const cfg = await L.get({ enabled: true });
    out.enabled = cfg.enabled;
    const test = "check:" + crypto.randomUUID();
    await S.set({ [test]: 1 });
    const result = await S.get([test, "tab" + m.tab]);
    const items = result["tab" + m.tab]?.items || [];
    const jobs = await S.get(items.map((x) => "job:" + x.id));
    out.tasks = items
      .filter((x) => jobs["job:" + x.id])
      .slice(-20)
      .map((x) => taskReport(jobs["job:" + x.id], x.type));
    const subs = await S.get(items.map((x) => "subs:" + x.id));
    out.subtitles = {
      tracks: items
        .flatMap((x) =>
          isSub(x) ? [itemTrack(x)] : x.analysis?.subtitles || [],
        )
        .slice(0, 100)
        .map(trackReport),
      exports: items
        .filter((x) => subs["subs:" + x.id])
        .map((x) => exportReport(subs["subs:" + x.id])),
    };
    await S.remove(test);
    out.storage = result[test] === 1;
    const rows = result["tab" + m.tab]?.items || [];
    out.scan = result["tab" + m.tab]?.scan;
    const page = await chrome.tabs.get(m.tab);
    if (/^https?:/.test(page.url || "")) {
      out.discovery = await Suggest.snapshot(page, rows);
      out.discovery.errors = rows
        .map((x) => result["job:" + x.id]?.error)
        .filter(Boolean)
        .slice(-5);
    }
    out.sources = rows.length;
    out.manifests = rows.filter(stream).length;
    out.parsed = rows.filter(
      (x) => stream(x) && x.analysis && !x.analysis.blocked,
    ).length;
    out.pendingIP = rows.filter((x) => x.unverified).length;
  } catch {
    out.storage = false;
    storageFailure();
  }
  out.live = await Live.snapshot(m.tab);
  out.workerStorageErrors = storageFaults;
  return out;
}
function expireTrace(id) {
  restored
    .then(() => {
      if (
        trace &&
        (trace.tab === id || id === null || Date.now() > trace.until + duration)
      ) {
        trace = null;
        return saveTrace();
      }
    })
    .catch(storageFailure);
}
