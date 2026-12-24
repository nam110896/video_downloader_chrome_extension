# Kế hoạch sửa lỗi tải HLS và ghép tiếng

Cơ sở: `main` tại `c29ae81` (1.6.0), cộng bản 1.7.0 chưa merge. Mọi kết quả dưới đây chạy trên fixture FFmpeg tự tạo, không dùng URL thật.

## Nguyên nhân đã xác minh

| # | Lỗi | Vị trí | Bằng chứng |
| --- | --- | --- | --- |
| 1 | Mọi thất bại của Companion đều hiển thị `ERR_DOWNLOAD_FAILED`. Companion không gửi nguyên nhân, extension gán mã chung. Lỗi này **không** đến từ Chrome Downloads API, dù câu báo lỗi nhắc đến lịch sử Chrome. | `extension/downloads.js` `sendNative()`, `companion/main.py` `Window.finished()` | Đọc mã, test native message |
| 2 | 1.6.0 tìm chuỗi `pssh`, `encv`, `enca` trong 1 MiB đầu của mỗi đoạn, kể cả dữ liệu hình đã nén. Trùng ngẫu nhiên làm dừng tải. | `companion/engine.py` `_save()` tại `c29ae81` | Video 1080p H.264 không mã hóa có chuỗi `encv` trong dữ liệu nén: 1.6.0 dừng ở track video, track audio không sao. 1.7.0 tải và ghép được. |
| 3 | Khi FFmpeg ghép lỗi, chẩn đoán ghi `storage` (đầy ổ đĩa) vì câu báo lỗi có chữ "dung lượng". | `companion/engine.py` `save()` | Chạy playlist chỉ có tiếng: nhận `merge / storage` |
| 4 | Playlist chỉ có tiếng luôn thất bại ở bước ghép vì FFmpeg bị buộc lấy `0:v:0`. | `companion/engine.py` `merge()` | Như trên |
| 5 | URI trong ngoặc kép có dấu phẩy bị cắt, nên playlist con không được gộp vào master. | `extension/analysis.js` `parseMedia()` | `.../expire,ei,ip/a.m3u8` thành `.../expire` |

Lỗi 2 khớp với hiện tượng "audio được, video lỗi". Xác suất trùng ngẫu nhiên tăng theo dung lượng được quét: khoảng 14% với 200 MiB, 31% với 500 MiB. Track audio nhỏ nên hiếm khi trùng.

## Chưa xác minh được

Chưa biết video cụ thể của người dùng dừng vì lỗi 2 hay vì nguyên nhân khác (HTTP 403, chuyển hướng, URL hết hạn, `EXT-X-DISCONTINUITY`). Môi trường này không truy cập được máy chủ đó và 1.6.0 không lưu nguyên nhân. Bằng chứng còn thiếu: báo cáo TXT sau khi thử lại bằng bản mới.

## Thay đổi

1. Lỗi có cấu trúc từ Companion: mã, giai đoạn, track, HTTP, mã thoát FFmpeg, lý do trong danh sách cố định.
2. Ghi 11 giai đoạn cho mỗi tác vụ và đưa vào báo cáo TXT, chỉ gồm trường được cho phép.
3. Dùng FFprobe kiểm tra dữ liệu trước khi ghép và kiểm tra MP4 sau khi ghép.
4. Thêm trạng thái kiểm tra đầu vào, kiểm tra đầu ra và tiến độ riêng từng track.
5. Giữ lý do gián đoạn thật của Chrome Downloads API.
6. Lưu playlist chỉ có tiếng thành M4A. Sửa bộ đọc thuộc tính HLS.

Không thay đổi: từ chối DRM/AES, không gửi cookie hay token, không giả header, không tự theo chuyển hướng, không mã hóa lại.

## Rủi ro hồi quy

- Extension mới với Companion cũ: vẫn chạy, nhưng lỗi chỉ có mã chung. Cần thay cả hai thư mục.
- FFprobe đầu vào thêm một lần đọc ngắn trước khi ghép.
- Trạng thái mới phải được mọi nơi coi là đang chạy (`active()`), nếu không tác vụ có thể bị báo mất kết nối.

## Kiểm thử

16 tình huống trong yêu cầu, nằm ở `tests/test_engine.py`, `tests/unit.cjs`, `tests/popup.cjs`, cùng toàn bộ test cũ.

## Quay lại bản cũ

Đóng Companion, đặt lại hai thư mục `extension` và `Windows` của bản trước rồi tải lại tiện ích. Không có dữ liệu cần chuyển đổi. Trên Git: revert commit sửa lỗi.
