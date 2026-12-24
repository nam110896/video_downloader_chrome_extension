# Báo cáo kiểm thử Video Stream Downloader v1.15.4

- ESLint và Prettier (extension): đạt.
- 9 nhóm JavaScript chạy trên Linux: unit, quality, live, record-errors, provider, discover, facebook, pieces, http: đạt.
- Ca bổ sung: bỏ nguồn từ dịch vụ không được hỗ trợ dù xuất hiện qua iframe hoặc CDN; không tải từ dữ liệu phiên cũ; gợi ý và danh sách link lọc nguồn đó; mã lỗi chưa hỗ trợ tách khỏi lỗi quyền và DRM.
- Kiểm thử hồi quy: nhận diện MP4/HLS/DASH, metadata Facebook giả lập, mã lỗi HTTP, phạm vi byte, quản lý tác vụ, quyền Chrome, kiểm tra nội dung và chẩn đoán.
- Python: test_join và test_versions đạt (Linux, FFmpeg cục bộ và môi trường giả lập Windows).
- Chưa chạy kiểm thử popup và E2E bằng Chromium vì không có binary Playwright; chưa thử trên Windows thật, native messaging thật hoặc trang web thật. CI được cấu hình để chạy tiếp các bài kiểm thử trình duyệt.
- Báo cáo dành cho mã nguồn; chưa tạo gói Windows hoặc Chrome trong môi trường kiểm thử hiện tại.
