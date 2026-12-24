// One record per task: pipeline steps and failure details. Every value that
// reaches a report passes an allowlist here. No address, title or raw message.
const REASONS = {
  network: "mất kết nối",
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
  kind: word([
    "master",
    "media",
    "dash",
    "hls",
    "mp4",
    "webm",
    "mov",
    "m4v",
    "drive",
  ]),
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
function chromeFailure(d) {
  if (!d) return { code: "ERR_OUTPUT_NOT_FOUND", stage: "download" };
  const f = safeFields({
    stage: "download",
    chrome: d.error,
    bytes: d.bytesReceived,
    total: d.totalBytes,
  });
  if (d.state === "complete")
    f.code = d.exists === false ? "ERR_OUTPUT_NOT_FOUND" : "ERR_OUTPUT_INVALID";
  else
    f.code =
      {
        SERVER_FORBIDDEN: "ERR_ACCESS_DENIED",
        SERVER_UNAUTHORIZED: "ERR_ACCESS_DENIED",
        FILE_NO_SPACE: "ERR_DISK_FULL",
      }[d.error] || "ERR_CHROME_DOWNLOAD_INTERRUPTED";
  return f;
}
function taskReport(job, type) {
  const time = (n) => (Number.isFinite(n) ? new Date(n).toISOString() : null);
  const lost = ["ERR_COMPANION_DISCONNECTED", "ERR_COMPANION_UPDATE"].includes(
    job.error,
  );
  const q = job.mediaQuality;
  return {
    task: /^[0-9a-f-]{36}$/.test(job.task) ? job.task : null,
    protocol: ["hls", "dash"].includes(type) ? type : "direct",
    backend: job.native ? "companion" : "chrome",
    companion: job.native ? (lost ? "disconnected" : "connected") : "unused",
    state: Object.hasOwn(labels, job.state) ? job.state : null,
    selected: job.quality === "auto" ? "auto" : job.quality ? "manual" : null,
    error: Object.hasOwn(messages, job.error || "") ? job.error : null,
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
