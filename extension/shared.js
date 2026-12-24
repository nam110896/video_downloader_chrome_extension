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
  ERR_PROVIDER_OFFICIAL_OFFLINE_ONLY:
    "Dịch vụ này chỉ cho xem offline trong ứng dụng chính thức. Bấm Cách xem offline để đọc hướng dẫn của họ.",
  ERR_PROTECTION_UNCONFIRMED:
    "Nguồn có dấu hiệu bảo vệ nhưng chưa xác nhận DRM nên đã dừng. Chọn nguồn khác hoặc dùng chức năng tải của trang.",
  ERR_DOWNLOAD_FAILED:
    "Tải không thành công nhưng chưa rõ nguyên nhân. Lưu báo cáo lỗi trong Trợ giúp, rồi thử lại.",
  ERR_MANIFEST_FETCH:
    "Không tải được playlist. Phát lại video để làm mới nguồn rồi thử lại.",
  // Sent by Companions before 1.13.
  ERR_MANIFEST_PARSE:
    "Không hiểu nội dung playlist. Phát lại video hoặc chọn nguồn khác.",
  ERR_MANIFEST_PARSE_FAILED:
    "Đã nhận playlist nhưng không hiểu nội dung. Phát lại video hoặc chọn nguồn khác.",
  ERR_MANIFEST_INVALID:
    "Máy chủ trả về nội dung không phải playlist. Tải lại trang, phát video rồi quét lại.",
  ERR_QUALITY_NOT_FOUND:
    "Playlist không còn chất lượng đã chọn. Bấm Đọc lại rồi chọn lại.",
  ERR_AUDIO_NOT_FOUND:
    "Không tìm thấy track tiếng mà playlist khai báo. Bấm Đọc lại hoặc chọn track khác.",
  ERR_AUDIO_INCOMPATIBLE:
    "Track tiếng đã chọn không thuộc chất lượng này. Chọn chất lượng khác hoặc để tiếng Tự động.",
  ERR_OUTPUT_VIDEO_MISSING:
    "Tệp sau khi ghép không có hình nên không được lưu. Thử chất lượng khác.",
  ERR_SUBTITLE_NOT_FOUND:
    "Không còn phụ đề đã chọn. Bấm Đọc lại hoặc Quét lại.",
  ERR_TRANSCRIPT_NOT_FOUND:
    "Phụ đề này không có lời thoại để xuất. Chọn track khác.",
  ERR_SUBTITLE_ACCESS_DENIED:
    "Máy chủ từ chối phụ đề này. Dùng chức năng tải của trang nếu có.",
  ERR_SUBTITLE_DOWNLOAD_FAILED:
    "Không tải hoặc lưu được phụ đề. Bật phụ đề trên trang, quét lại rồi thử lại.",
  ERR_SUBTITLE_PARSE_FAILED:
    "Nội dung không phải phụ đề hợp lệ. Chọn track khác.",
  ERR_SUBTITLE_CONVERSION_FAILED:
    "Không chuyển được định dạng mà giữ đủ nội dung. Thử tải định dạng gốc.",
  ERR_SUBTITLE_UNSUPPORTED:
    "Kiểu đóng gói phụ đề này chưa được hỗ trợ. Chọn track khác.",
  ERR_SUBTITLE_OUTPUT_INVALID:
    "Tệp phụ đề đã lưu không đúng. Kiểm tra dung lượng trống rồi thử lại.",
  ERR_RENDITION_NOT_FOUND:
    "Playlist không còn chất lượng hoặc track đã chọn. Bấm Đọc lại rồi chọn lại.",
  ERR_VIDEO_DOWNLOAD:
    "Không tải được dữ liệu hình. Phát lại video rồi bấm Thử lại.",
  ERR_AUDIO_DOWNLOAD:
    "Không tải được dữ liệu tiếng. Phát lại video rồi bấm Thử lại.",
  ERR_CHROME_DOWNLOAD_INTERRUPTED:
    "Chrome ngắt lượt tải. Kiểm tra mạng và mục Đã tải rồi thử lại.",
  ERR_REDIRECT_BLOCKED:
    "Máy chủ chuyển hướng sang địa chỉ khác. Ứng dụng không đi theo để bảo vệ máy. Chọn nguồn khác.",
  ERR_URL_EXPIRED:
    "Liên kết đã hết hạn. Tải lại trang, phát video rồi tải ngay từ nguồn mới.",
  ERR_FFMPEG_FAILED:
    "FFmpeg hoặc FFprobe không chạy được. Chép lại thư mục Windows từ gói Full.",
  ERR_MUX_FAILED:
    "Không ghép được hình và tiếng thành MP4. Thử chất lượng khác.",
  ERR_CONTAINER_UNSUPPORTED:
    "Codec của nguồn không lưu được trong MP4 nếu không mã hóa lại. Bật Lưu MKV trong Cài đặt hoặc chọn chất lượng khác.",
  ERR_OUTPUT_NOT_FOUND:
    "Không thấy tệp sau khi tải. Kiểm tra phần mềm diệt virus và thư mục Downloads.",
  ERR_OUTPUT_INVALID:
    "Tệp tải về không hợp lệ. Thử lại hoặc chọn chất lượng khác.",
  ERR_ONLY_A_PIECE:
    "Nguồn này chỉ là một đoạn của video nên tệp sẽ không mở được. Tải lại trang, phát video rồi thử lại.",
  ERR_OUTPUT_AUDIO_MISSING:
    "Tệp sau khi ghép không có tiếng nên không được lưu. Thử chất lượng khác.",
  ERR_DISK_FULL: "Ổ đĩa không đủ chỗ trống. Giải phóng dung lượng rồi thử lại.",
  ERR_FILE_WRITE:
    "Không ghi được tệp. Kiểm tra quyền ghi thư mục Downloads rồi thử lại.",
  ERR_NETWORK_TIMEOUT: "Hết thời gian chờ. Kiểm tra mạng và thử lại.",
  ERR_ACCESS_DENIED:
    "Máy chủ xác nhận nguồn này bị giới hạn truy cập nên không tải được bằng cách được hỗ trợ.",
  ERR_HTTP_401:
    "Máy chủ trả về HTTP 401 cho nguồn này. Chưa xác định được nguyên nhân cụ thể.",
  ERR_HTTP_403:
    "Máy chủ từ chối truy cập nguồn (HTTP 403). Chưa xác định được nguyên nhân cụ thể.",
  ERR_HTTP_404:
    "Máy chủ không tìm thấy nguồn (HTTP 404). Tải lại trang, phát video rồi quét lại.",
  ERR_HTTP_429:
    "Máy chủ báo quá nhiều yêu cầu (HTTP 429). Đợi một lúc rồi thử lại.",
  ERR_HTTP_5XX: "Máy chủ của nguồn đang lỗi (HTTP 5xx). Hãy thử lại sau.",
  ERR_UNKNOWN_HTTP_FAILURE:
    "Máy chủ trả về mã HTTP không mong đợi. Lưu báo cáo để kiểm tra.",
  ERR_NETWORK: "Không đọc được nguồn. Phát lại video để làm mới liên kết.",
  ERR_STORAGE_FAILED:
    "Không truy cập được bộ nhớ. Xóa danh sách cũ rồi thử lại.",
  ERR_COMPANION_UPDATE:
    "Companion đang dùng là bản cũ. Hãy thay thư mục Windows bằng bản trong gói Full 1.15.0.",
  ERR_COMPANION_DISCONNECTED:
    "Chưa kết nối Companion. Mở Windows\\Companion.exe, phần mềm sẽ tự kết nối.",
  ERR_INVALID_MEDIA_URL: "Nguồn không còn hợp lệ. Quét lại tab đang phát.",
  ERR_BUSY: "Tác vụ đang chạy. Đợi hoàn tất hoặc hủy trước khi tải lại.",
  ERR_COPY: "Không sao chép được. Kiểm tra quyền clipboard.",
  ERR_DRIVE_DENIED:
    "Google xác nhận tệp bị giới hạn quyền tải. Hãy kiểm tra quyền trong Drive hoặc xin chủ tệp cho phép tải.",
  ERR_DRIVE_ACCESS:
    "Tài khoản Google đang dùng chưa được chia sẻ tệp này. Hãy đổi sang tài khoản được chia sẻ hoặc xin quyền truy cập.",
  ERR_DRIVE_UNKNOWN:
    "Chưa rõ quyền tải: Google không nói tệp được tải hay bị chặn. Hãy bấm Kiểm tra lại hoặc mở tệp trong Drive.",
  ERR_DRIVE_CHECK:
    "Chưa hỏi được Google vì lỗi mạng hoặc máy chủ. Đây không phải lỗi quyền tải. Hãy bấm Kiểm tra lại.",
  ERR_DRIVE_MISSING:
    "Google không tìm thấy tệp. Tệp có thể đã bị xóa hoặc đổi link. Hãy mở lại tệp trong Drive.",
  ERR_DRIVE_UNSUPPORTED:
    "Google cho tải tệp này, nhưng đây không phải video nên tiện ích không hỗ trợ. Hãy tải trong Google Drive.",
  ERR_DRIVE_LINK:
    "Google từ chối nguồn của chất lượng này. Đây không phải bằng chứng rằng chủ tệp đã tắt quyền tải. Hãy kiểm tra lại quyền trong Drive.",
  ERR_DRIVE_QUOTA:
    "Google báo tệp này đã hết lượt tải. Hãy thử lại sau vài giờ.",
  ERR_DRIVE_LOGIN:
    "Hãy đăng nhập Google trong Chrome bằng tài khoản xem được tệp, rồi thử lại.",
  ERR_CANCELLED: "Đã hủy thao tác. Có thể thử lại.",
};
function problem(e) {
  const t = String(e?.message || e);
  if (Object.hasOwn(messages, t)) return t;
  if (e?.name === "TimeoutError") return "ERR_NETWORK_TIMEOUT";
  if (/mã hóa|bảo vệ|ContentProtection/.test(t)) return "ERR_DRM_PROTECTED";
  if (/cancel/i.test(t)) return "ERR_CANCELLED";
  const status = Number(t.match(/^HTTP (\d{3})\b/)?.[1]);
  if (status) return httpCode(status);
  if (/HTTP|fetch|network/i.test(t)) return "ERR_NETWORK";
  return "ERR_UNSUPPORTED_FORMAT";
}
function httpCode(status) {
  if (status >= 500) return "ERR_HTTP_5XX";
  return [401, 403, 404, 429].includes(status)
    ? "ERR_HTTP_" + status
    : "ERR_UNKNOWN_HTTP_FAILURE";
}
// Another request for the same address would only be refused again.
const refused = (code) =>
  ["ERR_ACCESS_DENIED", "ERR_HTTP_401", "ERR_HTTP_403"].includes(code);
