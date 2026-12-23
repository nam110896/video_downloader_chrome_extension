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

## Kết quả và cách đối chiếu

- Đo v1.0 và v1.1 cùng tiến trình thử Node 24, mỗi lượt bắn 1.000 sự kiện HTTP 206 giống nhau rồi buộc ghi hết hàng đợi. Cả hai còn một nguồn. Bản cũ gọi storage.session.set 1.000 lần, bản mới gọi 1 lần. Thời gian một lượt lần lượt là 34,6 ms và 12,5 ms trong môi trường mô phỏng. Không suy rộng sang CPU, RAM hay tốc độ mạng thực.
- JavaScript dùng ESLint, Prettier, không thêm mã bên thứ ba vào tiện ích. npm audit ban đầu cảnh báo jsdom/parse5 của bộ test. Sau nâng jsdom, không còn cảnh báo npm tại thời điểm kiểm tra. Đây không phải kết quả quét toàn bộ Python, FFmpeg hoặc Qt.
- Kiểm thử cục bộ đạt với từng nhóm phân loại, lưu phiên, phục hồi, hủy, thử lại, chặn tệp rỗng, DRM, lỗi mạng và điều hướng. Popup thử ở 380/420/440 px, chuỗi dài và ký tự HTML. FFprobe đọc cả hình và đường âm thanh im lặng trên hai mẫu HLS và DASH dài khoảng 3 giây. Chưa kiểm chứng đồng bộ lời thoại của phim dài.
- GitHub Actions chạy bài tích hợp trên Chromium. Bản sao tạm dùng địa chỉ loopback và tắt hộp thoại chọn tệp để kiểm tra tải tự động. Không thay đổi các giới hạn này trong bản phát hành. Đối chiếu từng lần chạy trong mục Actions, gồm cả bài ping Windows. Mẫu giả lập không kiểm chứng trang phim cụ thể.
- Chưa thử thủ công quy trình đăng ký qua giao diện Windows, tương tác Chrome với cửa sổ Save As, lớp bảo vệ trang hoặc các mức thu phóng Windows. Sau khi chuyển trang, theo dõi tại lịch sử Chrome hoặc cửa sổ Companion. Chưa hỗ trợ DASH nhiều Period, HLS live và giải mã nội dung.

## 1.2 • Điều tra lỗi không thấy video

- Listener đăng ký đồng bộ ở cấp worker. Bổ sung onBeforeRequest và onErrorOccurred để đối chiếu với onResponseStarted. Việc kiểm tra hasListener chỉ cho biết trạng thái hiện tại. Đợt đo chủ động bắt đầu trước khi tải lại.
- V1.1 đã nhận MP4 qua MIME khi tên không đuôi và xử lý request con có frameId. Nó bỏ qua nội dung phản hồi của chính tài liệu iframe, lọc nhầm IPv6 bắt đầu 2001 và loại im lặng mọi phản hồi thiếu IP. Tái hiện bằng sự kiện mẫu. Đã sửa nhận diện, giữ chặn địa chỉ nội bộ và không cho tải nguồn chưa xác minh.
- TabId âm không được gán cho trang. Đo riêng lỗi bộ nhớ, kiểm tra quyền và trao đổi popup với worker. Tự cập nhật khi nguồn của tab thay đổi. Không thêm quyền hoặc sửa trang phát.
- Trang thử nghiệm trả HTTP 403 và hiển thị bước xác minh người thật trước trình phát. Chưa xác nhận được nguyên nhân trên máy người dùng. Không có bằng chứng xác định giao thức hay DRM trên trang đó.

## Bổ sung sau xác minh khu vực • 1.2.1

Sau bước xác minh đã vào được tập 01. Khung DU và DU #2 báo lỗi kết nối trong môi trường thử. HDX có thẻ video trong iframe, kích thước 1280 × 720, thời lượng 1420 giây. Đường dẫn của currentSrc kết thúc bằng .mp4. Khi thử lưu, khung phát chuyển sang lỗi UserProjectAccountProblem của Google Storage. Không có tệp phim đã xác minh. Không suy ra lỗi tương tự trên máy người dùng hoặc giao thức tải thực tế chỉ từ tên tệp.

Phiên bản này thêm quyền scripting để đọc một lần các thuộc tính của thẻ video khi người dùng bấm Quét lại. Không thay đổi mã trang. Đối chiếu URL mạng với khung, bỏ qua thẻ ẩn khi xếp ưu tiên. Báo cáo chỉ lưu số đếm từ lần quét, không lưu URL do thẻ video trả về trong chẩn đoán.

## 1.3.0
Đã xác nhận đồng hồ tập phim HDX tiến từ 6,9 đến 12,5 giây trong phiên trình duyệt thử nghiệm. Thao tác lưu khi đang phát vẫn dẫn đến lỗi tài khoản lưu trữ. Chưa có căn cứ yêu cầu bấm quảng cáo. Chế độ ba server mới chỉ dùng các nút chọn server hiển thị và cần người dùng kiểm tra thời lượng trước khi tải. Bài thử tự động dùng máy chủ cục bộ và video tự tạo, không xác nhận việc tải phim trên trang thật.
