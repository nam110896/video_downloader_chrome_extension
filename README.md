# Video Stream Downloader

Tiện ích Chrome Manifest V3 có giao diện tiếng Việt, giúp tìm video và phụ đề rời trong tab đang phát mà không cần mở F12. Bạn chọn nguồn và bấm tải. Ứng dụng Windows đi kèm có thể ghép các luồng HLS/DASH được hỗ trợ thành MP4.

## Chọn bản tải

Mở [GitHub Releases](https://github.com/nam110896/video_downloader_chrome_extension/releases) và tìm **Assets** của v1.0. Chỉ cần tải một gói.

| Gói | Khi nào nên dùng |
| --- | --- |
| `VideoStreamDownloader-1.0-Chrome.zip` | Tải video trực tiếp, lưu VTT/SRT, xem chất lượng HLS/DASH trên Chrome. |
| `VideoStreamDownloader-1.0-Full-Win64.zip` | Windows 10/11 x64. Có cả tiện ích và Companion để tải và ghép luồng HLS/DASH thành MP4. |

Các liên kết **Source code** do GitHub tạo chỉ chứa mã nguồn. Nếu clone repo, bạn có thể nạp ngay thư mục `extension`. Phần Windows cần bản Full hoặc tự đóng gói theo hướng dẫn cuối trang.

> Chỉ dùng với nội dung bạn được phép lưu. Phiên bản 1.0 chưa ký số và chưa kiểm thử toàn bộ trên Windows thật. Không hỗ trợ DRM hoặc truyền hình trực tiếp.

## Cài đặt

1. Giải nén toàn bộ ZIP vào một thư mục cố định có quyền ghi. Giữ nguyên cấu trúc. Không chạy từ cửa sổ ZIP.
2. Mở chrome://extensions/ trong Google Chrome và bật Developer mode (Chế độ dành cho nhà phát triển).
3. Bấm Load unpacked (Tải tiện ích đã giải nén). Chọn thư mục **extension** chứa manifest.json. Ghim tiện ích vào thanh công cụ.
4. Mở lại trang có video bạn được phép lưu, tải lại trang, phát phim rồi bật phụ đề. Bấm tiện ích. Nút Quét lại chỉ đọc các nguồn đã ghi nhận từ lúc tiện ích hoạt động. Nếu chưa có nguồn, thử đóng popup, phát thêm vài giây rồi mở lại.
5. Với MP4, MOV, WebM hoặc M4V, bấm Tải và chọn nơi lưu. Chrome tiếp tục tải nếu bạn đóng popup. Xem lịch sử hoặc hủy ở chrome://downloads/. Với VTT, bạn có thể giữ nguyên hoặc chọn Lưu SRT.
6. Để tải HLS/DASH, dùng gói Full. Sao chép ID 32 chữ cái của tiện ích tại chrome://extensions/. Nhấp đúp **Windows/Companion.exe**, dán ID và bấm OK. Không cần cài Python, FFmpeg hay dùng dòng lệnh. Tệp EXE chưa ký số. Nếu Windows chặn, hãy kiểm tra nguồn và chữ ký theo chính sách máy, không tắt bảo vệ.
7. Trong tiện ích, mở Cài đặt → Kiểm tra Companion. Chọn Phân tích trên nguồn HLS/DASH, chọn chất lượng rồi bấm Tải MP4 qua Companion. Chọn tên MP4 mới trong cửa sổ Windows. Giữ Chrome và Companion mở đến khi hoàn tất. Có thể đóng popup. Hãy đóng cửa sổ Companion khi muốn chuyển sang tác vụ khác.
8. Di chuyển thư mục hoặc đổi ID thì đăng ký lại. Để gỡ, mở Companion.exe, nhập REMOVE, gỡ tiện ích trong Chrome rồi xóa thư mục. Đăng ký chỉ dùng tài khoản Windows hiện tại (HKCU Software/Google/Chrome/NativeMessagingHosts/com.vsd.downloader). Lịch sử Companion lưu tối đa 20 tên tệp và kết quả trong HKCU Software/VSD/Downloads.

## Quyền và dữ liệu

- webRequest và quyền HTTP/HTTPS trên mọi trang giúp nhận diện phản hồi ở trang chính, iframe và CDN, kể cả tên tệp thiếu đuôi. Có thể giới hạn quyền theo trang trong Chrome, nhưng CDN và iframe cũng cần quyền. activeTab lấy tiêu đề khi mở popup. downloads lưu tệp trực tiếp. nativeMessaging kết nối ứng dụng đã đăng ký. storage và alarms lưu cấu hình và dọn nguồn tạm.
- Không sửa trang, không cần F12, không ghi cookie hay Authorization. Chỉ tải khi bấm. URL đầy đủ có thể chứa mã tạm, được lưu trong storage.session và có thể vào lịch sử tải mặc định của Chrome. Không chia sẻ URL riêng tư. Tắt tự phát hiện để xóa nguồn. Mặc định tối đa 200 mục/tab, dọn sau 60 phút không có nguồn mới, kiểm tra mỗi 5 phút. Bỏ qua segment đã nhận diện, không lưu nhật ký request riêng.
- Không hỗ trợ giải mã, vượt đăng nhập hay khôi phục token. 401/403 thường cần phát lại hoặc dùng tính năng tải của nhà cung cấp. Không giả mạo thông tin truy cập. Companion chỉ chấp nhận nguồn công khai HTTP/HTTPS cổng chuẩn, ghim IP sau kiểm tra DNS, từ chối chuyển hướng và dùng FFmpeg trên dữ liệu cục bộ. Phần Chrome lọc theo IP phản hồi và dùng trình tải Chrome nên không đảm bảo chặn mọi thay đổi DNS hoặc chuyển hướng sau khi quét. Chỉ sử dụng nguồn đáng tin cậy.

## Giới hạn bản này

- Giao diện tiếng Việt, tự đổi sáng/tối theo hệ thống. Một tác vụ Companion mỗi lần. Tải trực tiếp do Chrome quản lý. Chưa có chọn số luồng đồng thời, đổi ngôn ngữ, tự tiếp tục sau khi tắt ứng dụng hoặc xếp hàng.
- Ưu tiên chọn master HLS để nhận diện âm thanh riêng. HLS hữu hạn TS hoặc fMP4 thông thường, không hỗ trợ live, byte range, discontinuity, key, LL-HLS. DASH tĩnh một Period, SegmentTemplate có initialization và duration hoặc SegmentTimeline hữu hạn, cần ID video phân biệt. Chọn audio mặc định HLS hoặc audio đầu tiên DASH. Không chuyển mã, codec phải phù hợp MP4. Tối đa 4 MiB cho danh sách, 64 MiB mỗi đoạn và khoảng 30.000 đoạn mỗi track. Nên để trống hơn gấp đôi dung lượng dự kiến. Không ghi đè MP4 đã có.
- HLS/DASH hiển thị thông tin track. Chỉ lưu phụ đề rời VTT/SRT được phát hiện thành URL riêng. Không ghép phụ đề phân đoạn, không OCR, không kết luận hard-sub. Nhãn tiếng Việt dựa vào URL hoặc Content-Language. SRT giữ lời và thời gian, bỏ thiết lập vị trí WebVTT.
- DRM được nhận diện theo dấu hiệu trong manifest và phần đầu dữ liệu. Không phải bộ nhận diện DRM toàn diện. Không dùng cho nội dung được bảo vệ. Không bảo đảm phát hiện nguồn blob, bộ nhớ đệm thiếu IP, đoạn MP4 tên bất thường hoặc luồng cần cookie, referrer, URL chuyển hướng hay địa chỉ ký đã hết hạn. Tránh chọn đoạn ngắn hoặc quảng cáo. Không có bảo đảm tương thích website cụ thể.
- Chrome có thể ngắt chuyển đổi VTT nếu đóng popup trước khi hộp lưu hoàn tất. Nút hủy Companion có thể phải chờ yêu cầu mạng đang chạy kết thúc.

## Kiểm thử và mã nguồn

Bản này dùng worker.js cho sự kiện và bộ nhớ phiên, analysis.js cho phân tích, ui.js cho popup. Không cần content script. Phần Python tách giao diện và giao thức trong main.py khỏi xử lý media trong engine.py. Thư mục Windows chứa bản chạy độc lập. Các lệnh dưới đây chỉ dành cho lập trình viên.

- Node 22+ với jsdom và playwright. Chạy node tests/unit.cjs rồi node tests/popup.cjs (đặt biến CHROMIUM trỏ đến trình duyệt). Kiểm tra logic worker giả lập, khởi động lại với cùng bộ nhớ, phân loại, lọc, DRM, phụ đề, giao diện, dữ liệu MP4 qua API Chrome giả lập. tests/browser.cjs là kiểm thử tích hợp với Chromium hỗ trợ extension. Chỉ bản sao kiểm thử cho phép máy chủ cục bộ.
- Python 3.12 với PySide6-Essentials, defusedxml và FFmpeg/FFprobe. Chạy python tests/test_engine.py. Các mẫu hình màu và đường âm thanh im lặng được tạo tại chỗ. Kiểm thử lỗi mạng dùng phản hồi mô phỏng. Các đoạn mẫu đọc từ đĩa thay cho CDN.
- Đã chạy unit.cjs, popup.cjs trên Chromium headless với API mô phỏng và test_engine.py trên Linux với Qt offscreen, FFmpeg và FFprobe thật. Chưa kiểm chứng Load unpacked trong Chrome thật, tải qua Chrome Downloads thật, Native Messaging trên Windows hoặc website mẫu. Môi trường không chạy được Chromium đầy đủ có extension. Đã kiểm tra định dạng Windows x64 GUI của launcher, chưa chạy EXE trên Windows.
- Kiểm thử Windows thủ công theo các bước cài đặt. Kiểm tra tệp mở được, thời lượng, tiếng, hình và đồng bộ ở đầu/giữa/cuối. Thử hủy, thử lại và gỡ đăng ký.

## Đóng gói lại

- Trên Windows x64 trong thư mục companion, dùng Python 3.12, chạy py -3.12 -m pip install -r requirements.txt rồi py -3.12 build.py. Giữ cả thư mục dist/Companion. Đăng ký lại bằng bản EXE mới. Cách PyInstaller này là tùy chọn, chưa chạy trên Windows.
- Bản portable đi kèm dùng launcher.c gọi Py_Main trực tiếp. Từ companion, dùng Zig 0.13 với lệnh zig cc -target x86_64-windows-gnu -municode -Wl,--subsystem,windows -Os -s launcher.c -lshell32 -luser32 -o ../Windows/Companion.exe sau khi tạo thư mục Windows. Chạy python portable.py THU_MUC_GOI với Python embedded 3.12.10 amd64 đổi tên thành python.zip, wheel Windows x64 PySide6 Essentials và shiboken6 6.8.3, defusedxml 0.7.1, imageio-ffmpeg 0.8.2 và gói npm @ffprobe-installer/win32-x64 5.1.0 dạng tgz. Giữ các thông báo giấy phép trong Windows/licenses.

## Cấu trúc dự án

| Đường dẫn | Vai trò |
| --- | --- |
| [extension/manifest.json](extension/manifest.json) | Khai báo quyền Chrome và các thành phần Manifest V3. |
| [extension/worker.js](extension/worker.js) | Theo dõi phản hồi mạng, gộp nguồn theo tab và kết nối Native Messaging. |
| [extension/analysis.js](extension/analysis.js) | Đọc HLS, DASH, kiểm tra dấu hiệu mã hóa và chuyển WebVTT sang SRT. |
| [extension/ui.js](extension/ui.js), [index.html](extension/index.html), [style.css](extension/style.css) | Cửa sổ danh sách nguồn, bộ lọc, cài đặt và tiến trình tải. |
| [companion/main.py](companion/main.py) | Giao diện PySide6, đăng ký ứng dụng với Chrome, tiếp nhận yêu cầu tải. |
| [companion/engine.py](companion/engine.py) | Kiểm tra nguồn, tải từng đoạn, ghép bằng FFmpeg, kiểm tra đầu ra với FFprobe. |
| [companion/](companion/) | Mã launcher và công cụ đóng gói portable hoặc PyInstaller. |
| [tests/](tests/) | Kiểm thử JavaScript, giao diện, giao thức Native Messaging và xử lý media. |
| [Windows/licenses/](Windows/licenses/) | Giấy phép và thông tin các thành phần đi kèm. |
| [scripts/](scripts/), [releases/](releases/) | Kịch bản đóng gói, mã SHA-256 của phụ thuộc và ghi chú phát hành. |

## Xử lý sự cố

| Hiện tượng | Cách kiểm tra |
| --- | --- |
| Danh sách trống | Kiểm tra quyền truy cập trang và CDN, bật tự động phát hiện, tải lại trang rồi phát video. |
| Companion chưa kết nối | Đảm bảo đã giải nén đầy đủ, sao chép đúng ID và đăng ký lại sau khi di chuyển thư mục. |
| Video không có tiếng | Chọn playlist HLS chính nếu nguồn có âm thanh tách riêng. |
| Không có phụ đề rời | Bật phụ đề trong trình phát rồi quét lại. Chữ đã nằm trong hình ảnh sẽ không có tệp riêng. |
| HTTP 401/403 | Phát lại video để làm mới nguồn. Nếu tiếp tục bị từ chối, dùng chức năng tải của nhà cung cấp. |

## Tạo hai gói phát hành

Quy trình [Publish v1.0](.github/workflows/release.yml) chạy kiểm thử, xác minh các gói phụ thuộc theo [runtime.sha256](scripts/runtime.sha256), đóng gói trên Ubuntu và xuất hai tệp ZIP cùng SHA-256. Sau khi phát hành, quy trình tải lại các tệp để đối chiếu. Phiên bản đã phát hành không bị ghi đè tự động.
