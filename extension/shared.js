const messages = {
  ERR_DISABLED: "Hãy bật phát hiện trong Cài đặt.",
  ERR_FRAME_PERMISSION:
    "Không đọc được khung phát. Kiểm tra quyền truy cập trang và iframe.",
  ERR_STORAGE_PROVIDER:
    "Máy chủ lưu trữ báo lỗi tài khoản dự án. Chọn nguồn khác.",
  ERR_NO_VIDEO_FOUND: "Chưa thấy video. Hãy phát video và quét lại.",
  ERR_UNSUPPORTED_FORMAT:
    "Nguồn không được hỗ trợ. Hãy thử một bản video khác.",
  ERR_DRM_PROTECTED: "Có dấu hiệu mã hóa. Chỉ sử dụng nguồn không được bảo vệ.",
  ERR_DOWNLOAD_FAILED:
    "Không thể xác nhận tệp tải. Kiểm tra lịch sử Chrome và dung lượng trống.",
  ERR_NETWORK_TIMEOUT: "Hết thời gian chờ. Kiểm tra mạng và thử lại.",
  ERR_ACCESS_DENIED:
    "Máy chủ từ chối (HTTP 401/403). Nguồn này cần phiên truy cập của trang nên tiện ích không tải được. Hãy dùng chức năng tải của nhà cung cấp.",
  ERR_NETWORK: "Không đọc được nguồn. Phát lại video để làm mới liên kết.",
  ERR_STORAGE_FAILED:
    "Không truy cập được bộ nhớ. Xóa danh sách cũ rồi thử lại.",
  ERR_COMPANION_UPDATE:
    "Companion đang dùng là bản cũ. Hãy thay thư mục Windows bằng bản trong gói Full 1.7.0.",
  ERR_COMPANION_DISCONNECTED:
    "Chưa kết nối Companion. Mở Companion.exe và đăng ký ID tiện ích.",
  ERR_INVALID_MEDIA_URL: "Nguồn không còn hợp lệ. Quét lại tab đang phát.",
  ERR_BUSY: "Tác vụ đang chạy. Đợi hoàn tất hoặc hủy trước khi tải lại.",
  ERR_COPY: "Không sao chép được. Kiểm tra quyền clipboard.",
  ERR_CANCELLED: "Đã hủy thao tác. Có thể thử lại.",
};
function problem(e) {
  const t = String(e?.message || e);
  if (Object.hasOwn(messages, t)) return t;
  if (e?.name === "TimeoutError") return "ERR_NETWORK_TIMEOUT";
  if (/mã hóa|bảo vệ|ContentProtection/.test(t)) return "ERR_DRM_PROTECTED";
  if (/cancel/i.test(t)) return "ERR_CANCELLED";
  if (/^HTTP 40[13]\b/.test(t)) return "ERR_ACCESS_DENIED";
  if (/HTTP|fetch|network/i.test(t)) return "ERR_NETWORK";
  return "ERR_UNSUPPORTED_FORMAT";
}
function describe(code) {
  return (messages[code] || messages.ERR_DOWNLOAD_FAILED) + " · " + code;
}
const labels = {
  queued: "Đang chờ",
  analyzing: "Đang phân tích",
  downloading: "Đang tải",
  merging: "Đang ghép",
  completed: "Đã tải xong",
  failed: "Thất bại",
  cancelled: "Đã hủy",
  external: "Xem trong Companion",
};
const edges = {
  queued: ["analyzing", "downloading", "external", "cancelled", "failed"],
  analyzing: [
    "downloading",
    "merging",
    "failed",
    "cancelled",
    "completed",
    "external",
  ],
  downloading: ["merging", "completed", "failed", "cancelled"],
  merging: ["completed", "failed", "cancelled"],
  failed: ["queued"],
  cancelled: ["queued"],
  completed: ["queued"],
  external: ["queued"],
};
const active = (s) =>
  ["queued", "analyzing", "downloading", "merging"].includes(s);
function transition(job, state, props = {}) {
  if (job.state !== state && !edges[job.state]?.includes(state))
    throw Error("ERR_DOWNLOAD_FAILED");
  return { ...job, ...props, state, updated: Date.now() };
}
const isSub = (x) => ["vtt", "srt"].includes(x.type);
const stream = (x) => ["hls", "dash"].includes(x.type);
const identity = (x) => JSON.stringify([x.frame ?? 0, x.type, x.url]);
