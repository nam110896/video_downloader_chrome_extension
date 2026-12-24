# Kế hoạch 1.9.0: dễ cài, dễ dùng, gọn hơn

Cơ sở: nhánh 1.8.0 (`3651d06`, PR #6). Không đổi bộ máy tải, không thêm quyền Chrome.

## Vấn đề ở 1.8.0

| Chỗ khó | Nguyên nhân | Cách sửa |
| --- | --- | --- |
| Phải chép ID 32 chữ cái rồi dán vào Companion | ID tiện ích phụ thuộc đường dẫn thư mục | Đặt `key` trong manifest để ID cố định; Companion biết sẵn ID |
| Mở Companion.exe chỉ thấy một danh sách chọn | Không có màn hình chính | Cửa sổ chính: trạng thái, một nút **Kết nối với Chrome**, các công cụ |
| Cài xong không biết làm gì tiếp | Không có hướng dẫn trong Chrome | Trang `setup.html` tự mở sau khi cài, có 3 bước và tự kiểm tra kết nối |
| Bấm tải rồi mới biết thiếu Companion | Popup không kiểm tra trước | Popup kiểm tra khi có nguồn HLS/DASH và chỉ đến trang hướng dẫn |
| Popup có hơn 10 nút, nhiều từ kỹ thuật | Mọi nguồn và công cụ hiện ngang hàng | Một thẻ video chính, một nút tải lớn; phần còn lại nằm trong mục thu gọn |
| Phải tìm cửa sổ Companion để tạm dừng hoặc hủy | Companion chỉ đọc một lệnh | Nút Tạm dừng, Tiếp tục, Hủy ngay trong popup |
| Phải bấm Quét lại mới biết video nào đang phát | Không tự quét | Popup tự đọc thẻ video khi mở (không gửi yêu cầu mạng) |
| Gói Full có mã nguồn và test | Đóng gói nguyên repo | Chỉ còn `extension`, `Windows`, tệp hướng dẫn và README |

## Giữ nguyên

- Không tự tải playlist khi mở popup, vì liên kết có thể chỉ dùng một lần. Danh sách chất lượng vẫn cần một cú bấm.
- Trình ghi màn hình, 3 server, chẩn đoán, xuất TXT, ghép tệp và mọi định dạng phụ đề.
- Gói Full vẫn khoảng 100 MB: FFmpeg và FFprobe chiếm hơn 70%.

## Rủi ro và quay lại

- ID tiện ích thay đổi một lần khi lên 1.9.0. Người dùng cũ gỡ tiện ích cũ, nạp lại thư mục và bấm Kết nối một lần. Các lựa chọn trong Cài đặt trở về mặc định.
- `key` là khóa công khai. Không lưu khóa riêng ở đâu cả.
- Quay lại: revert PR hoặc dùng gói 1.8.0 rồi đăng ký lại ID.

## Nghiệm thu

Cài từ đầu không cần chép ID; popup chỉ có một nút chính cho mỗi video; hủy và tạm dừng chạy từ popup; toàn bộ test cũ và mới đạt; gói Windows được CI chạy thử trên Windows.
