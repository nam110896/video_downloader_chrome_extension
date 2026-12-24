// Google Drive in the worker: lists the file that the user opened, asks Google
// whether this account may download it, and saves the chosen version.
const DRIVE_PAGE = /^(drive|docs)\.google\.com$/;
const VIDEO_NAME = /\.(mp4|m4v|mov|mkv|webm|avi|flv|wmv|3gp|mpe?g|ts)$/i;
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
  const list = streams
    .filter((x) => driveMedia(x?.url) && whole(x.itag, 9999))
    .slice(0, 40);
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
  if (b.items.size < 200 || b.items.has(k)) b.items.set(k, item);
}

// --- May this account download the file? ----------------------------------
const plain = (html) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/&#(\d{1,6});/g, (_, n) =>
      n < 0x110000 ? String.fromCodePoint(n) : " ",
    )
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, n) => {
      return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }[n];
    })
    .replace(/\s+/g, " ")
    .trim();
const attribute = (tag, name) =>
  plain(tag.match(new RegExp("\\s" + name + '="([^"]*)"', "i"))?.[1] || "");
function readDrivePage(html, address, status = 200) {
  const row = html.match(
    /class="uc-name-size"[^>]*>\s*<a[^>]*>([^<]*)<\/a>\s*\(([\d.,]+)\s*([KMGT]?)/,
  );
  const about = {
    name: row ? plain(row[1]).slice(0, 200) : "",
    size: row
      ? Math.round(
          parseFloat(row[2].replace(",", ".")) *
            1024 ** " KMGT".indexOf(row[3] || " "),
        )
      : 0,
  };
  const title = plain(html.match(/<title>([^<]*)/i)?.[1] || "");
  const note = ["uc-error-caption", "uc-error-subcaption"]
    .map((c) => html.match(new RegExp(`class="${c}"[^>]*>([\\s\\S]*?)</p>`)))
    .map((v) => (v ? plain(v[1]) : ""))
    .filter(Boolean)
    .join(" ");
  const is = (state, error) => ({
    ...about,
    state,
    error,
    ...(status >= 400 && { status }),
    note: note.slice(0, 300),
  });
  const says = (re) => re.test(title + " " + note);
  if (says(/quota|too many users|quá nhiều người/i))
    return is(DRIVE.RESTRICTED, "ERR_DRIVE_QUOTA");
  if (status === 401) return is(DRIVE.AUTH, "ERR_DRIVE_LOGIN");
  if (says(/need (access|permission)|request access|cần (có )?quyền truy cập/i))
    return is(DRIVE.AUTH, "ERR_DRIVE_ACCESS");
  // A generic reference to the owner or permission is not a refusal.
  // Unknown stays unknown and is never treated as permission to download.
  const explicitDenial =
    /(?:owner.{0,100}(?:has disabled downloads?|(?:has not|hasn't) given.{0,50}permission|does not allow|doesn't allow|has restricted downloads?)|download(?:s|ing)? (?:is|are|has been) (?:disabled|not allowed|restricted)|permission to download.{0,30}(?:denied|not granted)|(?:chủ sở hữu|chủ tệp).{0,100}(?:chưa cấp|đã tắt|không cho|đã hạn chế)|không (?:có |được cấp )?quyền tải)/i;
  if (explicitDenial.test(note))
    return is(DRIVE.RESTRICTED, "ERR_DRIVE_DENIED");
  if (status === 404 || status === 410)
    return is(DRIVE.UNKNOWN, "ERR_DRIVE_MISSING");
  const form = html.match(
    /(<form\b[^>]*\bid="download-form"[^>]*>)([\s\S]*?)<\/form>/i,
  );
  if (form && status >= 200 && status < 300) {
    // Google asks to confirm that a big file is not scanned for viruses.
    // Pressing download in the popup is that answer, and the card says so.
    const url = new URL(attribute(form[1], "action"), address);
    for (const [tag] of form[2].matchAll(/<input\b[^>]*>/gi))
      if (attribute(tag, "type") === "hidden" && attribute(tag, "name"))
        url.searchParams.set(attribute(tag, "name"), attribute(tag, "value"));
    if (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      /^(drive\.usercontent|drive|docs)\.google\.com$/.test(url.hostname)
    )
      return {
        ...about,
        state: DRIVE.ALLOWED,
        url: url.href,
        unscanned: true,
      };
  }
  return is(DRIVE.UNKNOWN, "ERR_DRIVE_UNKNOWN");
}
function headerName(value) {
  const wide = value.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  try {
    if (wide) return decodeURIComponent(wide).slice(0, 200);
  } catch {
    // Use the short form.
  }
  const short = value.match(/(?:^|;)\s*filename\s*=\s*(?:"([^"]*)"|([^;]*))/i);
  return (short?.[1] || short?.[2] || "").trim().slice(0, 200);
}
// Files that are certainly no video. Anything unclear is left to the user.
const NO_VIDEO = /^(text|image)\/|\/(pdf|zip|msword)\b|officedocument/i;
const originalTypes = {
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "video/x-matroska": "mkv",
  "video/x-msvideo": "avi",
  "video/mpeg": "mpg",
  "video/mp2t": "ts",
  "video/3gpp": "3gp",
  "video/x-m4v": "m4v",
};
function originalExtension(name, mime) {
  const ext = String(name || "")
    .match(VIDEO_NAME)?.[1]
    .toLowerCase();
  const type = String(mime || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  return (
    (Object.hasOwn(originalTypes, type) ? originalTypes[type] : "") || ext || ""
  );
}
async function askOnce(file) {
  const url = driveAddress("download", file);
  const res = await fetch(url, {
    credentials: "include",
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  const end = new URL(res.url || url);
  const mine =
    end.protocol === "https:" &&
    /(^|\.)(google\.com|googleusercontent\.com)$/.test(end.hostname);
  const how = res.headers.get("content-disposition") || "";
  const type = res.headers.get("content-type") || "";
  const mime = type.split(";")[0].trim().toLowerCase();
  if (
    res.ok &&
    mine &&
    (/^attachment/i.test(how) || /^(video|audio)\//i.test(type))
  ) {
    await res.body?.cancel();
    const name = headerName(how);
    return {
      state: DRIVE.ALLOWED,
      ...(NO_VIDEO.test(type) &&
        !VIDEO_NAME.test(name) && { error: "ERR_DRIVE_UNSUPPORTED" }),
      url: end.href,
      mime: Object.hasOwn(originalTypes, mime) ? mime : "",
      name,
      size: Number(res.headers.get("content-length")) || 0,
    };
  }
  if (end.hostname === "accounts.google.com") {
    await res.body?.cancel();
    return { state: DRIVE.AUTH, error: "ERR_DRIVE_LOGIN" };
  }
  if (res.status >= 500 || res.status === 429)
    throw Error("HTTP " + res.status);
  const reader = res.body.getReader(),
    decoder = new TextDecoder();
  let html = "";
  while (html.length < 1e6) {
    const { value, done } = await reader.read();
    if (done) break;
    html += decoder.decode(value, { stream: true });
  }
  await reader.cancel();
  return mine
    ? readDrivePage(html, end, res.status)
    : { state: DRIVE.UNKNOWN, error: "ERR_DRIVE_UNKNOWN" };
}
// A network or server failure says nothing about the permission.
async function askDrive(file) {
  for (let again = true; ; again = false)
    try {
      return await askOnce(file);
    } catch (e) {
      if (again && e?.name !== "TimeoutError") {
        await pause(1000);
        continue;
      }
      const status = Number(String(e?.message).match(/^HTTP (\d{3})$/)?.[1]);
      return {
        state: DRIVE.UNKNOWN,
        error: "ERR_DRIVE_CHECK",
        ...(status && { status }),
      };
    }
}
async function checkDrive(x, tab) {
  const { url, ...access } = await askDrive(x.drive);
  await serialize(async () => {
    const k = "tab" + tab;
    const data = await jobFor(k);
    const item = data?.items.find((y) => y.id === x.id);
    if (!item) return;
    item.access = { ...access, at: Date.now() };
    if (access.name) item.name = access.name;
    await S.set({ [k]: data });
  });
  return { ...access, url };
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
  const access = await checkDrive(x, m.tab);
  const { ready, error } = driveAccess(access);
  if (!ready) throw Error(error);
  const wanted = m.title || access.name || x.name || "Google Drive";
  const title = movieTitle(String(wanted).trim().replace(VIDEO_NAME, ""));
  if (["original", "auto", undefined].includes(m.quality)) {
    const name = access.name || x.name || "";
    const ext = originalExtension(name, access.mime);
    await step(key, "download", "started", {});
    const downloadId = await chrome.downloads.download({
      url: access.url,
      filename: title + (ext ? "." + ext : ""),
      saveAs: false,
      conflictAction: "uniquify",
    });
    await update(key, "downloading", { downloadId });
    return syncDownload(key, await jobFor(key));
  }
  const pick = driveChoices(x.drive.streams).find((c) => c.id === m.quality);
  if (!pick) throw Error("ERR_QUALITY_NOT_FOUND");
  if (pick.parts.some((p) => p.expires && p.expires < Date.now() + 60000))
    throw Error("ERR_URL_EXPIRED");
  if (transfers.size >= 3) throw Error("ERR_BUSY");
  const { autoMerge } = await L.get({ autoMerge: true });
  const parts = autoMerge ? pick.parts : pick.parts.slice(0, 1);
  const transfer = { task: crypto.randomUUID(), cancelled: false };
  transfers.set(key, transfer);
  // The popup does not wait for the whole file.
  runTransfer(key, x, m, title, parts, transfer).catch(() =>
    warn("ERR_STORAGE_FAILED"),
  );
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
          signedIn: !!x.drive,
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
    // Google allowed the file, so this is about the link of one version.
    else if (code === "ERR_ACCESS_DENIED")
      code = x.drive ? "ERR_DRIVE_LINK" : httpCode(failure.status);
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
