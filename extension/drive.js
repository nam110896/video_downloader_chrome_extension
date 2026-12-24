// Google Drive: identify the opened video and open its official download.
const DRIVE_PAGE = /^(drive|docs)\.google\.com$/;
const hostOf = (url) => {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
};
function driveFound(m, s) {
  const page = s.origin && s.origin !== "null" ? s.origin : s.url;
  const { title, duration, streams } = m.data || {};
  if (
    !DRIVE_PAGE.test(hostOf(page)) ||
    !/^[\w-]{10,200}$/.test(m.id) ||
    !Array.isArray(streams)
  )
    return;
  const openedId = driveFileId(s.tab.url);
  if (openedId && openedId !== m.id) return;
  const list = streams
    .filter((x) => driveMedia(x?.url) && whole(x.itag, 9999))
    .slice(0, 40)
    .map(({ url, ...metadata }) => metadata);
  const from = [s.url, s.tab.url].filter(Boolean);
  const item = {
    type: "drive",
    url: "https://drive.google.com/file/d/" + m.id + "/view",
    domain: "drive.google.com",
    mime: "",
    size: 0,
    frame: 0,
    at: Date.now(),
    unverified: false,
    drive: {
      id: m.id,
      streams: list,
      duration: whole(duration, 1e7) ? duration : 0,
      // Several Google accounts can be signed in. Use the one of the page.
      user: from
        .map((u) => u.match(/\/u\/(\d{1,2})\/|[?&]authuser=(\d{1,2})\b/))
        .map((v) => v?.[1] || v?.[2])
        .find(Boolean),
      key: from
        .filter((u) => u.includes(m.id))
        .map((u) => u.match(/[?&]resourcekey=([\w-]{1,100})/)?.[1])
        .find(Boolean),
    },
  };
  if (typeof title === "string" && title) item.name = title.slice(0, 200);
  const b = batchFor(s.tab.id);
  const k = identity(item);
  if (b.items.size < 200 || b.items.has(k))
    b.items.set(k, merge(b.items.get(k), item));
}

// --- Saving ---------------------------------------------------------------
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const toPieces = (pieces, more) =>
  chrome.runtime.sendMessage({ pieces, ...more });
async function onDisk(id, size) {
  for (let i = 0; i < 7200; i++) {
    const [d] = await chrome.downloads.search({ id });
    if (d?.state === "complete") {
      if (d.exists && d.fileSize === size) return d.filename;
      throw Error("ERR_OUTPUT_INVALID");
    }
    if (d?.state !== "in_progress")
      throw Object.assign(Error(chromeFailure(d).code), {
        failure: chromeFailure(d),
      });
    await pause(500);
  }
  throw Error("ERR_FILE_WRITE");
}
const discard = (ids) =>
  Promise.all(
    ids.map(async (id) => {
      await chrome.downloads.removeFile(id).catch(() => {});
      await chrome.downloads.erase({ id }).catch(() => {});
    }),
  );
