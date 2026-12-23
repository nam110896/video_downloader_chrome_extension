# CODE AUDIT REPORT • v1.0 → v1.1

Đối chiếu mã nguồn tại 0049a65. Vị trí dưới đây thuộc phiên bản trước nâng cấp. Repo dùng JavaScript MV3, không có content script hay thư viện chạy trong popup. Giữ webRequest, downloads, Native Messaging, PySide6 và FFmpeg. Giữ cấu hình local và định dạng mục nguồn phiên cũ. Bản sao làm việc tách biệt, nhánh riêng.

| Ưu tiên | Vị trí | Nguyên nhân và tác động | Cách xử lý |
| --- | --- | --- | --- |
| P0 | extension/style.css 3–9, index.html | max-width theo viewport và overflow-wrap:anywhere có thể ép popup và bẻ chữ. | Đặt chiều rộng ở gốc, chỉ cuộn danh sách, thử nhiều chiều rộng và chuỗi dài. |
| P0 | ui.js download 57–83 | Bộ đếm trong popup mất khi đóng, complete chưa kiểm tra tồn tại và kích thước. | Theo dõi ID qua worker, khôi phục bằng downloads.search, chỉ hiện hoàn tất khi có bằng chứng tệp. |
| P1 | worker.js edit 8–26, onResponseStarted | Một hàng đợi ghi cả tab cho mỗi lần đọc Range. Khóa URL bỏ qua frame. Không ghi nhận đoạn không có manifest. | Gom theo đợt, khử trùng theo frame, loại và URL. Giữ dấu hiệu đoạn có giới hạn. |
| P1 | worker.js onAlarm, onRemoved | Cờ badge cũ có thể còn lại, lỗi bị nuốt, có tranh chấp khi xóa trong popup. | Một đường ghi, báo lỗi đã lọc, hủy đợt đang chờ khi đổi trang. |
| P1 | worker.js onMessage, companion/main.py main | Phản hồi đầu tiên chỉ xác nhận kết nối, chưa có trạng thái ghép. | Kiểm tra nguồn theo tab và frame, phản hồi tiến trình sau xác nhận. Companion cũ chỉ báo bàn giao. |
| P1 | analysis.js parseMedia, ui.js actions | Cho bấm tải luồng live hoặc DASH thiếu template. | Ghi rõ lý do, khóa tải với cấu trúc không hỗ trợ và dấu hiệu mã hóa. |
| P1 | companion/engine.py save | Kiểm tra track và thời lượng tổng, chưa đối chiếu độ dài hai track. | Kiểm tra sai lệch trên mẫu, giữ remux và không tự chỉnh đồng bộ. |
| P2 | ui.js render, init | Tạo lại mọi thẻ, mất trạng thái khi lọc, bắt lỗi rời rạc. | Phân trang, lưu lựa chọn, thông báo có mã và cách khắc phục. |
| P2 | manifest.json, worker.js | Quyền rộng cần cho iframe/CDN, URL iframe có query được giữ thừa. | Giữ quyền hiện tại, CSP riêng, giảm dữ liệu URL và giới hạn thời gian lưu. |
| P2 | tests/browser.cjs, tests/popup.cjs | Kiểm thử trước chưa tải và hủy thật qua Chrome. | Kiểm thử fixture trong Chromium và hồi quy thao tác popup. |
| P3 | index.html và style.css | Thiếu nhãn và trạng thái focus. | Nút HTML, nhãn, thông báo live, tương phản sáng/tối. |

Không tìm thấy nhu cầu thêm debugger, chèn mã trang hay gửi dữ liệu cho bên thứ ba. URL nguồn cần cho thao tác tải vẫn có thể chứa query ký tạm trong storage.session. Không đưa URL vào log hoặc lịch sử riêng. Không thể xác nhận vắng mọi lỗ hổng phụ thuộc chỉ bằng đọc mã.
