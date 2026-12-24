# Danh sách chức năng, bản 1.15.3

Đối chiếu với bản 1.9.0 (commit `a0c48de`). Mọi chức năng cũ được giữ. "Hoạt động" nghĩa là kiểm thử ghi ở cột cuối đã chạy đạt với mẫu tự tạo trên Linux. Mục có "(CI)" chạy trên GitHub Actions. Không có dòng nào là cam kết tương thích với một trang web cụ thể.

| Chức năng | Mã nguồn | Trạng thái | Kiểm thử |
| --- | --- | --- | --- |
| Nhận diện HLS, DASH, MP4, WebM, phụ đề theo tab, iframe | extension/worker.js, player.js | Hoạt động | unit, browser |
| Gộp nguồn, ẩn quảng cáo, giới hạn 200 nguồn, dọn sau 60 phút | extension/worker.js, analysis.js | Hoạt động | unit, popup |
| Một nút Tải MP4, tự chọn chất lượng cao nhất | extension/ui.js, companion/engine.py | Hoạt động | test_one_click, browser |
| Danh sách chất lượng, FPS, codec, bitrate | extension/analysis.js, companion/engine.py | Hoạt động | quality, test_qualities_and_languages |
| Chọn track tiếng, tự ghép hình và tiếng | companion/engine.py | Hoạt động | test_separate_audio, test_dash_quality |
| Chuyển tiếng sang AAC, tùy chọn MKV | companion/engine.py | Hoạt động | test_containers |
| Phụ đề SRT, VTT, TXT, JSON | extension/subtitles.js | Hoạt động | quality, subtitle-browser |
| Ghép tệp có sẵn theo cặp, có xác nhận | companion/main.py, engine.py | Hoạt động | test_pairs, test_pair_details |
| Turbo 4/8/16, tự giảm khi máy chủ báo quá tải | companion/engine.py | Hoạt động | test_parallel, test_slow_down |
| Thử lại có giãn cách, tải tiếp, kiểm tra đúng nguồn | companion/engine.py | Hoạt động | test_resume, test_reuse |
| Tạm dừng, tiếp tục, hủy HLS/DASH | companion/main.py, extension/downloads.js | Hoạt động | test_cancel_and_pause, test_popup_controls |
| Mã lỗi theo giai đoạn, 401/403/404/429/5xx, đầy đĩa, FFmpeg lỗi | companion/engine.py, extension/tasks.js | Hoạt động | test_failures, test_denied, test_failure_message |
| FFprobe kiểm tra tệp trước khi báo xong | companion/engine.py | Hoạt động | test_output_checks, test_pipeline |
| Dừng khi có dấu hiệu mã hóa | companion/engine.py, extension/analysis.js | Hoạt động | test_protection, test_real_encryption, unit |
| Báo cáo TXT không chứa URL, token | extension/panel.js, diagnostics.js, tasks.js | Hoạt động | unit, live, provider-browser |
| Live Stream Diagnostics | extension/live.js | Hoạt động | live, live-browser |
| VIDEO RECORDER | extension/recorder.js, capture-worker.js, offscreen.js | Hoạt động | record-errors, record (CI) |
| Tải từ nhiều tab, kiểm tra 3 máy chủ | extension/servers.html, downloads.js | Hoạt động | browser |
| Cài đặt một nút, trang hướng dẫn, ID cố định | companion/main.py, extension/setup.html | Hoạt động | test_setup, provider, windows_ping (CI) |
| Popup gọn, sáng/tối, 380 đến 440 px | extension/index.html, style.css | Hoạt động | popup |
| Chỉ kết nối địa chỉ công khai, ghim IP | companion/engine.py | Hoạt động | test_addresses |
| hướng dẫn chính thức cho Netflix, không tải, không ghi | extension/provider.js | Hoạt động | provider, provider-browser |
| mã "chưa xác nhận DRM" khi tệp có dấu hiệu lạ | companion/engine.py | Hoạt động | test_unconfirmed_protection |
| recorder kiểm tra khóa trong khung con | extension/capture-worker.js | Hoạt động | provider-browser, record (CI) |
| tạm dừng và nối tiếp MP4 trực tiếp | extension/downloads.js, ui.js | Hoạt động | provider-browser |
| báo lệch phiên bản Companion | extension/ui.js, companion/main.py | Hoạt động | popup, test_versions |
| **Mới 1.11.0:** tìm video HTML5, iframe, video thêm sau, video bị gỡ | extension/discover.js | Hoạt động | discover-browser |
| **Mới 1.11.0:** nút Tải video, tránh nút của trang, toàn màn hình, ghi hình | extension/discover.js | Hoạt động | discover-browser (PiP chưa có kiểm thử riêng) |
| **Mới 1.11.0:** bảng tin cuộn vô hạn kiểu Facebook | extension/adapters.js, discover.js | Hoạt động | discover-browser (trang giả lập) |
| **Mới 1.11.0:** adapter tám nền tảng, ghép video với nguồn, sáu trạng thái | extension/adapters.js, suggest.js | Hoạt động | discover, discover-browser (X, YouTube) |
| **Mới 1.11.0:** số trên biểu tượng, thông báo tùy chọn không lặp | extension/suggest.js | Hoạt động | discover, discover-browser |
| **Mới 1.11.0:** cài đặt gợi ý, danh sách trang, lựa chọn ưu tiên | extension/ui.js, suggest.js | Hoạt động | discover, discover-browser |
| **Mới 1.11.0:** số liệu phát hiện trong bảng chẩn đoán và TXT | extension/panel.js, diagnostics.js | Hoạt động | discover-browser |
| **Mới 1.11.0:** tắt tự ghép tiếng | companion/engine.py | Hoạt động | test_separate_audio, test_dash_quality |
| **Mới 1.11.0:** Companion tự kết nối khi mở | companion/main.py | Hoạt động | test_setup |

