const running = new Set();
async function jobFor(key) {
  return (await S.get(key))[key];
}
const newTask = () => ({ task: crypto.randomUUID(), steps: [] });
function step(key, name, status, meta) {
  return serialize(async () => {
    const job = await jobFor(key);
    if (job) await S.set({ [key]: addStep(job, name, status, meta) });
  });
}
function update(key, state, props = {}) {
  return serialize(async () => {
    const old = await jobFor(key);
    if (!old && state !== "queued") return;
    const job =
      state === "queued"
        ? { ...newTask(), state, updated: Date.now(), ...props }
        : closeSteps(
            transition(
              old,
              state,
              typeof props === "function" ? props(old) : props,
            ),
          );
    await S.set({ [key]: job });
    showOnPage(job);
  });
}
// The icon on the page shows the progress. At most one message in a second,
// and always one for the end.
const shownAt = new Map();
function showOnPage({ tab, state }) {
  if (!Number.isInteger(tab)) return;
  const busy = active(state);
  if (busy && Date.now() - (shownAt.get(tab) || 0) < 1000) return;
  if (busy) shownAt.set(tab, Date.now());
  else shownAt.delete(tab);
  Suggest.tell(tab);
}
const pendingChecks = new Map();
async function syncDownload(key, job) {
  if (!job?.downloadId || !active(job.state)) return;
  if (pendingChecks.has(key)) return pendingChecks.get(key);
  const promise = syncDirect(key, job);
  pendingChecks.set(key, promise);
  try { await promise; }
  finally { pendingChecks.delete(key); }
}
async function syncDirect(key, job) {
  const [d] = await chrome.downloads.search({ id: job.downloadId });
  if (d?.state === "in_progress") {
    if (Number.isSafeInteger(d.bytesReceived) && d.bytesReceived >= 0) {
      const total = d.totalBytes > 0 ? d.totalBytes : job.expectedBytes || 0;
      await update(key, "downloading", {
        receivedBytes: d.bytesReceived,
        totalBytes: total,
        progress: total > 0 ? Math.min(99, Math.floor(100 * d.bytesReceived / total)) : undefined,
      });
    }
    return;
  }
  const bytesOK =
    d?.state === "complete" &&
    d.exists === true &&
    d.fileSize > 0 &&
    !incompleteDownload(d, job.expectedBytes) &&
    !/^text\/html/i.test(d.mime || "");
  const expected = job.expectedBytes > 0 ? job.expectedBytes : d?.totalBytes;
  const exact = Number.isSafeInteger(expected) && expected > 0 &&
    expected === d?.fileSize && (!Number.isSafeInteger(d?.bytesReceived) || d.bytesReceived === expected);
  const details = bytesOK ? { integrity: exact ? "bytes_verified" : "unverified" } : {};
  const ok = bytesOK;
  const state = ok ? "completed" : d?.error === "USER_CANCELED" ? "cancelled" : "failed";
  await serialize(async () => {
    const current = await jobFor(key);
    if (current?.downloadId !== job.downloadId || !active(current.state)) return;
    const failure = state === "failed" ? chromeFailure(d, job.expectedBytes) : null;
    let next = transition(current, state, {
      ...details, size: d?.fileSize || 0, totalBytes: d?.totalBytes > 0 ? d.totalBytes : job.expectedBytes || 0, progress: ok ? 100 : current.progress,
      receivedBytes: Number.isSafeInteger(d?.bytesReceived) ? d.bytesReceived : d?.fileSize || 0,
      error: failure?.code || null, failure,
    });
    const status = ok ? "ok" : state;
    const meta = failure || { bytes: d?.fileSize };
    if (bytesOK) {
      next = addStep(next, "download", "ok", {});
      next = addStep(next, "downloaded", "ok", { bytes: d.fileSize });
      next = addStep(next, "output", status, meta);
    } else next = addStep(next, "download", status, meta);
    await S.set({ [key]: next });
    showOnPage(next);
  });
}
async function refreshJobs(id) {
  const all = await S.get(null);
  for (const [key, j] of Object.entries(all)) {
    if (!key.startsWith("job:") || !active(j.state)) continue;
    if (j.downloadId) {
      if (id === undefined || id === j.downloadId) await syncDownload(key, j);
    } else if (
      id === undefined &&
      !running.has(key)
    )
      await update(key, "failed", {
        error: "ERR_DOWNLOAD_FAILED",
      });
  }
}
chrome.downloads.onChanged.addListener((d) => {
  if (d.state || d.error || d.exists)
    refreshJobs(d.id).catch(() => warn("ERR_DOWNLOAD_FAILED"));
});
const controls = ["pause", "resume", "cancel"];
function movieTitle(input) {
  let name =
    Array.from(
      String(input || "Video")
        .normalize("NFC")
        .replace(/[\x00-\x1f\x7f\\/:*?"<>|]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .replace(/[. ]+$/g, "")
        .replace(/\.(mp4|webm|mov|m4v|m4a|mp3|aac)$/i, ""),
    )
      .slice(0, 100)
      .join("")
      .replace(/[. ]+$/g, "") || "Video";
  if (/^(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i.test(name))
    name = "_" + name;
  return name;
}
// A subtitle seen on the network or in a <track> element.
function itemTrack(x) {
  return {
    url: x.url,
    format: x.type,
    name: x.track?.name || "",
    lang: x.track?.lang || x.lang || "",
    kind: trackKind(x.track?.name),
  };
}
// Chrome says when the file is on disk. Size must match what was exported.
async function saveText(text, filename, mime) {
  const bytes = new TextEncoder().encode(text);
  // Chrome limits the length of a data address.
  if (!bytes.length || bytes.length > 1400000)
    throw Error("ERR_SUBTITLE_OUTPUT_INVALID");
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  const id = await chrome.downloads
    .download({
      url: "data:" + mime + ";charset=utf-8;base64," + btoa(binary),
      filename,
      saveAs: false,
      conflictAction: "uniquify",
    })
    .catch(() => {
      throw Error("ERR_SUBTITLE_DOWNLOAD_FAILED");
    });
  for (let i = 0; i < 600; i++) {
    const [d] = await chrome.downloads.search({ id });
    if (d?.state === "complete" && d.exists && d.fileSize === bytes.length)
      return;
    if (d?.state === "complete") throw Error("ERR_SUBTITLE_OUTPUT_INVALID");
    if (d?.state === "interrupted")
      throw Error(
        d.error === "USER_CANCELED"
          ? "ERR_CANCELLED"
          : "ERR_SUBTITLE_DOWNLOAD_FAILED",
      );
    await new Promise((r) => setTimeout(r, 200));
  }
  throw Error("ERR_SUBTITLE_DOWNLOAD_FAILED");
}
// References are positions and ids, never addresses from the popup.
async function exportSubtitles(x, m) {
  const { refs, format } = m.subtitles || {};
  const key = "subs:" + x.id;
  if (!Array.isArray(refs) || !refs.length || refs.length > 100)
    throw Error("ERR_SUBTITLE_NOT_FOUND");
  if (!Object.hasOwn(SUB_FORMATS, format))
    throw Error("ERR_SUBTITLE_CONVERSION_FAILED");
  if (running.has(key)) throw Error("ERR_BUSY");
  running.add(key);
  const rows = [];
  const save = (state) =>
    serialize(() => S.set({ [key]: { state, rows, updated: Date.now() } }));
  try {
    await save("running");
    const items = (await jobFor("tab" + m.tab))?.items || [];
    for (const ref of refs) {
      const seen = items.find(
        (y) => y.id === ref.item && isSub(y) && y.frame === x.frame,
      );
      const track = seen ? itemTrack(seen) : x.analysis?.subtitles?.[ref.sub];
      const row = { output: format };
      rows.push(row);
      try {
        if (!track) throw Error("ERR_SUBTITLE_NOT_FOUND");
        const { lang, name, kind } = track;
        Object.assign(row, { lang, name, kind });
        if (track.disabled) throw Error("ERR_SUBTITLE_UNSUPPORTED");
        if (seen?.unverified) throw Error("ERR_INVALID_MEDIA_URL");
        const { text, ...facts } = await convertTrack(track, format);
        Object.assign(row, facts);
        const { ext } = SUB_FORMATS[format];
        await saveText(
          text,
          movieTitle(m.title) +
            "_" +
            (lang || movieTitle(name || "sub")) +
            (ext === "txt" ? "_transcript" : "") +
            "." +
            ext,
          ext === "json" ? "application/json" : "text/plain",
        );
        row.state = "completed";
      } catch (e) {
        row.state = "failed";
        row.error = /^ERR_/.test(e.message)
          ? problem(e)
          : "ERR_SUBTITLE_CONVERSION_FAILED";
      }
      await save("running");
    }
    await save(rows.every((r) => !r.error) ? "completed" : "failed");
  } finally {
    running.delete(key);
  }
  return rows.map(({ error }) => ({ error }));
}
// Chrome keeps the partial file and asks for the rest with If-Range, so a file
// that changed on the server starts again. The address stays as it was.
async function resumeDownload(key, x, last) {
  if (last?.state !== "failed" || !last.downloadId) return false;
  if (refused(last.error)) return false;
  const [d] = await chrome.downloads.search({ id: last.downloadId });
  if (d?.state !== "interrupted" || !d.canResume || d.url !== x.url)
    return false;
  try {
    await chrome.downloads.resume(d.id);
  } catch {
    return false;
  }
  await step(key, "download", "started", {});
  await update(key, "downloading", { downloadId: d.id });
  await syncDownload(key, await jobFor(key));
  return true;
}
async function start(x, m) {
  const key = "job:" + x.id;
  if (stream(x)) throw Error("ERR_PLAYLIST_INFO_ONLY");
  if (active((await jobFor(key))?.state) || running.has(key))
    throw Error("ERR_BUSY");
  running.add(key);
  try {
    const last = await jobFor(key);
    await update(key, "queued", {
      native: false,
      tab: m.tab,
      format: m.srt ? "srt" : x.type,
      expectedBytes: !stream(x) && !isSub(x) && Number.isSafeInteger(x.size) ? x.size : 0,
      quality: m.quality,
    });
    await step(key, "detected", "ok", { kind: x.type });
    await step(key, "backend", "ok", {
      backend: "chrome",
    });
    await update(key, "analyzing");
    if (!isSub(x) && (await resumeDownload(key, x, last))) return;
    if (!isSub(x)) await checkVideo(x.url);
    let url = x.url;
    if (m.srt) {
      if (!["vtt", "ttml"].includes(x.type))
        throw Error("ERR_UNSUPPORTED_FORMAT");
      const srt = toSrt(await readSource(x.url));
      url = "data:text/plain;charset=utf-8," + encodeURIComponent(srt);
    }
    const name = movieTitle(m.title);
    if (
      (await chrome.downloads.search({ state: "in_progress" })).some(
        (d) => d.url === url,
      )
    )
      throw Error("ERR_BUSY");
    await step(key, "download", "started", {});
    const downloadId = await chrome.downloads.download({
      url,
      filename:
        (m.batch ? name + "-Tab" + m.tab : name) +
        "." +
        (m.srt ? "srt" : x.type),
      saveAs: isSub(x) && !m.batch,
      conflictAction: "uniquify",
    });
    await update(key, "downloading", { downloadId });
    await syncDownload(key, await jobFor(key));
  } catch (e) {
    const code = problem(e);
    Live.app(m.tab, x, "extension", "download", 0, code);
    const failure = safeFields(e.failure);
    await update(key, code === "ERR_CANCELLED" ? "cancelled" : "failed", {
      error: code,
      failure: Object.keys(failure).length ? { ...failure, code } : null,
    });
    Suggest.tell(m.tab);
    throw e;
  } finally {
    running.delete(key);
  }
}
async function analyze(x, tab, parsed) {
  let result = parsed;
  if (!parsed) {
    let status = 0,
      text;
    try {
      text = await readSource(x.url, (n) => {
        status = n;
        Live.app(
          tab,
          x,
          "extension",
          "playlist",
          n,
          n < 400 ? "ok" : "unknown",
        );
      });
    } catch (e) {
      if (!status || status < 400)
        Live.app(tab, x, "extension", "playlist", 0, problem(e));
      throw e;
    }
    try {
      result = parseMedia(x.type, text);
    } catch (e) {
      Live.app(tab, x, "extension", "format", 0, problem(e));
      throw e;
    }
  }
  Live.app(tab, x, "extension", "format", 0, result.blocked ? "format" : "ok");
  if (
    !Array.isArray(result.variants) ||
    !Array.isArray(result.tracks) ||
    !Array.isArray(result.children) ||
    // Child addresses are hashed, not stored, so they do not count here.
    JSON.stringify({ ...result, children: [], subtitles: [] }).length > 131072
  )
    throw Error("ERR_UNSUPPORTED_FORMAT");
  const { children, ...analysis } = result;
  analysis.variants = analysis.variants.map(({ uri, ...v }) => {
    if (x.type !== "hls" || !uri || analysis.blocked || v.disabled) return v;
    try {
      const url = new URL(uri, x.url);
      if (url.origin === new URL(x.url).origin && publicAddress(url.href) &&
          !providerOf(url.href) && !pastExpiry(url.href))
        return { ...v, playlistUrl: url.href };
    } catch { /* invalid address */ }
    return v;
  });
  // Resolve each address once, here. Bases of a DASH manifest apply in order.
  analysis.subtitles = (analysis.subtitles || []).map(({ uris, ...t }) => {
    let url = x.url;
    try {
      for (const u of uris) url = new URL(u, url).href;
    } catch {
      url = "";
    }
    return publicAddress(url) && !providerOf(url) ? { ...t, url } : { ...t, disabled: true };
  });
  const k = "tab" + tab;
  await serialize(async () => {
    const data = await jobFor(k);
    const current = data?.items.find((y) => y.id === x.id);
    if (!current) throw Error("ERR_INVALID_MEDIA_URL");
    current.analysis = analysis;
    for (const y of data.items) if (y.group === x.id) delete y.group;
    current.childKeys = [];
    if (children.length) {
      const urls = new Set(children.flatMap((s) => {
        try { const u = new URL(s, x.url).href; return publicAddress(u) && !providerOf(u) ? [u] : []; }
        catch { return []; }
      }));
      current.childKeys = await Promise.all(
        [...urls].map((url) => fingerprint(url)),
      );
      for (const y of data.items)
        if (
          y.frame === x.frame &&
          y.type === "hls" &&
          y.id !== x.id &&
          urls.has(y.url)
        )
          y.group = x.id;
    }
    await S.set({ [k]: data });
    await badge(tab, data.items.filter((y) => !isSub(y) && !y.group).length);
  });
  Suggest.tell(tab);
  return analysis;
}
// Requests are accepted only from this extension's popup. URLs come from observed responses.
async function handle(m) {
  if (!Number.isInteger(m?.tab) || m.tab < 0)
    throw Error("ERR_INVALID_MEDIA_URL");
  if (["traceStart", "traceClear", "diagnose"].includes(m.action))
    return diagnostic(m);
  if (["scan", "analyze", "download", "subtitles"].includes(m.action)) {
    const page = await chrome.tabs.get(m.tab).catch(() => null);
    const id = providerOf(page?.url);
    if (id) throw Error(providerError(id));
  }
  if (m.action === "scan") return scanPlayers(m.tab);
  if (m.action === "ping") return { version: chrome.runtime.getManifest().version, browserOnly: true };
  if (m.action === "links") return collectLinks(m.tab);
  if (m.action === "clear") return clearTab(m.tab);
  if (m.action === "disable") {
    expireTrace(null);
    Live.clear(null);
    for (const id of pending.keys()) clearTab(id);
    for (const k of Object.keys(await S.get(null)))
      if (/^tab\d+$/.test(k)) await clearTab(+k.slice(3));
    return;
  }
  await flush(m.tab);
  const k = "tab" + m.tab;
  if (m.action === "sync") {
    await refreshJobs();
    return serialize(async () => {
      const data = await jobFor(k);
      if (data?.items.some((x) => !x.id)) {
        for (const x of data.items) x.id ??= crypto.randomUUID();
        await S.set({ [k]: data });
      }
    });
  }
  const x = (await jobFor(k))?.items.find((i) => i.id === m.id);
  if (!x || !x.id || !/^https?:\/\//.test(x.url))
    throw Error("ERR_INVALID_MEDIA_URL");
  if (excludedItem(x) && !controls.includes(m.action))
    throw Error(providerError(providerOf(x.url) || providerOf(x.iframe)));
  if (m.action === "diagApp") {
    Live.app(m.tab, x, "extension", m.stage, m.status, m.code);
    return;
  }
  if (x.blockedByPlayer && !controls.includes(m.action)) {
    Live.app(m.tab, x, "extension", "format", 0, "protected");
    throw Error("ERR_DRM_PROTECTED");
  }
  if (x.unverified && !controls.includes(m.action)) {
    Live.app(m.tab, x, "extension", "playlist", 0, "ERR_INVALID_MEDIA_URL");
    throw Error("ERR_INVALID_MEDIA_URL");
  }
  if (m.action === "analyze" && stream(x))
    return analyze(x, m.tab, x.type === "dash" ? m.parsed : null);
  if (m.action === "block" && stream(x))
    return analyze(x, m.tab, {
      variants: [],
      tracks: [],
      children: [],
      kind: x.type.toUpperCase(),
      blocked: messages.ERR_DRM_PROTECTED,
    });
  if (m.action === "subtitles") return exportSubtitles(x, m);
  if (m.action === "download") {
    if (stream(x)) throw Error("ERR_PLAYLIST_INFO_ONLY");
    if (
      m.batch &&
      (!x.player || x.player.duration < 120 || stream(x) || isSub(x) || isAudio(x))
    )
      throw Error("ERR_UNSUPPORTED_FORMAT");
    // Subtitles first, so the finished video always has them next to it.
    // Their errors stay in their own record and do not stop the video.
    if (m.subtitles && !isSub(x) && !isAudio(x))
      await exportSubtitles(x, m).catch((e) => warn(problem(e)));
    return start(x, m);
  }
  if (controls.includes(m.action)) {
    const j = await jobFor("job:" + x.id);
    if (j?.downloadId && active(j.state))
      return chrome.downloads[m.action](j.downloadId);
    if (m.action !== "cancel") throw Error("ERR_DOWNLOAD_FAILED");
  }
  throw Error("ERR_UNSUPPORTED_FORMAT");
}
chrome.runtime.onMessage.addListener((m, s, reply) => {
  if (m?.discover) return false;
  const page = s.url?.replace(/#\d+$/, "");
  const manager =
    s.url?.split("#")[0] === chrome.runtime.getURL("servers.html");
  const guide =
    ["ping", "links"].includes(m?.action) &&
    s.url === chrome.runtime.getURL("setup.html");
  if (
    s.id !== chrome.runtime.id ||
    (!manager && !guide && page !== chrome.runtime.getURL("index.html"))
  )
    return false;
  if (m?.batch && !manager) return false;
  handle(m).then(
    (data) => reply({ ok: true, data }),
    (e) =>
      reply({ ok: false, error: problem(e), failure: safeFields(e.failure) }),
  );
  return true;
});
