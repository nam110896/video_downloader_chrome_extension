// One record per task: pipeline steps and failure details. Every value that
// reaches a report passes an allowlist here. No address, title or raw message.
const REASONS = {
  network: "mất kết nối",
  timeout: "hết thời gian chờ",
  login: "máy chủ yêu cầu đăng nhập",
  challenge: "máy chủ yêu cầu kiểm tra người dùng",
  web_page: "máy chủ trả về trang web thay cho playlist",
  not_media: "máy chủ trả về trang hoặc playlist thay cho media",
  file_missing: "thiếu tệp đã tải",
  no_video: "không có track hình",
  no_audio: "không có track tiếng",
  no_stream: "không có track cần ghép",
  invalid_data: "dữ liệu hỏng",
  unsupported_codec: "codec không ghép được",
  no_space: "ổ đĩa đầy",
  permission: "không có quyền ghi",
  tool_missing: "thiếu FFmpeg hoặc FFprobe",
  codec_changed: "codec thay đổi sau khi ghép",
  no_duration: "không có thời lượng",
  no_size: "không có kích thước hình",
  size_changed: "độ phân giải thay đổi sau khi ghép",
  discontinuity: "playlist có EXT-X-DISCONTINUITY",
  byterange: "playlist chia theo byte",
  gap: "playlist thiếu đoạn",
  part: "playlist Low-Latency HLS",
  "part-inf": "playlist Low-Latency HLS",
  "preload-hint": "playlist Low-Latency HLS",
  nested_master: "playlist con lại là master",
  live: "luồng chưa kết thúc",
  other: "nguyên nhân khác",
};
const PLACES = {
  playlist: "Đọc playlist",
  segment: "Tải dữ liệu",
  inputs: "Kiểm tra dữ liệu",
  merge: "Ghép MP4",
  verify: "Kiểm tra tệp",
  download: "Lưu tệp",
};
const MANIFESTS = {
  first: "playlist đầu tiên",
  video: "playlist con của hình",
  audio: "playlist con của tiếng",
};
const BACKENDS = {
  chrome: "Tiện ích Chrome",
  companion: "Companion (Python)",
};
// chrome.downloads.InterruptReason
const INTERRUPTS = new Set(
  (
    "FILE_FAILED FILE_ACCESS_DENIED FILE_NO_SPACE FILE_NAME_TOO_LONG FILE_TOO_LARGE " +
    "FILE_VIRUS_INFECTED FILE_TRANSIENT_ERROR FILE_BLOCKED FILE_SECURITY_CHECK_FAILED " +
    "FILE_TOO_SHORT FILE_HASH_MISMATCH FILE_SAME_AS_SOURCE NETWORK_FAILED NETWORK_TIMEOUT " +
    "NETWORK_DISCONNECTED NETWORK_SERVER_DOWN NETWORK_INVALID_REQUEST SERVER_FAILED " +
    "SERVER_NO_RANGE SERVER_BAD_CONTENT SERVER_UNAUTHORIZED SERVER_CERT_PROBLEM " +
    "SERVER_FORBIDDEN SERVER_UNREACHABLE SERVER_CONTENT_LENGTH_MISMATCH " +
    "SERVER_CROSS_ORIGIN_REDIRECT USER_CANCELED USER_SHUTDOWN CRASH"
  ).split(" "),
);
const STEPS = [
  "detected",
  "classify",
  "parse",
  "video",
  "audio",
  "backend",
  "download",
  "downloaded",
  "inputs",
  "mux",
  "output",
];
const whole = (n, max) => Number.isSafeInteger(n) && n >= 0 && n <= max;
const word = (list) => (v) => typeof v === "string" && list.includes(v);
const codec = (v) => typeof v === "string" && /^[a-z0-9_]{1,20}$/.test(v);
const FIELDS = {
  kind: word(["master", "media", "dash", "hls", "mp4", "webm", "mov", "m4v", "m4a", "mp3", "aac"]),
  mode: word(["separate", "unknown"]),
  backend: word(["companion", "chrome"]),
  container: word(["mp4", "mkv", "m4a"]),
  track: word(["video", "audio"]),
  stage: (v) => typeof v === "string" && Object.hasOwn(PLACES, v),
  reason: (v) => typeof v === "string" && Object.hasOwn(REASONS, v),
  chrome: (v) => INTERRUPTS.has(v),
  code: (v) => typeof v === "string" && Object.hasOwn(messages, v),
  codec,
  videoCodec: codec,
  audioCodec: codec,
  status: (v) => whole(v, 599) && v >= 100,
  mime: (v) => MIMES.includes(v),
  manifest: (v) => typeof v === "string" && Object.hasOwn(MANIFESTS, v),
  redirects: (v) => whole(v, 20),
  requestMs: (v) => whole(v, 1e7),
  attempts: (v) => whole(v, 100),
  wait: (v) => whole(v, 1e9),
  exit: (v) => Number.isSafeInteger(v) && Math.abs(v) <= 2 ** 31,
  variants: (v) => whole(v, 1000),
  part: (v) => whole(v, 60002),
  parts: (v) => whole(v, 60002),
  width: (v) => whole(v, 65536),
  height: (v) => whole(v, 65536),
  seconds: (v) => whole(v, 1e7),
  streams: (v) => whole(v, 100),
  bytes: (v) => whole(v, 1e14),
  total: (v) => whole(v, 1e14),
};
function safeFields(v) {
  const out = {};
  if (v && typeof v === "object")
    for (const [k, ok] of Object.entries(FIELDS))
      if (Object.hasOwn(v, k) && ok(v[k])) out[k] = v[k];
  return out;
}
// Steps repeat on a retry inside one task, so the latest record of a step wins.
function addStep(job, name, status, meta) {
  if (
    !STEPS.includes(name) ||
    !["started", "ok", "failed", "cancelled"].includes(status)
  )
    return job;
  const steps = [...(job.steps || [])],
    now = Date.now();
  const i = steps.findIndex((s) => s.step === name);
  const old = i < 0 ? null : steps[i];
  const begun = old?.status === "started" && status !== "started" ? old : null;
  const row = {
    ...(begun ? safeFields(begun) : {}),
    ...safeFields(meta),
    step: name,
    status,
    start: begun?.start ?? now,
    end: status === "started" ? null : now,
  };
  if (i < 0) steps.push(row);
  else steps[i] = row;
  return { ...job, steps };
}
// A lost connection or a stopped worker never reports the end of its step.
function closeSteps(job) {
  if (!["failed", "cancelled"].includes(job.state)) return job;
  for (const s of job.steps || [])
    if (s.status === "started")
      job = addStep(job, s.step, job.state, { code: job.error });
  return job;
}
function incompleteDownload(d, expected = 0) {
  if (!d) return false;
  if (["FILE_TOO_SHORT", "SERVER_CONTENT_LENGTH_MISMATCH"].includes(d.error)) return true;
  if (d.state !== "complete" || d.exists === false) return false;
  return (expected > 0 && Number.isSafeInteger(d.fileSize) && d.fileSize !== expected) ||
    (d.totalBytes > 0 && Number.isSafeInteger(d.bytesReceived) && d.bytesReceived < d.totalBytes);
}
function chromeFailure(d, expected = 0) {
  if (!d) return { code: "ERR_OUTPUT_NOT_FOUND", stage: "download" };
  const f = safeFields({
    stage: "download",
    chrome: d.error,
    bytes: d.state === "complete" && Number.isSafeInteger(d.fileSize) ? d.fileSize : d.bytesReceived,
    total: expected || d.totalBytes,
  });
  if (incompleteDownload(d, expected))
    f.code = "ERR_FILE_INCOMPLETE";
  else if (d.state === "complete")
    f.code = d.exists === false ? "ERR_OUTPUT_NOT_FOUND" : "ERR_OUTPUT_INVALID";
  else {
    // Chrome gives these two answers a name instead of a number.
    const status = { SERVER_FORBIDDEN: 403, SERVER_UNAUTHORIZED: 401 }[d.error];
    if (status) f.status = status;
    f.code = status
      ? httpCode(status)
      : d.error === "FILE_NO_SPACE"
        ? "ERR_DISK_FULL"
        : "ERR_CHROME_DOWNLOAD_INTERRUPTED";
  }
  return f;
}
// What kind of problem an error code is, and whether trying again can help.
const CATEGORIES = {
  access: /^ERR_(ACCESS_DENIED|HTTP_40[13])$/,
  expired: /^ERR_URL_EXPIRED$/,
  busy: /^ERR_(HTTP_429|HTTP_5XX)$/,
  http: /^ERR_(HTTP_404|UNKNOWN_HTTP_FAILURE|REDIRECT_BLOCKED)$/,
  network:
    /^ERR_(NETWORK|NETWORK_TIMEOUT|MANIFEST_FETCH|CHROME_DOWNLOAD_INTERRUPTED)$/,
  playlist: /^ERR_(PLAYLIST_INFO_ONLY|MANIFEST_|QUALITY_|AUDIO_NOT|AUDIO_INCOMP|RENDITION_)/,
  protected: /^ERR_(DRM_|PROTECTION_|PROVIDER_OFFICIAL_OFFLINE_ONLY)/,
  media: /^ERR_(VIDEO_|AUDIO_DOWNLOAD|PROVIDER_UNAVAILABLE|UNSUPPORTED_)/,
  incomplete: /^ERR_FILE_INCOMPLETE$/,
  output: /^ERR_(MUX_|FFMPEG_|CONTAINER_|OUTPUT_)/,
  disk: /^ERR_(DISK_|FILE_|STORAGE_FAILED)/,
  companion: /^ERR_COMPANION_/,
};
function errorCategory(code) {
  if (!code || code === "ERR_CANCELLED") return null;
  return (
    Object.keys(CATEGORIES).find((k) => CATEGORIES[k].test(code)) || "other"
  );
}
function retryAdvice(code, reason) {
  const kind = errorCategory(code);
  if (!kind) return null;
  if (["busy", "network", "companion", "incomplete"].includes(kind) || reason === "network")
    return "yes";
  return kind === "expired" || code === "ERR_HTTP_404" ? "new_source" : "no";
}
const ADVICE = {
  yes: "Có thể thử lại",
  new_source: "Cần nguồn mới: tải lại trang và phát video",
  no: "Thử lại với cùng nguồn thường không có ích",
};
const shortId = (task) =>
  /^[0-9a-f-]{36}$/.test(task || "") ? task.slice(0, 8).toUpperCase() : "";