Tên `test_*` nằm trong `tests/test_engine.py`. Tên còn lại là tệp trong `tests/`.

## Chưa xác minh

- Máy Windows thật của người dùng. CI Windows chỉ kiểm tra đăng ký, ping và một tác vụ lỗi.
- Facebook, Instagram, TikTok, X, Reddit, Vimeo, Dailymotion thật.
- Trang Netflix thật. Kiểm thử dùng trang giả lập có cùng tên máy chủ trong trình duyệt riêng, không kết nối ra ngoài.
- Trình phát có khóa đặt trong Shadow DOM hoặc trang chặn quyền chèn mã.
| **1.15.3:** Google Drive: phát hiện video và mở tải tệp gốc chính thức | extension/drive*.js | Kiểm thử đơn vị đạt | drive, drive-auto |
| **Mới 1.14.0:** icon góc phải có tên và tiến trình, tải trọn tệp Facebook rồi ghép tiếng | extension/discover.js, suggest.js, adapters.js, drive.js | Hoạt động | discover-browser, drive-browser (trang giả lập) |
| **Mới 1.14.1:** icon trên YouTube, thông báo khi trang chỉ phát định dạng riêng | extension/adapters.js, worker.js, ui.js | Hoạt động | unit, discover, discover-browser |
| **Mới 1.13.0:** mã lỗi HTTP theo bằng chứng, thử lại có giới hạn, báo cáo chẩn đoán an toàn | companion/engine.py, extension/shared.js, analysis.js, tasks.js, panel.js | Hoạt động | http, popup, test_engine (máy chủ giả lập) |
| **Mới 1.12.0:** tải theo đoạn và ghép tự động | extension/pieces.js, drive.js, companion/main.py | Hoạt động | drive-browser, test_join |
| **Mới 1.12.0:** tệp TXT danh sách link, Copy link | extension/links.js, ui.js, setup.js | Hoạt động | drive, drive-browser |
| **Mới 1.12.0:** tên bài Facebook, xem thử trong popup | extension/adapters.js, suggest.js, ui.js | Hoạt động | drive, drive-browser (trang giả lập) |

### Bổ sung 1.15.3

- Phát hiện file video Drive đang mở, gộp metadata theo cùng file/tài khoản và định dạng, fallback tiêu đề/thời lượng.
- Mở tải tệp gốc trong Chrome; trạng thái của tiện ích chỉ báo đã mở tải, không khẳng định đã lưu xong. Copy link và danh sách TXT giữ tài khoản hiện tại.
- YouTube: nút mở Studio và tài liệu hướng dẫn trong trường hợp không có nguồn tương thích.
- Giữ các chức năng tải nguồn tương thích, ghép tệp cục bộ, kiểm tra định dạng, chẩn đoán HTTP và bảo vệ nội dung.
- Kiểm thử đơn vị đạt; chưa kiểm thử trực tiếp Windows hoặc browser E2E bản này.
