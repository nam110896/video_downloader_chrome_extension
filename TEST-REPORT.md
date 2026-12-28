VIDEO STREAM DOWNLOADER 1.16.1 — TEST REPORT

Cơ sở: bản 1.16.0-Chrome-Only (bản 1.15.5 trước đó). Đây là một ZIP Chrome-only riêng, chưa cập nhật GitHub main.
Tham khảo cấu trúc thông số từ PDF người dùng và README yt-dlp. Không mở hoặc tải media của video mẫu bên ngoài.
Dữ liệu kiểm thử là fixture giả lập, không dùng các link CDN thật trong PDF.

PASS — Kiểm tra cú pháp JavaScript bằng node --check toàn bộ extension.
PASS — Manifest MV3 không khai báo nativeMessaging; JS không gọi sendNativeMessage/connectNative.
PASS — Chrome-only test: M4A/MP3/AAC phân loại, ranking độ phân giải và bitrate HLS, thứ tự tệp trực tiếp, bỏ qua nguồn không đủ điều kiện. Không suy đoán chất lượng từ dung lượng.
PASS — Phần worker trong unit.cjs không phụ thuộc jsdom: nguồn trực tiếp, nhóm HLS, đọc metadata, chặn yêu cầu tải stream ở bản này, download/cancel/resume, lỗi byte thiếu, Chrome-only byte check, tái khởi động worker, iframe, IPv6 và chẩn đoán.
PASS — provider, discover, facebook, live, record-errors, http regression suites.
PASS — HTML: không thiếu ID giao diện được JS tham chiếu; tất cả tệp script/css nội bộ tồn tại.
PASS — Render mock DOM (không phải browser thật): thẻ MP4 ưu tiên, danh sách Audio, bảng HLS 720p và chọn dòng cao nhất; trang nguồn không hỗ trợ chỉ hiện metadata, không hiện nút download/record.
CHƯA CHẠY — Trình duyệt Chrome thật, cài extension trên máy người dùng và kiểm thử tải xuống với nội dung thực. Môi trường có wrapper chromium nhưng thiếu tệp thực thi Chromium.
KHÔNG ÁP DỤNG — Test companion, FFmpeg/FFprobe, ghép mux; các thành phần đã được bỏ khỏi gói Chrome-only theo yêu cầu.

Quyết định: mặc định chọn cao nhất trong các chất lượng đã quan sát/công bố; chỉ đọc tối đa 3 playlist khi popup mở. Với nguồn không biết độ phân giải, không kết luận cao nhất. HLS/DASH chỉ cung cấp thông tin playlist và không hứa xuất MP4. Phiên bản được tăng lên 1.16.1 với màn hình YouTube riêng.


Kiểm thử 1.16.1 bổ sung:
PASS — Nhận diện YouTube watch, youtu.be, Shorts và từ chối hostname giả mạo.
PASS — Phần tử video: thuộc tính width/height/duration, vị trí phát, tín hiệu live; không đọc currentSrc.
PASS — Render DOM giả lập: thẻ YouTube, thời lượng/độ phân giải, nút YouTube Studio, hướng dẫn offline.
PASS — Provider exclusions và không có nút tải tệp media/ghi hình trong thẻ YouTube.
PASS — Các bộ regression direct download, HLS/DASH, audio và chẩn đoán chạy lại.
CHƯA CHẠY — Chrome thật trên máy người dùng, live YouTube và timing refresh trong trình duyệt.
