# Kế hoạch: lỗi HTTP 403 khi đọc playlist HLS

Viết trước khi sửa mã, dựa trên nhánh `fix/drive-permission-states` (1.12.1).

## 1. Kiến trúc hiện tại

`worker.js` (`detect`) thấy playlist trong `webRequest` và lưu nguyên địa chỉ. `downloads.js` (`start` → `sendNative`) gửi địa chỉ đó qua Native Messaging. `companion/main.py` (`receive` → `Window` → `Task`) gọi `engine.save`. `engine.hls` đọc playlist, chọn chất lượng, tải đoạn bằng `http.client`. FFmpeg chỉ đọc tệp trong máy, không gửi yêu cầu mạng nào. Popup chỉ tự đọc playlist (`analysis.js`, `readSource`) khi người dùng bấm xem chất lượng.

## 2. Điều đã xác minh

Đường đi của `ERR_ACCESS_DENIED` trong lỗi được báo:

1. `engine.fetch`: `r.status in (401,403)` ném `Refused(DENIED, 'ERR_ACCESS_DENIED')`.
2. `engine.save` → `failure()` thêm `stage='playlist'`.
3. `main.Window.finished` gửi `state: failed, error: {...}`.
4. `downloads.js` `sendNative` → `companionFailure` → `update(job)`.
5. `ui.js` `renderStatus` in thông báo cùng dòng "Giai đoạn: Đọc playlist · HTTP 403".

Dòng giai đoạn đó chỉ có khi `job.failure.stage` là `playlist`, và chỉ Companion gửi giá trị này. Vậy yêu cầu bị từ chối do **Companion (Python `http.client`)** gửi, không phải Chrome hay FFmpeg.

**Nguyên nhân máy chủ trả 403: chưa xác minh được.** Trang thử không truy cập được từ môi trường này, và báo cáo hiện tại thiếu dữ liệu. Còn thiếu: playlist đầu tiên hay playlist con, Content-Type, thời hạn trong địa chỉ, dấu hiệu trang kiểm tra người dùng.

Khác biệt đã biết giữa yêu cầu của Companion và của trình phát: Companion không gửi cookie, Referer, Origin (chủ ý, giữ nguyên) và **không gửi User-Agent nào** (thiếu sót).

## 3. Lỗi lập trình tìm thấy

| Tệp | Lỗi |
|---|---|
| `engine.py` `DENIED`, `shared.js` | Khẳng định "cần phiên truy cập của trang" khi chưa có bằng chứng |
| `engine.py` `fetch` | Không gửi User-Agent |
| `engine.py` `get` | HTTP 429/5xx hết lượt thử bị báo là "mất kết nối", mất mã HTTP |
| `engine.py` `fetch` | `Retry-After` dài hơn 30 giây bị cắt còn 30; dạng ngày bị bỏ qua |
| `engine.py` `hls`, `dash` | Tên đoạn có dấu cách hoặc chữ có dấu bị báo "URL không hợp lệ" |
| `engine.py` `expired` | Bỏ sót hạn dạng `X-Amz-Expires`, `~exp=` và JWT |
| `engine.py` `failure` | Không phân biệt playlist đầu tiên và playlist con |
| `analysis.js` `readSource` | Chuyển hướng bị báo là lỗi mạng; popup không hiện giai đoạn và mã HTTP |
| `shared.js` `problem` | 401, 403, 404, 429, 5xx gộp thành hai mã |

Đã kiểm tra và đúng: giữ nguyên query, địa chỉ tương đối, không gửi lại 401/403, lọc trùng theo địa chỉ đầy đủ, master không bị coi là video, đoạn lẻ không hiện thành video, chọn chất lượng và nhóm tiếng. `EXT-X-BYTERANGE` và `EXT-X-DISCONTINUITY` bị từ chối với lý do rõ ràng; ngoài phạm vi lần này.

## 4. Cách sửa

Sửa từng dòng trong bảng trên. User-Agent là tên thật của phần mềm, không giả trình duyệt.

## 5. Mã lỗi

`ERR_HTTP_401`, `ERR_HTTP_403`, `ERR_HTTP_404`, `ERR_HTTP_429`, `ERR_HTTP_5XX`, `ERR_UNKNOWN_HTTP_FAILURE`, `ERR_MANIFEST_INVALID`, `ERR_MANIFEST_PARSE_FAILED`. `ERR_URL_EXPIRED` chỉ khi địa chỉ ghi hạn đã qua hoặc máy chủ nói hết hạn. `ERR_ACCESS_DENIED` chỉ khi máy chủ xác nhận: 401 kèm `WWW-Authenticate`, hoặc trang kiểm tra người dùng (`cf-mitigated: challenge`).

Thử lại: chỉ lỗi kết nối, 429 và 5xx tạm thời, tối đa 4 lần (5 nếu kết nối cũ đã đóng). Tôn trọng `Retry-After`; quá 60 giây thì dừng và báo thời gian chờ.

## 6. Chẩn đoán

Mỗi tác vụ có: mã tác vụ, giao thức, loại playlist, giai đoạn, HTTP, Content-Type, số lần chuyển hướng, thời gian yêu cầu, nơi tải, nhóm lỗi, có nên thử lại, trạng thái Companion. Mọi trường qua danh sách cho phép; văn bản xuất ra được lọc thêm một lần.

## 7. Rủi ro

Companion cũ vẫn gửi mã cũ: tiện ích đổi sang mã mới theo HTTP. Mã `ERR_VIDEO_DOWNLOAD` không còn dùng khi có mã HTTP cụ thể.

## 8. Kiểm thử

18 nhóm trong yêu cầu, chạy với máy chủ giả lập trong máy và video tự tạo: `tests/test_engine.py`, `tests/http.cjs`, các kiểm thử trình duyệt có sẵn.

## 9. Quay lại

Dùng gói 1.12.1. Không có thay đổi dữ liệu lưu trữ.

## 10. Nghiệm thu

Xác định được giai đoạn lỗi; 403 đúng mã; giao diện không đoán nguyên nhân; kiểm thử đạt; hạn chế của máy chủ được tôn trọng. **Không tuyên bố trang thử tải được.**
