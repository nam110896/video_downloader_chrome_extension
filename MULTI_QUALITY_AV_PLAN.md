# Kế hoạch 1.8.0: nhiều chất lượng, audio dùng chung, phụ đề, ghép cặp có sẵn

Cơ sở: `main` tại `775e19f` (1.7.1, đã gồm 1.6.0 và PR #5). Không còn PR nào đang mở. Repo không có `AGENTS.md`.

## Kiến trúc hiện tại và giới hạn đã xác minh

| Câu hỏi | Hiện trạng ở 1.7.1 | Vị trí |
| --- | --- | --- |
| Phát hiện chất lượng | Đọc `EXT-X-STREAM-INF` và `Representation`, chỉ lấy kích thước và bitrate. Không có FPS, codec, không gộp mục trùng | `analysis.js` `parseMedia()` |
| Chọn bản tải | Tự động (cao nhất) hoặc theo mục người dùng chọn | `engine.py` `hls()`, `dash()` |
| Audio riêng | Theo nhóm `AUDIO` hoặc AdaptationSet. Không chọn được ngôn ngữ | như trên |
| Tải song song | Có, một bộ nhớ đệm và giới hạn chung cho hai track | `engine.py` `transfer()` |
| Ghép và kiểm tra | FFmpeg `-c copy`, FFprobe trước và sau khi ghép | `engine.py` `merge()` |
| Tệp tạm, tải tiếp | Thư mục `.vsd-….part`, khóa tệp, dọn sau 24 giờ | `engine.py` `Part` |
| Lỗi | Mã, giai đoạn, track, HTTP, mã thoát FFmpeg | `engine.py` `failure()`, `tasks.js` |
| Phụ đề | Chỉ tệp `.vtt`, `.srt` thấy trên mạng, và VTT sang SRT | `worker.js` `detect()`, `analysis.js` `toSrt()` |
| Ghép hai tệp có sẵn | Chưa có | |

## Đối chiếu Drive Course Grabber 3.2.0

| ZIP | Repo đích | Quyết định |
| --- | --- | --- |
| `common.js` `describe()`, `groupStatus()`, `isComplete()` | FFprobe trong `inspect()` | Dùng track thật do FFprobe đọc, không dùng bảng itag |
| `common.js` `pickDownloads()` | `bestVariant()`, `rank()` | Đã có theo khai báo của manifest |
| `common.js` `tagFor()`, quy ước `[tên].video1080p.mp4` + `[tên].audio.m4a` | Chưa có | Thêm `pairs()` trong `engine.py` |
| `common.js` `sanitizeName()`, `uniqueName()` | `safe_title()`, `vacant()` | Đã có |
| `common.js` `ffmpegCommand()` (chỉ tạo chuỗi lệnh) | `mux()` | Chạy thật bằng danh sách tham số, không qua shell |
| `store.js` chống ghi đè đồng thời | `serialize()` | Đã có |
| `downloads.js` `finish()`, `onChanged` | `syncDownload()` | Đã có, kèm kiểm tra tệp |
| `interceptor.js`, `page.js` (debugger), `turbo.js`, `cleanUrl()`, `urlsFromPlayback()` | | **Không dùng.** Đây là phần bắt và sửa URL có chữ ký của trình phát, nằm ngoài phạm vi yêu cầu |

`DriveCourseMerger.exe` không có trong tệp đính kèm nhận được. Phần ghép là mã mới, không phụ thuộc EXE đó.

## Mô hình dữ liệu

| Yêu cầu | Trường | Không rõ thì |
| --- | --- | --- |
| qualityId | `id` | |
| streamId, sourceProtocol | mục nguồn chứa phân tích: `id`, `type` | |
| width, height, fps, bitrate | `width`, `height`, `fps`, `bandwidth` | `0` |
| videoCodec | `codec` | `"unknown"` |
| hasAudio, requiresMuxing | `audio`: `separate` (cần ghép), `embedded`, `none` | `"unknown"` |
| container | MP4, hoặc MKV khi người dùng cho phép | |
| downloadCapability | `disabled` | |

## Quy trình

1. **Chất lượng.** Đọc FPS và codec. Gộp mục trùng cùng địa chỉ hoặc cùng khai báo. `id` vẫn là vị trí trong playlist gốc. Chỉ ghi `1080p60` khi manifest khai báo FPS.
2. **Audio.** Track thuộc nhóm `AUDIO` của chính bản hình đã chọn. Nếu người dùng chọn ngôn ngữ, tìm cùng tên và ngôn ngữ trong nhóm đó. Không có thì báo `ERR_AUDIO_INCOMPATIBLE`, không thay bằng track khác.
3. **Ghép.** Giữ nguyên hình. Audio không hợp MP4 được chuyển sang AAC và báo rõ. Hình không hợp MP4 thì lưu MKV nếu người dùng bật, nếu không thì báo lỗi.
4. **Kiểm tra.** Đủ track, codec và kích thước giống đầu vào, có thời lượng. Độ phân giải thật khác khai báo thì cảnh báo.
5. **Ghép cặp có sẵn.** Người dùng tự chọn tệp trong hộp thoại Companion. Hai tệp là một cặp đã xác nhận. Nhiều tệp được ghép theo quy ước tên. Tệp gốc không bị sửa hay xóa.

## Mốc: SUBTITLE & TRANSCRIPT DOWNLOADER

- **Module mới:** `extension/subtitles.js` đọc VTT, SRT, TTML/DFXP thành danh sách cue và xuất SRT, VTT, TXT (3 kiểu), JSON.
- **Nguồn:** `EXT-X-MEDIA:TYPE=SUBTITLES`, AdaptationSet văn bản, thẻ `<track>`, tệp phụ đề thấy trên mạng.
- **Loại track** (thủ công, tự động, bản dịch) chỉ lấy từ nhãn mà nguồn ghi. Không có thì là `UNKNOWN`.
- **Giao diện:** mục PHỤ ĐỀ trong thẻ video, chọn nhiều track, "Bao gồm phụ đề khi tải video" mặc định tắt.
- **Giới hạn:** chưa đọc phụ đề đóng gói trong MP4 (`wvtt`, `stpp`), CEA-608/708, cue do JavaScript của trang tạo. Không có bộ xử lý riêng cho YouTube. Không nhúng phụ đề vào video.

## Bảo mật

- Không thêm quyền Chrome. Không gửi cookie, không giả header, không theo chuyển hướng. Vẫn từ chối DRM/AES.
- Địa chỉ phụ đề từ trang hoặc manifest phải là HTTP(S) và không trỏ tới máy nội bộ. Dữ liệu chỉ được lưu khi đọc được thành phụ đề.
- Đường dẫn tệp có sẵn chỉ đến từ hộp thoại của Windows, không bao giờ từ trang web hay extension.
- Báo cáo chỉ gồm trường trong danh sách cho phép.

## Kiểm thử, rủi ro, quay lại

- 20 tình huống video, 20 tình huống phụ đề và phần ghép cặp nằm trong `tests/`, dùng fixture FFmpeg tự tạo và server cục bộ.
- Rủi ro chính: `id` chất lượng lệch sau khi gộp mục trùng; Companion cũ không hiểu trường mới. Đã có test cho cả hai.
- Quay lại: đặt lại hai thư mục `extension` và `Windows` của 1.7.1, hoặc revert PR. Không có dữ liệu cần chuyển đổi.

## Tiêu chí hoàn thành

Chất lượng khớp khai báo, audio dùng chung đúng nhóm, tệp cuối đủ hình và tiếng theo FFprobe, phụ đề giữ mốc giờ và tiếng Việt, toàn bộ test cũ và mới đạt.
