# Báo cáo kiểm thử Video Stream Downloader v1.15.3

- ESLint và Prettier: đạt.
- 10 nhóm JavaScript: unit, quality, live, record-errors, provider, discover, drive, drive-auto, pieces, http: đạt.
- Ca bổ sung: response thiếu hoặc lỗi một phần JSON vẫn đọc được metadata khác; title/duration fallback; nhiều phản hồi audio/video được gộp metadata không trùng theo itag; metadata mới cập nhật đúng itag; chuyển tài khoản không trộn dữ liệu giữa các tài khoản; xuất link đúng authuser/resourcekey.
- Kiểm thử giữ nguyên: không fetch kiểm tra quyền khi phát hiện, mở tải hoặc đọc danh sách. Không export signed preview URLs; trạng thái external không báo giả đã tải xong. 
- Kiểm tra phiên bản manifest, Companion và package; CRC ZIP, đồng nhất mã extension khi đóng gói.
- Không lấy video/nhạc từ Google Drive hoặc dịch vụ thật để kiểm thử. Chromium không có binary chạy được, chưa kiểm thử UI E2E, Windows thực tế hoặc native messaging thật trên máy Windows.
- Gói Full tái sử dụng runtime Windows từ bản 1.15.2. Không build lại binary/DLL/FFmpeg; source giữ toàn bộ tính năng ứng dụng trước, thay đổi metadata và link chính thức đã mô tả. PR chứa source; runtime Windows không được đưa vào Git.
