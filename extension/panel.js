// Explicit sampling. Copying the report never copies media addresses.
let lastReport = null;
const yesNo = (v) => (v === undefined ? "Chưa rõ" : v ? "Có" : "Không");
function metric(name, value) {
  const row = add($("metrics"), "div");
  add(row, "span", name);
  add(row, "strong", String(value));
}
function showReport(d) {
  lastReport = { version: chrome.runtime.getManifest().version, ...d };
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
          ? "Bấm Đo và tải lại, phát video rồi mở lại Chẩn đoán."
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
  if (d.trace) {
    metric("Lỗi iframe / lỗi media", pair("frameErrors", "mediaErrors"));
    metric("Từ chối kết nối / chặn từ máy", pair("refused", "clientBlocked"));
    metric("Yêu cầu / phản hồi", pair("requests", "responses"));
    metric("Trong iframe / từ cache", pair("inFrame", "cached"));
    metric("Dấu hiệu media / bị lọc tổng cộng", pair("candidates", "filtered"));
    metric("Dấu hiệu HLS / DASH", pair("hls", "dash"));
    metric("Đoạn media / âm thanh", pair("segment", "audio"));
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
function setupPanel() {
  bind($("diagnostics"), async () => {
    const open = $("panel").hidden;
    $("panel").hidden = !open;
    $("diagnostics").textContent = open ? "Trở lại" : "Chẩn đoán";
    $("diagnostics").setAttribute("aria-expanded", String(open));
    $("list").hidden = open;
    $("toolbar").hidden = open;
    $("settings").hidden = open;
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
  bind($("copyReport"), async () => {
    if (!lastReport) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(lastReport, null, 2));
      notify("Đã sao chép báo cáo không kèm URL.");
    } catch {
      throw Error("ERR_COPY");
    }
  });
}
