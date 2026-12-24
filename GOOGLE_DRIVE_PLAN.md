# Kế hoạch 1.12.0: Google Drive, danh sách link TXT, tên video

Yêu cầu ngày 2026-12-24: áp dụng thuật toán đã phân tích để tải video Google Drive, xuất các link tìm được ra tệp TXT bằng nút trong Cài đặt và trang hướng dẫn, và cho biết tên hoặc nội dung video Facebook trước khi tải.

## 1. Google Drive

| Bước | Cách làm | Tệp |
| --- | --- | --- |
| Lấy danh sách | Đọc phản hồi `/v1/drive/media/<id>/playback` mà trình phát tự gọi khi mở video. Không dùng quyền `debugger`, không tự gọi lại API | `drive-page.js`, `drive-relay.js` |
| Hiểu từng link | `itag`, độ phân giải, codec, dung lượng, giờ hết hạn, tên tệp. Hỗ trợ cả hai kiểu JSON đã biết | `drive-formats.js` |
| Kiểm tra quyền | Hỏi trang tải chính thức của Drive. Chỉ tải khi Google cho tài khoản đang đăng nhập tải tệp | `drive.js` |
| Chọn | Tệp gốc (mặc định), từng chất lượng, chỉ tiếng | `ui.js` |
| Tải nhanh | Chia đoạn 4 MB, 6 kết nối, bằng header `Range` chuẩn. Link giữ nguyên, không sửa tham số. Đếm byte từng đoạn | `pieces.js` |
| Ghép | Hình và tiếng riêng thì Companion ghép và kiểm tra, xong mới xóa hai tệp tạm. Không có Companion thì giữ hai tệp | `companion/main.py` |

**Khác với Drive Course Grabber:** không `debugger`, không sửa `range` trong link, không tự mở hàng loạt video, và không tải tệp mà chủ tệp đã tắt quyền tải xuống.

## 2. Tệp TXT danh sách link

- Nút **Lưu danh sách link (TXT)** ở Cài đặt và ở trang Hướng dẫn cài đặt.
- Gồm mọi tab đang mở: tên, loại, chất lượng, dung lượng, thời lượng, giờ hết hạn, cách tải và địa chỉ đầy đủ.
- Tệp có link kèm chữ ký truy cập, nên đầu tệp có lời nhắc không chia sẻ. Tệp chỉ lưu trên máy. Báo cáo lỗi TXT cũ vẫn không chứa địa chỉ.
- Không ghi nguồn bị mã hóa, nguồn chưa xác minh và link phát của tệp Drive bị khóa tải.

## 3. Tên và nội dung video Facebook

1. Link video của Facebook và Instagram mang mã video, thời lượng, chất lượng, loại track trong tham số `efg`. Đọc ngay trong máy.
2. Khi lướt, đọc tên người đăng và nội dung bài quanh video, nhớ theo mã video trong phiên.
3. Popup hiện "Người đăng - nội dung", thời lượng, chất lượng, và ghi rõ nguồn chỉ có hình, chỉ có tiếng hoặc chỉ là một phần. Tên này cũng là tên tệp.
4. Không biết tên thì hiện "Video Facebook", thời lượng và bốn số cuối của mã.
5. Nút **Xem thử** phát video ngay trong popup.

## 4. Kiểm thử

Mẫu tự tạo trong Node và Chromium, Companion với FFmpeg thật. Không có Google Drive hay Facebook thật trong môi trường này, nên hai phần đó cần chạy thử trên máy người dùng.

## 5. Quay lại

Chép lại gói 1.11.1. ID và cài đặt không đổi.
