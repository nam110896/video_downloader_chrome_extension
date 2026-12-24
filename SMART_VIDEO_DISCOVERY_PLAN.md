# Kế hoạch 1.11.0: tự phát hiện video và gợi ý tải

Cơ sở: nhánh 1.10.0 (`8fb4abd`, PR #8), nằm trên `main` `a0c48de`.

## 1. Kiến trúc hiện có và phần dùng lại

| Phần | Hiện trạng ở 1.10.0 | Quyết định |
| --- | --- | --- |
| `worker.js` | `webRequest` nhận phản hồi, lưu nguồn theo tab trong `storage.session`, tối đa 200 | Giữ. Thêm thời điểm thấy gần nhất để ghép nguồn với video |
| `player.js` | Đọc thẻ `<video>` một lần khi mở popup | Giữ cho popup |
| `analysis.js` | Đọc HLS/DASH: chất lượng, FPS, codec, tiếng, phụ đề | Giữ, adapter gọi lại |
| `downloads.js`, `tasks.js` | Tải qua Chrome hoặc Companion, hủy, tạm dừng, mã lỗi | Giữ |
| Companion, FFmpeg, FFprobe | Tải song song, ghép, kiểm tra tệp | Giữ, thêm lựa chọn không ghép tiếng |
| `subtitles.js`, recorder, `live.js` | Hoạt động | Không đổi |
| Thiếu | Không có gì chạy trên trang. Người dùng phải tự mở popup | Phần mới của bản này |

## 2. Ba repo tham khảo

Đã đọc toàn bộ mã nguồn chính của mỗi repo tại commit ghi dưới đây. Không chép mã nguồn.

| | Facebook-Video-Downloader | social-media-video-downloader | Fb_Downloder |
| --- | --- | --- | --- |
| Commit | `55ac1cb` (2023-11-11) | `1fae869` (2025-08-03) | `8ca1e28` (2025-08-04) |
| Tệp chính | `app/main.php`, `asset/app.js` | `main.py` (77 dòng) | `app.py` (103 dòng), `templates/index.html` |
| Tìm video | Tải HTML ở máy chủ, regex `browser_native_sd_url`, `browser_native_hd_url` | Giao hết cho `yt-dlp` | Tải HTML, regex `d_url` |
| Metadata | Thẻ `<title>`, ID từ URL | `extract_info` của yt-dlp | Không |
| Giao thức | MP4 có sẵn | Theo yt-dlp | MP4 có sẵn |
| Chất lượng | Hai mức SD/HD cố định | Chuỗi `format` | Lấy kết quả cuối |
| Hình và tiếng | Không ghép | yt-dlp ghép MP4 | Không ghép |
| Tải | Trả liên kết cho trình duyệt | Lưu `/tmp` rồi stream lại | Lưu một tên tệp cố định trên máy chủ |
| Lỗi | Một thông báo chung | HTTP 500 kèm nội dung lỗi gốc | `print`, trả `None` |
| Bảo mật | Tắt kiểm tra TLS, nhận URL bất kỳ (SSRF), giả header trình duyệt | Nhận URL bất kỳ (SSRF), không giới hạn dung lượng | Cookie giả, khóa bí mật trong mã, kiểm tra tên miền bằng chuỗi con, hai người dùng ghi đè nhau |
| Rủi ro bảo trì | Regex hỏng khi Facebook đổi trang | Cần cập nhật yt-dlp liên tục | Như cột đầu |
| Giấy phép | MIT | Không có tệp giấy phép | GPL-3.0 |
| Tương thích | Cần máy chủ PHP | Cần máy chủ Python | Cần máy chủ Flask, GPL không hợp để chép vào |

Ý tưởng dùng lại: tên tệp theo tiêu đề bài, ghi rõ chất lượng, ghép hình và tiếng tự động. Hai ý sau đã có.
Không dùng: giả header và cookie, tải lại trang từ máy chủ, đọc JSON nội bộ của Facebook, thêm backend hoặc yt-dlp.

Cốc Cốc chỉ được tham khảo về ý tưởng nút tải nổi trên video. Trang sản phẩm không mở được từ môi trường này nên không có nhận xét nào dựa trên đó.

## 3. Kiến trúc đề xuất

```
trang web                         worker                         popup
discover.js ── video đang xem ──▶ suggest.js ── ghép với nguồn
   nút nổi  ◀── trạng thái ─────  (nguồn từ webRequest)
   bấm nút  ──────────────────▶  mở popup ở đúng video ──────▶ chất lượng, tiếng, phụ đề, Tải
```

- Bảng chọn chất lượng là popup sẵn có. Trang web không thể giả cú bấm tải, và không phải viết giao diện thứ hai.
- Nút nổi chỉ mở bảng chọn, không bao giờ tự tải.
- Playlist chỉ được đọc sau khi người dùng bấm, vì liên kết có thể chỉ dùng một lần (quy tắc từ 1.9.0).

## 4. Giao diện module

`adapters.js`, dùng chung cho trang, worker và popup. Mỗi nền tảng chỉ khai báo phần khác bản chung:
`detect(host)`, `getMetadata(video)`, `getAvailableFormats(item)`, `getAudioTracks(item)`, `getSubtitleTracks(item)`, `getDownloadCapability(item, video, job)`.

Ghép video với nguồn, theo thứ tự: cùng địa chỉ; cùng mã video trong bài và trong đường dẫn nguồn (duy nhất); trang chỉ có một video. Không chắc thì không gợi ý.

Trạng thái: `AVAILABLE`, `REQUIRES_MUXING`, `UNSUPPORTED`, `DRM_PROTECTED`, `ACCESS_DENIED`, `UNKNOWN`. Nguồn HLS/DASH chưa đọc là `UNKNOWN` nhưng vẫn được gợi ý, popup kiểm tra sau khi bấm.

## 5. và 6. Tệp

- Mới: `extension/adapters.js`, `discover.js`, `suggest.js`, `icon.png`, `tests/discover.cjs`, `tests/discover-browser.cjs`, `tests/discover-bench.cjs`.
- Sửa: `worker.js`, `downloads.js`, `diagnostics.js`, `panel.js`, `ui.js`, `index.html`, `style.css`, `shared.js`, `manifest.json`, `companion/engine.py`, `companion/main.py`, tài liệu, CI.

## 7. Thư viện

Không thêm. Quyền `notifications` là tùy chọn, chỉ xin khi bật thông báo.

## 8. Bảo mật và riêng tư

- Không gửi dữ liệu ra ngoài, không lưu lịch sử trang. Trạng thái video chỉ nằm trong bộ nhớ phiên.
- Không đọc cookie, không đọc JSON nội bộ của trang, không giả header, không sửa URL.
- Trang chỉ nhận mã nguồn (ID ngẫu nhiên) và trạng thái, không nhận địa chỉ media.
- Nút nằm trong Shadow DOM đóng, chỉ nhận cú bấm thật (`isTrusted`).
- Không chèn vào Netflix. YouTube: không gợi ý, vì nền tảng có nút tải riêng.
- Video trong bài riêng tư: tiện ích không vượt quyền xem, nhưng không tự biết bài nào riêng tư. Popup nhắc chỉ tải nội dung được phép.

## 9. Giao diện

Nút "Tải video" ở góc trên của video, tránh nút có sẵn của trang, ẩn khi toàn màn hình, PiP hoặc đang ghi hình, có dấu × để ẩn. Cài đặt nằm trong một mục thu gọn "Gợi ý tải".

## 10. Hiệu năng

Một MutationObserver chỉ xem nút được thêm hoặc bớt, một IntersectionObserver, một ResizeObserver cho video đang có nút. Gom sự kiện 250 ms. Tối đa 6 video mỗi lần báo, 4 nút mỗi khung. Đo CPU và bộ nhớ trước và sau với cùng một feed 1.000 bài.

Kết quả đo ngày 2026-12-24 (Chromium 159 trên Linux, 1.000 bài trong 12,8 giây, trung bình hai lượt, `node tests/discover-bench.cjs`):

| | Không tiện ích | 1.10.0 | 1.11.0 |
| --- | --- | --- | --- |
| Thời gian luồng chính | 4.442 ms | 4.776 ms | 5.112 ms |
| Trong đó JavaScript | 627 ms | 638 ms | 714 ms |
| Bộ nhớ JS sau khi dọn | 0,67 MB | 0,67 MB | 1,16 MB |

Thêm khoảng 0,34 ms cho mỗi bài. Số trình nghe sự kiện không tăng theo số bài (13).

## 11. Kiểm thử

22 tình huống trong yêu cầu, bằng trang mẫu và video tự tạo trong Chromium thật. Feed Facebook giả lập có tên máy chủ `www.facebook.com` trỏ về máy kiểm thử. Không dùng mạng xã hội thật.

## 12. Rủi ro hồi quy

| Rủi ro | Cách giảm |
| --- | --- |
| Làm chậm trang | Đo với `discover-bench.cjs`, tắt được hoàn toàn |
| Che nút của trang | Dò điểm trước khi đặt, không có chỗ thì không hiện |
| Ghép nhầm video trong feed | Chỉ ghép khi có bằng chứng, không chắc thì bỏ |
| Popup đổi hành vi | Test cũ giữ nguyên |

## 13. Quay lại

Tắt "Tự gợi ý khi lướt web" là tiện ích hoạt động như 1.10.0. Hoặc revert PR, chép lại gói 1.10.0. ID và cài đặt không đổi.

## 14. Nghiệm thu

Mười ba tiêu chí trong yêu cầu, mỗi tiêu chí có kiểm thử hoặc được ghi rõ là chưa chạy.

## Các mốc

1. Phát hiện HTML5. 2. Video đang thấy. 3. Nút nổi. 4. Facebook. 5. Nền tảng khác. 6. Chất lượng, tiếng, phụ đề. 7. Hiệu năng. 8. Hồi quy và phát hành.