async function startDrive(key, x, m) {
  if (m.quality && !["original", "auto"].includes(m.quality))
    throw Error("ERR_DRIVE_OFFICIAL_ONLY");
  if (!/^[\w-]{10,200}$/.test(x.drive?.id || ""))
    throw Error("ERR_INVALID_MEDIA_URL");
  // A single user-initiated navigation. The browser handles the original file.
  await chrome.tabs.create({
    url: driveAddress("download", x.drive),
    active: true,
  });
  await update(key, "external", { driveOfficial: true });
}
// Picture and sound of a post are two files. Read both, then join them.
function startPair(key, x, m, title, sound) {
  if (transfers.size >= 3) throw Error("ERR_BUSY");
  const part = (item, kind, ext) => {
    const { lines, expires } = mediaTag(item.url);
    return { url: item.url, kind, ext, height: lines, expires };
  };
  const parts = [part(x, "video", "mp4"), part(sound, "audio", "m4a")];
  const transfer = { task: crypto.randomUUID(), cancelled: false };
  transfers.set(key, transfer);
  runTransfer(key, x, m, title, parts, transfer).catch(() =>
    warn("ERR_STORAGE_FAILED"),
  );
}
async function runTransfer(key, x, m, title, parts, transfer) {
  const { task } = transfer;
  const saved = [];
  const stopped = () => {
    if (transfer.cancelled) throw Error("ERR_CANCELLED");
  };
  try {
    await update(key, "downloading", { progress: 0 });
    await step(key, "download", "started", {});
    await self.openOffscreen();
    stopped();
    const files = await new Promise((resolve, reject) => {
      Object.assign(transfer, { resolve, reject });
      toPieces("start", {
        task,
        files: parts.map((p) => ({
          url: p.url,
          track: p.kind === "audio" ? "audio" : "video",
        })),
      }).catch(() => reject(Error("ERR_DOWNLOAD_FAILED")));
    });
    stopped();
    const pair = parts.length > 1;
    const paths = [];
    for (const [i, p] of parts.entries()) {
      const lines = linesOf(p);
      const id = await chrome.downloads.download({
        url: files[i].url,
        // The names that "Ghép tệp" recognizes as one pair.
        filename:
          title +
          (pair
            ? p.kind === "audio"
              ? ".audio"
              : ".video" + (lines ? lines + "p" : "")
            : "") +
          "." +
          p.ext,
        saveAs: false,
        conflictAction: "uniquify",
      });
      saved.push(id);
      paths.push(await onDisk(id, files[i].size));
      stopped();
    }
    const size = files.reduce((n, f) => n + f.size, 0);
    await step(key, "download", "ok", { bytes: size });
    await step(key, "downloaded", "ok", { bytes: size });
    if (!pair) {
      await step(key, "output", "ok", { bytes: size });
      return await update(key, "completed", { size, progress: 100 });
    }
    const code = await companionProblem();
    if (code || !companionJoins)
      return await update(key, "completed", {
        size,
        progress: 100,
        apart: true,
      });
    // One Companion task at a time.
    while (ports.size) {
      await pause(1000);
      stopped();
    }
    await update(key, "downloading", { native: true });
    await sendNative(key, x, m.quality, m.tab, title, {
      join: { video: paths[0], audio: paths[1] },
      // Runs when the merged file was verified, or when the user cancelled.
      joined: () => discard(saved),
    });
  } catch (e) {
    const failure = safeFields(e.failure);
    let code = problem(e);
    if (
      code === "ERR_ACCESS_DENIED" &&
      parts.some((p) => p.expires && p.expires < Date.now())
    )
      code = "ERR_URL_EXPIRED";
    else if (
      code === "ERR_ACCESS_DENIED" ||
      [401, 403].includes(failure.status)
    )
      code = httpCode(failure.status);
    else if (failure.status >= 400) code = httpCode(failure.status);
    if (code === "ERR_CANCELLED") await discard(saved);
    await update(key, code === "ERR_CANCELLED" ? "cancelled" : "failed", {
      error: code,
      failure: Object.keys(failure).length ? { ...failure, code } : null,
    });
  } finally {
    transfers.delete(key);
    toPieces("release", { task }).catch(() => {});
  }
}
function fromPieces(m) {
  const [key, transfer] =
    [...transfers].find(([, t]) => t.task === m.task) || [];
  if (!transfer || transfer.cancelled) return false;
  if (m.pieces === "done") transfer.resolve(m.files);
  if (m.pieces === "failed")
    transfer.reject(
      Object.assign(Error(m.code), {
        failure: { ...m.failure, stage: "segment" },
      }),
    );
  if (m.pieces === "progress") {
    const sum = (i) => m.tracks.reduce((n, t) => n + t[i], 0);
    const known = m.total > 0;
    const stats = {
      speed: m.speed,
      eta:
        known && m.speed
          ? Math.max(0, Math.round((m.total - m.bytes) / m.speed))
          : null,
      done: sum(0),
      total: known ? sum(1) : 0,
    };
    update(key, "downloading", (job) => ({
      // The last steps are saving and merging.
      progress: known
        ? Math.min(95, Math.max(0, Math.floor((95 * m.bytes) / m.total)))
        : 0,
      stats: turboStats(stats),
      tracks:
        known && m.tracks.length > 1
          ? trackStates({ tracks: m.tracks }, job.tracks, "downloading")
          : null,
    })).catch(() => warn("ERR_STORAGE_FAILED"));
  }
  return true;
}
function stopTransfer(key) {
  const t = transfers.get(key);
  if (!t) return false;
  t.cancelled = true;
  toPieces("cancel", { task: t.task }).catch(() => {});
  t.reject?.(Error("ERR_CANCELLED"));
  return true;
}
chrome.runtime.onMessage.addListener((m, s, reply) => {
  if (s.id !== chrome.runtime.id) return false;
  if (m?.pieces && s.url === chrome.runtime.getURL("offscreen.html"))
    reply({ ok: fromPieces(m) });
  else if (m?.drive === "found" && Number.isInteger(s.tab?.id))
    driveFound(m, s);
  return false;
});