// Whether the address itself states an expiry time that has passed.
function pastExpiry(address) {
  const text = address.split("#")[0];
  const ends = [];
  const plain = text.match(
    /[/?&=~](?:expires?|exp)[=/](\d{10})(?=[/&~?]|$)/i,
  )?.[1];
  if (plain) ends.push(plain * 1000);
  const start = text.match(
    /[?&]X-Amz-Date=(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z(?=&|$)/,
  );
  const length = text.match(/[?&]X-Amz-Expires=(\d{1,7})(?=&|$)/)?.[1];
  if (start && length) {
    const [y, mo, ...rest] = start.slice(1).map(Number);
    ends.push(Date.UTC(y, mo - 1, ...rest) + length * 1000);
  }
  // Only the time is read from a token. It is not checked, kept or sent.
  for (const [, body] of text.matchAll(/eyJ[\w-]*\.([\w-]{2,8192})\.[\w-]+/g))
    try {
      const { exp } = JSON.parse(
        atob(body.replace(/-/g, "+").replace(/_/g, "/")),
      );
      if (Number.isSafeInteger(exp)) ends.push(exp * 1000);
    } catch {
      // Not a token.
    }
  return ends.length > 0 && Math.min(...ends) < Date.now();
}
// With a known stage, say what was refused.
const TARGETS = {
  playlist: "playlist",
  segment: "đoạn media",
  download: "tệp",
};
function describe(code, failure) {
  let text = messages[code] || messages.ERR_DOWNLOAD_FAILED;
  if (code === "ERR_HTTP_403" && Object.hasOwn(TARGETS, failure?.stage || ""))
    text = text.replace("nguồn", TARGETS[failure.stage]);
  return text + " · " + code;
}
const labels = {
  queued: "Đang chờ",
  analyzing: "Đang phân tích",
  downloading: "Đang tải",
  verifying: "Đang kiểm tra dữ liệu",
  merging: "Đang ghép",
  verifying_output: "Đang kiểm tra MP4",
  completed: "Đã tải xong",
  failed: "Thất bại",
  cancelled: "Đã hủy",
  external: "Xem trong Companion",
};
const edges = {
  queued: ["analyzing", "downloading", "external", "cancelled", "failed"],
  analyzing: [
    "downloading",
    "verifying",
    "merging",
    "failed",
    "cancelled",
    "completed",
    "external",
  ],
  downloading: ["verifying", "merging", "completed", "failed", "cancelled"],
  verifying: ["merging", "failed", "cancelled"],
  merging: ["verifying_output", "completed", "failed", "cancelled"],
  verifying_output: ["completed", "failed", "cancelled"],
  failed: ["queued"],
  cancelled: ["queued"],
  completed: ["queued"],
  external: ["queued"],
};
const active = (s) =>
  [
    "queued",
    "analyzing",
    "downloading",
    "verifying",
    "merging",
    "verifying_output",
  ].includes(s);
function transition(job, state, props = {}) {
  if (job.state !== state && !edges[job.state]?.includes(state))
    throw Error("ERR_DOWNLOAD_FAILED");
  return { ...job, ...props, state, updated: Date.now() };
}
const isSub = (x) => ["vtt", "srt", "ttml"].includes(x.type);
const stream = (x) => ["hls", "dash"].includes(x.type);
const identity = (x) => JSON.stringify([x.frame ?? 0, x.type, x.url]);
// Saves a text file from an extension page.
function saveTxt(name, text) {
  const a = document.createElement("a");
  const url = URL.createObjectURL(
    new Blob(["\ufeff" + text], { type: "text/plain;charset=utf-8" }),
  );
  a.href = url;
  a.download =
    name + "-" + new Date().toISOString().replace(/[:.]/g, "-") + ".txt";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
