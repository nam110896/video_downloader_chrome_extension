# Video Stream Downloader 1.16.1 — Chrome Only

Tiện ích Chrome Manifest V3 để nhận diện nguồn video, audio và phụ đề tương thích, xem thông tin chất lượng và tải tệp trực tiếp bằng Chrome. Phiên bản 1.16.1 chỉ cần thư mục extension; không chạy native host hay chương trình Windows.

## Cài đặt

1. Tải và giải nén gói Chrome Only.
2. Mở `chrome://extensions/`, bật Developer mode.
3. Chọn Load unpacked và chọn thư mục `extension` (có manifest.json). Nếu đã cài bản cũ, thay thư mục rồi Reload.
4. Ghim biểu tượng tiện ích, mở trang media được phép tải rồi bấm biểu tượng.

## Chức năng

- Nhận diện MP4, WebM, M4A, MP3, AAC, MOV, M4V và phụ đề.
- Video/audio tải riêng bằng Chrome, ưu tiên độ phân giải cao nhất quan sát được.
- HLS/DASH: hiển thị danh sách chất lượng, codec, bitrate và loại audio; cho phép sao chép link playlist tương thích nhưng không tự xuất MP4.
- So sánh số byte tải, phát hiện `ERR_FILE_INCOMPLETE`. Số byte đầy đủ không chứng minh nội dung toàn vẹn.
- Chế độ thông tin YouTube: nhận diện watch/Shorts/live/embed, hiển thị video ID công khai, tên, thời lượng, độ phân giải đang phát và vị trí. Tự cập nhật khi popup mở. Mở YouTube Studio cho video của chính mình và xem hướng dẫn offline chính thức.
- Không trích xuất luồng hoặc URL tải Video/Audio của YouTube. Không thay đổi các loại trừ dịch vụ của phiên bản trước.

Bản Chrome-only không cần Companion, Python, FFmpeg, FFprobe, yt-dlp hay phần mềm Windows. Không tự ghép/chuyển mã video/audio. Source media có sẵn và được phép vẫn tải riêng được.

## Phát triển

- Node.js 24 được khuyên dùng cho kiểm thử.
- `npm test`: bộ kiểm thử Chrome-only, không cần cài dependency.
- `npm run lint`: kiểm tra cú pháp JS (không phải kiểm thử trình duyệt).
- `npm run test:dom`: kiểm thử DOM tùy chọn, cần npm ci.
- `npm run package`: đóng ZIP Chrome Only (cần Python 3 dùng trong CI hoặc khi build mã nguồn, không cần khi cài extension).

Gói ZIP chỉ chứa thư mục extension, hướng dẫn và báo cáo kiểm thử. Các tệp Companion, Windows và ghi chú phiên bản cũ còn trong repository để tham khảo lịch sử; không được thực thi hay đóng gói bởi quy trình Chrome-only. Các bộ test native host cũ không nằm trong kiểm thử mặc định.

Xem [TEST-REPORT.md](TEST-REPORT.md) về phạm vi kiểm thử và [HUONG-DAN.txt](HUONG-DAN.txt) để cài đặt.