// One line of facts about a failure, for the popup.
function failureFacts(f, { type, backend, task } = {}) {
  return [
    PLACES[f.stage] && "Giai đoạn: " + PLACES[f.stage],
    MANIFESTS[f.manifest],
    { video: "track hình", audio: "track tiếng" }[f.track],
    f.part && "đoạn " + f.part,
    f.status && "HTTP " + f.status,
    ["hls", "dash"].includes(type) && type.toUpperCase(),
    f.stage && BACKENDS[f.backend || backend],
    f.chrome && "Chrome: " + f.chrome,
    Number.isSafeInteger(f.bytes) && f.total > 0 && "Nhận " + f.bytes.toLocaleString("vi-VN") + "/" + f.total.toLocaleString("vi-VN") + " byte",
    f.exit && "FFmpeg mã " + f.exit,
    f.codec,
    REASONS[f.reason],
    f.wait && "máy chủ yêu cầu đợi " + f.wait + " giây",
    shortId(task) && "Mã chẩn đoán: " + shortId(task),
  ]
    .filter(Boolean)
    .join(" · ");
}
function taskReport(job, type) {
  const time = (n) => (Number.isFinite(n) ? new Date(n).toISOString() : null);
  const lost = ["ERR_COMPANION_DISCONNECTED", "ERR_COMPANION_UPDATE"].includes(
    job.error,
  );
  const q = job.mediaQuality;
  const f = safeFields(job.failure);
  const failed = job.state === "failed";
  return {
    task: /^[0-9a-f-]{36}$/.test(job.task) ? job.task : null,
    diagnosticId: shortId(job.task) || null,
    manifest:
      (job.steps || []).find((s) => s.step === "classify" && s.kind)?.kind ||
      null,
    failedStage: failed
      ? f.stage ||
        (job.steps || []).findLast((s) => s.status === "failed")?.step ||
        null
      : null,
    httpStatus: f.status || null,
    redirects: f.redirects ?? null,
    category: failed ? errorCategory(job.error) : null,
    retry: failed ? retryAdvice(job.error, f.reason) : null,
    protocol: ["hls", "dash"].includes(type) ? type : "direct",
    backend: job.native ? "companion" : "chrome",
    companion: job.native ? (lost ? "disconnected" : "connected") : "unused",
    state: Object.hasOwn(labels, job.state) ? job.state : null,
    selected: job.quality === "auto" ? "auto" : job.quality ? "manual" : null,
    error: Object.hasOwn(messages, job.error || "") ? job.error : null,
    integrity: ["verified", "bytes_verified", "unverified", "failed"].includes(job.integrity) ? job.integrity : null,
    bytesReceived: whole(job.receivedBytes, 1e14) ? job.receivedBytes : null,
    totalBytes: whole(job.totalBytes, 1e14) ? job.totalBytes : null,
    failure: job.failure ? safeFields(job.failure) : null,
    output:
      q?.phase === "verified"
        ? {
            width: q.width,
            height: q.height,
            audio: q.audio === true,
            audioConverted: q.converted === true,
            declaredHeight: q.declared || null,
          }
        : null,
    steps: STEPS.flatMap((name, i) =>
      (job.steps || [])
        .filter((s) => s.step === name)
        .map((s) => ({
          stage: i + 1,
          name,
          status: s.status,
          start: time(s.start),
          end: time(s.end),
          ms: s.end ? s.end - s.start : null,
          ...safeFields(s),
        })),
    ),
  };
}
const LANGUAGE = /^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8}){0,4}$/;
const pick = (v, list) => (list.includes(v) ? v : null);
function trackReport(t) {
  return {
    language: LANGUAGE.test(t.lang || "") ? t.lang : null,
    source: pick(t.format, ["hls", "vtt", "srt", "ttml", "mp4"]),
    origin: Object.hasOwn(TRACK_KINDS, t.kind) ? t.kind : "UNKNOWN",
    transcript: t.disabled ? "unsupported" : "from_subtitle",
  };
}
function exportReport(r) {
  return {
    state: pick(r.state, ["running", "completed", "failed"]),
    results: (r.rows || []).slice(0, 100).map((v) => ({
      ...trackReport(v),
      source: pick(v.source, ["vtt", "srt", "ttml"]),
      output: Object.hasOwn(SUB_FORMATS, v.output || "") ? v.output : null,
      error: Object.hasOwn(messages, v.error || "") ? v.error : null,
      cues: whole(v.cues, 1e6) ? v.cues : 0,
      skippedCues: whole(v.skipped, 1e6) ? v.skipped : 0,
    })),
  };
}
