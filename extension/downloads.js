const host = "com.vsd.downloader";
const ports = new Map(),
  running = new Set(),
  // Google Drive files that are being read in parts.
  transfers = new Map();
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
// Values come from native messaging. Older Companions send no details.
function companionFailure(v) {
  const f = safeFields(v);
  // Companions before 1.13 call every 401 and 403 a confirmed restriction.
  if (f.code === "ERR_ACCESS_DENIED" && f.status && !f.reason)
    f.code = httpCode(f.status);
  return { ...f, code: f.code || "ERR_DOWNLOAD_FAILED" };
}
function trackStates(v, old, state, failed) {
  if (Array.isArray(v?.tracks)) {
    const names = v.tracks.length > 1 ? ["video", "audio"] : ["media"];
    old = {};
    for (const [i, name] of names.entries()) {
      const [done, total] = v.tracks[i] || [];
      if (whole(done, 30001) && whole(total, 30001))
        old[name] = {
          done,
          total,
          state: done >= total ? "downloaded" : "downloading",
        };
    }
  }
  if (!old || active(state)) {
    // Progress is throttled, so the last count can be missing here.
    if (old && state !== "downloading")
      for (const t of Object.values(old))
        Object.assign(t, { done: t.total, state: "downloaded" });
    return old || null;
  }
  if (state === "completed") return old;
  if (old.media) failed = "media";
  for (const [name, t] of Object.entries(old))
    if (state === "failed" && name === failed) t.state = "failed";
    else if (t.state === "downloading") t.state = "stopped";
  return old;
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
async function syncDownload(key, job) {
  if (!job?.downloadId || !active(job.state)) return;
  const [d] = await chrome.downloads.search({ id: job.downloadId });
  if (d?.state === "in_progress") return;
  const ok =
    d?.state === "complete" &&
    d.exists === true &&
    d.fileSize > 0 &&
    !/^text\/html/i.test(d.mime || "");
  const state = ok
    ? "completed"
    : d?.error === "USER_CANCELED"
      ? "cancelled"
      : "failed";
  await serialize(async () => {
    const current = await jobFor(key);
    if (current?.downloadId !== job.downloadId || !active(current.state))
      return;
    const failure = state === "failed" ? chromeFailure(d) : null;
    let next = transition(current, state, {
      size: d?.fileSize || 0,
      error: failure?.code || null,
      failure,
    });
    const status = ok ? "ok" : state;
    const meta = failure || { bytes: d?.fileSize };
    if (d?.state === "complete") {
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
      !running.has(key) &&
      !ports.has(key) &&
      !transfers.has(key)
    )
      await update(key, "failed", {
        error: j.native ? "ERR_COMPANION_DISCONNECTED" : "ERR_DOWNLOAD_FAILED",
      });
  }
}
chrome.downloads.onChanged.addListener((d) => {
  if (d.state || d.error || d.exists)
    refreshJobs(d.id).catch(() => warn("ERR_DOWNLOAD_FAILED"));
});
// Numbers from native messaging are shown in the popup, so bound them here.
function turboStats(v) {
  if (!v || typeof v !== "object") return null;
  const n = (x, max) => (Number.isSafeInteger(x) && x >= 0 && x <= max ? x : 0);
  return {
    speed: n(v.speed, 1e11),
    eta: Number.isSafeInteger(v.eta) ? n(v.eta, 864000) : null,
    done: n(v.done, 60002),
    total: n(v.total, 60002),
    threads: n(v.threads, 16),
    resumed: n(v.resumed, 60002),
    paused: v.paused === true,
  };
}
// An older Companion closes on fields it does not know. Tell that apart from a missing one.
const controls = ["pause", "resume", "cancel"];
let companionVersion = "",
  companionJoins = false;
async function companionProblem() {
  try {
    const r = await chrome.runtime.sendNativeMessage(host, { action: "ping" });
    companionVersion = /^\d+(\.\d+){1,3}$/.test(r?.version) ? r.version : "";
    companionJoins = r?.join === true;
    if (r?.ok) return r.control ? "" : "ERR_COMPANION_UPDATE";
  } catch {
    warn("ERR_COMPANION_DISCONNECTED");
  }
  return "ERR_COMPANION_DISCONNECTED";
}
// Companion shows the file dialog. No path or address is sent.
async function openMerge() {
  const code = await companionProblem();
  if (code) throw Error(code);
  const port = chrome.runtime.connectNative(host);
  await new Promise((resolve, reject) => {
    port.onMessage.addListener((r) =>
      r?.ok ? resolve() : reject(Error("ERR_COMPANION_DISCONNECTED")),
    );
    port.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      reject(Error("ERR_COMPANION_DISCONNECTED"));
    });
    port.postMessage({ action: "merge" });
  });
}
function sendNative(key, x, quality, tab, title, options) {
  if (ports.size) throw Error("ERR_BUSY");
  const port = chrome.runtime.connectNative(host);
  ports.set(key, port);
  return new Promise((resolve, reject) => {
    let ready = false,
      finished = false;
    port.onMessage.addListener((r) => {
      if (!ready) {
        if (!r?.ok) {
          port.disconnect();
          ports.delete(key);
          reject(Error("ERR_COMPANION_DISCONNECTED"));
          return;
        }
        // Companions before 1.11 cannot leave the audio track out.
        if (
          !r.oneClick ||
          !r.control ||
          (options.audio === "none" && !r.videoOnly)
        ) {
          finished = true;
          port.disconnect();
          ports.delete(key);
          reject(Error("ERR_COMPANION_UPDATE"));
          return;
        }
        ready = true;
        Live.app(tab, x, "companion", "connection", 0, "ok");
        if (!r.progress) {
          finished = true;
          update(key, "external").then(resolve, reject);
        } else resolve();
        return;
      }
      if (r?.step) {
        const { step: name, status } = r.step;
        // The engine has one download step. Reports show its start and its end.
        step(key, name, status, r.step)
          .then(
            () =>
              name === "download" &&
              status === "ok" &&
              step(key, "downloaded", "ok", r.step),
          )
          .catch(() => warn("ERR_STORAGE_FAILED"));
        return;
      }
      if (r?.mediaQuality) {
        const q = r.mediaQuality;
        if (["advertised", "verified"].includes(q.phase)) {
          const safe = (n) =>
            Number.isSafeInteger(n) && n > 0 && n <= 65536 ? n : 0;
          serialize(async () => {
            const j = await jobFor(key);
            if (j)
              await S.set({
                [key]: {
                  ...j,
                  mediaQuality: {
                    phase: q.phase,
                    width: safe(q.width),
                    height: safe(q.height),
                    audio: typeof q.audio === "boolean" ? q.audio : null,
                    converted: q.converted === true,
                    declared: safe(q.declared),
                    drift:
                      Number.isFinite(q.drift) && q.drift > 0
                        ? Math.min(q.drift, 86400)
                        : 0,
                    audioMode: [
                      "separate",
                      "unknown",
                      "single",
                      "only",
                    ].includes(q.audioMode)
                      ? q.audioMode
                      : "unknown",
                  },
                },
              });
          }).catch(() => warn("ERR_STORAGE_FAILED"));
        }
        return;
      }
      if (r?.diagnostic) {
        const d = r.diagnostic;
        Live.app(tab, x, "companion", d.stage, d.status, d.code, d);
        return;
      }
      if (r?.state === "queued") {
        // The files of a merge are gone or kept by the extension.
        if (!finished || options.join) return;
        finished = false;
        update(key, "queued", { native: true, quality }).catch(() =>
          warn("ERR_STORAGE_FAILED"),
        );
        return;
      }
      if (!r || !Object.hasOwn(labels, r.state) || r.state === "external")
        return;
      // The download itself is already over when two files are merged.
      if (options.join && ["analyzing", "downloading"].includes(r.state))
        return;
      finished = !active(r.state);
      if (options.join && ["completed", "cancelled"].includes(r.state))
        options.joined().catch(() => warn("ERR_FILE_WRITE"));
      if (finished)
        Live.app(
          tab,
          x,
          "companion",
          "download",
          0,
          r.state === "completed"
            ? "ok"
            : r.state === "cancelled"
              ? "cancelled"
              : "unknown",
        );
      const failure = r.state === "failed" ? companionFailure(r.error) : null;
      update(key, r.state, (job) => ({
        progress: Math.min(100, Math.max(0, Number(r.progress) || 0)),
        stats: r.state === "downloading" ? turboStats(r.stats) : null,
        tracks: trackStates(r.stats, job.tracks, r.state, failure?.track),
        error: failure?.code || null,
        failure,
        // A failed merge leaves both files for another try.
        ...(options.join && { apart: r.state === "failed" }),
      })).catch(() => warn("ERR_STORAGE_FAILED"));
    });
    port.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      if (!finished)
        Live.app(
          tab,
          x,
          "companion",
          "connection",
          0,
          "ERR_COMPANION_DISCONNECTED",
        );
      ports.delete(key);
      if (!ready)
        companionProblem().then((code) =>
          reject(Error(code || "ERR_COMPANION_DISCONNECTED")),
        );
      else if (!finished)
        update(key, "failed", { error: "ERR_COMPANION_DISCONNECTED" }).catch(
          () => warn("ERR_STORAGE_FAILED"),
        );
    });
    if (options.join)
      return port.postMessage({ action: "join", ...options.join, title });
    port.postMessage({
      action: "download",
      url: x.url,
      type: x.type,
      quality,
      title,
      ...options,
    });
  });
}
function movieTitle(input) {
  let name =
    Array.from(
      String(input || "Video")
        .normalize("NFC")
        .replace(/[\x00-\x1f\x7f\\/:*?"<>|]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .replace(/[. ]+$/g, "")
        .replace(/\.(mp4|webm|mov|m4v)$/i, ""),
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
  // A Companion that has just finished needs a moment to close.
  for (
    let i = 0;
    i < 30 && ports.has(key) && !active((await jobFor(key))?.state);
    i++
  )
    await new Promise((r) => setTimeout(r, 100));
  if (active((await jobFor(key))?.state) || running.has(key) || ports.has(key))
    throw Error("ERR_BUSY");
  running.add(key);
  try {
    const last = await jobFor(key);
    await update(key, "queued", {
      native: stream(x),
      tab: m.tab,
      format: m.srt ? "srt" : x.type,
      quality: m.quality,
    });
    await step(key, "detected", "ok", { kind: x.type });
    await step(key, "backend", "ok", {
      backend: stream(x) ? "companion" : "chrome",
    });
    await update(key, "analyzing");
    if (stream(x)) {
      if (x.analysis?.blocked) throw Error("ERR_UNSUPPORTED_FORMAT");
      if (
        m.quality !== "auto" &&
        !x.analysis?.variants.some((v) => v.id === m.quality && !v.disabled)
      )
        throw Error("ERR_QUALITY_NOT_FOUND");
      const audio = m.audio || "auto";
      if (audio !== "auto" && !x.analysis?.audios?.some((v) => v.id === audio))
        throw Error("ERR_AUDIO_NOT_FOUND");
      const { threads, nameQuality, mkv, autoMerge } = await L.get({
        autoMerge: true,
        threads: 8,
        nameQuality: false,
        mkv: false,
      });
      return await sendNative(key, x, m.quality, m.tab, movieTitle(m.title), {
        threads: [4, 8, 16].includes(threads) ? String(threads) : "8",
        naming: nameQuality ? "quality" : "title",
        audio: autoMerge ? audio : "none",
        container: mkv ? "mkv" : "mp4",
      });
    }
    if (x.drive) return await startDrive(key, x, m);
    if (!isSub(x) && (await resumeDownload(key, x, last))) return;
    if (!isSub(x)) await checkVideo(x.url);
    const sound = soundFor(x, (await jobFor("tab" + m.tab))?.items || []);
    if (sound && (await L.get({ autoMerge: true })).autoMerge) {
      await checkVideo(sound.url);
      return startPair(key, x, m, movieTitle(m.title), sound);
    }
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
  // Resolve each address once, here. Bases of a DASH manifest apply in order.
  analysis.subtitles = (analysis.subtitles || []).map(({ uris, ...t }) => {
    let url = x.url;
    try {
      for (const u of uris) url = new URL(u, url).href;
    } catch {
      url = "";
    }
    return publicAddress(url) ? { ...t, url } : { ...t, disabled: true };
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
      const urls = new Set(children.map((s) => new URL(s, x.url).href));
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
    if (providerOf(page?.url))
      throw Error("ERR_PROVIDER_OFFICIAL_OFFLINE_ONLY");
  }
  if (m.action === "scan") return scanPlayers(m.tab);
  if (m.action === "ping") {
    const code = await companionProblem();
    // The popup asks once per browser session while everything works.
    await S.set({ companion: !code });
    if (code) throw Error(code);
    return { version: companionVersion };
  }
  if (m.action === "links") return collectLinks(m.tab);
  if (m.action === "clear") return clearTab(m.tab);
  if (m.action === "merge") return openMerge();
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
    if (!x.drive && driveMedia(x.url)) {
      const tab = await chrome.tabs.get(m.tab);
      const entries = (await jobFor(k))?.items || [];
      if (
        driveFileId(tab.url) ||
        entries.some((i) => i.drive) ||
        /(^|\.)drive\.google\.com$/.test(new URL(x.url).hostname)
      )
        throw Error("ERR_DRIVE_OFFICIAL_ONLY");
    }
    if (
      m.batch &&
      (!x.player || x.player.duration < 120 || stream(x) || isSub(x))
    )
      throw Error("ERR_UNSUPPORTED_FORMAT");
    // Subtitles first, so the finished video always has them next to it.
    // Their errors stay in their own record and do not stop the video.
    if (m.subtitles && !isSub(x) && !x.drive)
      await exportSubtitles(x, m).catch((e) => warn(problem(e)));
    return start(x, m);
  }
  if (controls.includes(m.action)) {
    const j = await jobFor("job:" + x.id);
    const port = ports.get("job:" + x.id);
    if (port && active(j?.state)) return port.postMessage({ action: m.action });
    if (
      m.action === "cancel" &&
      active(j?.state) &&
      stopTransfer("job:" + x.id)
    )
      return;
    if (j?.downloadId && active(j.state))
      return chrome.downloads[m.action](j.downloadId);
    if (m.action !== "cancel") throw Error("ERR_COMPANION_DISCONNECTED");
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
