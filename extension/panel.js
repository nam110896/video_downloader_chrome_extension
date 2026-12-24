// Explicit sampling. Copying the report never copies media addresses.
let lastReport = null,
  refreshing = false;
function showLive(live) {
  $("liveCounts").replaceChildren();
  $("liveEvents").replaceChildren();
  $("liveStatus").textContent = live?.started
    ? "Tự theo dõi từ " + new Date(live.started).toLocaleTimeString("vi-VN")
    : "Chưa có tín hiệu playlist hoặc đoạn media. Hãy phát video.";
  if (!live) return;
  const c = live.counts;
  for (const [label, value] of [
    ["Playlist HLS / DASH", (c.player_hls || 0) + " / " + (c.player_dash || 0)],
    ["Request đoạn media (ước tính)", c.player_segment_candidate || 0],
    ["Lần chuyển trang", live.generation],
    [
      "URL playlist thay đổi",
      live.playlists.reduce((n, p) => n + p.changes, 0),
    ],
    ["Sự kiện cũ đã bỏ", live.discardedEvents],
  ]) {
    const line = add($("liveCounts"), "p");
    add(line, "strong", label + " · ");
    add(line, "span", String(value));
  }
  for (const [actor, label] of [
    ["player", "Trình phát"],
    ["extension", "Extension"],
    ["companion", "Companion"],
  ]) {
    const parts = [200, 206, 401, 403, 404].map(
      (n) =>
        n +
        ": " +
        Object.entries(c)
          .filter(([k]) => k.startsWith(actor + "_") && k.endsWith("_" + n))
          .reduce((v, [, x]) => v + x, 0),
    );
    add($("liveCounts"), "p", label + " · " + parts.join(" | "));
  }
  for (const p of live.playlists) {
    add(
      $("liveEvents"),
      "p",
      p.id +
        " · lần đầu " +
        p.first +
        " · thay đổi " +
        p.changes +
        " · exp (UTC) " +
        (p.expiry || "không rõ"),
    );
  }
  for (const e of [...live.events].reverse()) {
    add(
      $("liveEvents"),
      "p",
      [
        e.at,
        e.actor,
        e.stage,
        e.source,
        e.status || "",
        e.result === "protection_marker_unverified"
          ? "Nghi ngờ dấu hiệu bảo vệ (chưa xác nhận DRM)"
          : e.change || e.result || "",
        e.markers?.join(", "),
        e.totalParts ? "Phần " + e.part + "/" + e.totalParts : "",
      ]
        .filter(Boolean)
        .join(" · "),
    );
  }
}
// The latest downloads of this tab, newest first.
function showTasks(tasks = []) {
  $("taskFacts").replaceChildren();
  $("taskFacts").hidden = !tasks.length;
  for (const t of tasks.slice(-3).reverse()) {
    const f = t.failure || {};
    const kind = { master: "playlist chính", media: "playlist đơn" };
    for (const [name, value] of [
      ["Mã chẩn đoán", t.diagnosticId],
      ["Trạng thái", labels[t.state]],
      ["Giao thức", t.protocol === "direct" ? "Tệp" : t.protocol.toUpperCase()],
      ["Loại playlist", kind[t.manifest] || t.manifest],
      ["Nơi tải", BACKENDS[t.backend]],
      [
        "Companion",
        { connected: "Đã kết nối", disconnected: "Mất kết nối" }[t.companion],
      ],
      [
        "Giai đoạn lỗi",
        t.failedStage &&
          [PLACES[t.failedStage] || t.failedStage, MANIFESTS[f.manifest]]
            .filter(Boolean)
            .join(" · "),
      ],
      ["HTTP", t.httpStatus],
      ["Kiểu nội dung", f.mime],
      ["Số lần chuyển hướng", t.redirects],
      ["Thời gian yêu cầu", f.requestMs != null && f.requestMs + " ms"],
      ["Nhóm lỗi", t.category],
      ["Thử lại", ADVICE[t.retry]],
    ])
      if (value || value === 0) metric(name, value, $("taskFacts"));
  }
}
// Every value already comes from an allowlist. This is a second lock.
function scrub(text) {
  return text
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"]+/gi, "[removed]")
    .replace(/eyJ[\w-]+\.[\w-]+(\.[\w-]+)?/g, "[removed]")
    .replace(/\bbearer\s+[^\s"]+/gi, "[removed]")
    .replace(
      /\b(cookie|authorization|token|session|sig|signature|password|key)=[^\s"&]+/gi,
      "[removed]",
    );
}
function reportText() {
  return (
    "VIDEO STREAM DOWNLOADER - LIVE DIAGNOSTIC REPORT\n" +
    "All times UTC. URL, host, token, cookies and authorization headers excluded. " +
    "JWT exp is unverified. HTTP counts are observed events, including repeated requests; segment candidates are heuristic. " +
    "Each entry in tasks lists numbered pipeline stages 1-11, the failing stage, fixed error codes, the Chrome interruption reason or FFmpeg exit code, and the output check. A stage that is absent was not reached. " +
    "ERR_HTTP_* codes state only the answer of the server: the cause is unknown unless reason is set. failure.manifest tells the first playlist from the child playlists. " +
    "No HTTP status means none was observed. Correlation is by playlist host/path within this session, not evidence of single-use tokens. " +
    "Companion events describe the selected parent playlist; child requests have their own stage. A protection_marker_unverified event means a conservative byte-pattern guard stopped processing, not confirmed DRM.\n" +
    "Ask AI to compare player/extension/companion, identify the failing stage, and list missing evidence without assuming DRM or token replay restrictions.\n\n" +
    scrub(JSON.stringify(lastReport, null, 2))
  );
}
const SUGGESTION_STATES = {
  on: "Đang bật",
  badge_only: "Chỉ biểu tượng",
  off: "Đang tắt",
  off_for_site: "Tắt cho trang này",
};
const yesNo = (v) => (v === undefined ? "Chưa rõ" : v ? "Có" : "Không");
function metric(name, value, parent = $("metrics")) {
  const row = add(parent, "div");
  add(row, "span", name);
  add(row, "strong", String(value));
}
function showReport(d) {
  lastReport = {
    version: chrome.runtime.getManifest().version,
    browser: navigator.userAgent.match(/Chrome\/([\d.]+)/)?.[1] || null,
    ...d,
  };
  showLive(d.live);
  showTasks(d.tasks);
  $("metrics").replaceChildren();
  $("recent").replaceChildren();
  const c = d.trace?.counts || {};
  const pair = (a, b) => (c[a] || 0) + " / " + (c[b] || 0);
  const state = $("diagStatus");
  state.textContent = !d.messaging
    ? "Worker không phản hồi. Tải lại tiện ích rồi thử lại."
    : !d.storage
      ? "Không đọc hoặc ghi được bộ nhớ phiên."
      : d.enabled === false
        ? "Tự động phát hiện đang tắt. Bật lại trong Cài đặt."
        : !d.trace
          ? "Đang theo dõi media tự động. Có thể đo chi tiết nếu cần."
          : (d.active ? "Đang đo" : "Đã dừng") +
            " từ " +
            new Date(d.trace.started).toLocaleTimeString("vi-VN") +
            " · " +
            (!c.requests && !c.responses
              ? "Chưa thấy sự kiện mạng."
              : !c.candidates
                ? "Chưa thấy dấu hiệu media."
                : "Đã thấy dấu hiệu media.");
  metric("Popup ↔ worker", d.messaging ? "Đã phản hồi" : "Lỗi");
  metric(
    "Listener trước yêu cầu / phản hồi",
    yesNo(d.before) + " / " + yesNo(d.registered),
  );
  metric(
    "Quyền webRequest / trang hiện tại",
    yesNo(d.network) + " / " + yesNo(d.page),
  );
  metric("Quyền trên mọi trang HTTP(S)", yesNo(d.allSites));
  metric("Ghi và đọc bộ nhớ phiên", yesNo(d.storage));
  metric("Lỗi lưu trữ kể từ khi worker chạy", d.workerStorageErrors ?? "—");
  metric(
    "Nguồn đã lưu / chờ xác minh IP",
    (d.sources ?? "—") + " / " + (d.pendingIP ?? "—"),
  );
  metric(
    "Manifest đã lưu / phân tích hỗ trợ",
    (d.manifests ?? "—") + " / " + (d.parsed ?? "—"),
  );
  if (d.scan) {
    metric("Khung đã quét / thẻ video", d.scan.frames + " / " + d.scan.videos);
    metric("Hiển thị / khớp URL mạng", d.scan.visible + " / " + d.scan.matched);
    metric("Blob / URL chưa khớp", d.scan.blob + " / " + d.scan.unmatched);
  }
  const v = d.discovery;
  if (v) {
    metric("Trang hiện tại", tab.url ? new URL(tab.url).hostname : "—");
    metric("Gợi ý tải", SUGGESTION_STATES[v.suggestions] || "Chưa rõ");
    metric("Bộ nhận diện · khung", v.adapter + " · " + v.frames);
    metric(
      "Video: có / thấy / đang phát",
      [v.found, v.visible, v.playing].join(" / "),
    );
    metric("Đã ghép nguồn / được gợi ý", v.matched + " / " + v.offered);
    metric("Trạng thái tải", v.states.join(", ") || "—");
    metric(
      "Nguồn / chất lượng / tiếng / phụ đề",
      [v.candidates, v.formats, v.audioTracks, v.subtitleTracks].join(" / "),
    );
    metric("Lỗi gần đây", v.errors?.join(", ") || "Không có");
  }
  if (d.trace) {
    metric("Lỗi iframe / lỗi media", pair("frameErrors", "mediaErrors"));
    metric("Từ chối kết nối / chặn từ máy", pair("refused", "clientBlocked"));
    metric("Yêu cầu / phản hồi", pair("requests", "responses"));
    metric("Trong iframe / từ cache", pair("inFrame", "cached"));
    metric("Dấu hiệu media / bị lọc tổng cộng", pair("candidates", "filtered"));
    metric("Dấu hiệu HLS / DASH", pair("hls", "dash"));
    metric("Đoạn media / âm thanh", pair("segment", "audio"));
    metric("Luồng định dạng riêng của trang", c.ownFormat || 0);
    metric("Media chưa rõ / khác", pair("unknown", "other"));
    metric("Thiếu IP / IP bị chặn", pair("noIP", "privateIP"));
    metric("HTML / HTTP ngoài 2xx", pair("html", "http"));
    metric("HTTP 401 hoặc 403 / lỗi mạng", pair("denied", "networkErrors"));
    metric("URL bị chặn / sai", pair("unsafe", "invalid"));
    metric("Vượt giới hạn đợt", c.full || 0);
    metric("Worker khởi động lại", c.restarts || 0);
    metric("Không có tab · toàn worker", d.trace.unassignedSinceWorkerStart);
    for (const r of [...d.trace.recent].reverse())
      add(
        $("recent"),
        "p",
        [r.status, r.kind, "khung " + r.frame, r.mime, r.reason].join(" · "),
      );
  }
  const hints = [];
  if (d.permissionCheckFailed) hints.push("Không kiểm tra được quyền.");
  if (d.allSites === false)
    hints.push(
      "Kiểm tra quyền trang, iframe và máy chủ media trong Chi tiết tiện ích.",
    );
  if (d.pendingIP)
    hints.push(
      "Có nguồn chưa xác minh IP. Chọn Đo và tải lại để bỏ qua bộ nhớ đệm của trình duyệt.",
    );
  if (c.unknown) hints.push("Chrome báo media nhưng thiếu định dạng xác định.");
  if (c.denied)
    hints.push(
      "Có phản hồi 401/403. Phản hồi này có thể không liên quan video.",
    );
  $("hints").textContent = hints.join(" ");
}
async function inspect(action = "diagnose") {
  let result;
  try {
    result = await Promise.race([
      request(action),
      new Promise((_, reject) =>
        setTimeout(() => reject(Error("timeout")), 5000),
      ),
    ]);
    if (!result || typeof result.registered !== "boolean")
      throw Error("no reply");
  } catch {
    showReport({ messaging: false });
    return false;
  }
  showReport({ ...result, messaging: true });
  return true;
}
const openGuide = () =>
  chrome.tabs.create({ url: chrome.runtime.getURL("setup.html") });
async function exportReport() {
  if (!(await inspect()))
    notify("Worker không phản hồi; xuất báo cáo lỗi kết nối.");
  const a = document.createElement("a");
  a.href = "data:text/plain;charset=utf-8," + encodeURIComponent(reportText());
  a.download =
    "VSD-Diagnostic-" + new Date().toISOString().replace(/[:.]/g, "-") + ".txt";
  document.body.append(a);
  a.click();
  a.remove();
}
function setupPanel() {
  bind($("diagnostics"), async () => {
    const open = $("panel").hidden;
    $("panel").hidden = !open;
    $("diagnostics").textContent = open ? "Trở lại" : "Trợ giúp";
    $("diagnostics").setAttribute("aria-expanded", String(open));
    $("list").hidden = open;
    $("refresh").hidden = open;
    $("settings").hidden = open;
    $("notice").hidden = true;
    $("prefs").hidden = true;
    $("settings").setAttribute("aria-expanded", "false");
    if (open) await inspect();
    else await sync();
  });
  bind($("measure"), async () => {
    if (await inspect("traceStart"))
      await chrome.tabs.reload(tab.id, { bypassCache: true });
  });
  bind($("updateReport"), () => inspect());
  bind($("resetReport"), () => inspect("traceClear"));
  bind($("exportReport"), exportReport);
  bind($("guide"), openGuide);
  setInterval(async () => {
    if ($("panel").hidden || refreshing) return;
    refreshing = true;
    try {
      await inspect();
    } finally {
      refreshing = false;
    }
  }, 2000);
  bind($("copyReport"), async () => {
    if (!lastReport) return;
    try {
      await navigator.clipboard.writeText(reportText());
      notify("Đã sao chép báo cáo không kèm URL.");
    } catch {
      throw Error("ERR_COPY");
    }
  });
}
