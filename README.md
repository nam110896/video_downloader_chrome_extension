# Video Stream Downloader 1.15.0

Tiện ích Chrome Manifest V3 có giao diện tiếng Việt, giúp tìm video và phụ đề rời trong tab đang phát mà không cần mở F12. Bạn chọn nguồn và bấm tải. Ứng dụng Windows đi kèm có thể ghép các luồng HLS/DASH được hỗ trợ thành MP4.

## Cài đặt nhanh

1. Tải `VideoStreamDownloader-1.15.0-Full-Win64.zip`, giải nén toàn bộ vào một thư mục cố định.
2. Nhấp đúp `Windows/Companion.exe`, bấm **Kết nối với Chrome**. Không cần chép ID hay cài thêm gì.
3. Mở `chrome://extensions/`, bật **Chế độ dành cho nhà phát triển**, bấm **Tải tiện ích đã giải nén** và chọn thư mục `extension`. Trang hướng dẫn tự mở và kiểm tra kết nối.

**Dùng:** mở trang có video, bấm phát, bấm biểu tượng tiện ích, bấm **Tải MP4**. Tệp nằm trong Downloads.

**Nâng cấp từ 1.8.0 trở về trước:** gỡ tiện ích cũ trong Chrome rồi làm lại ba bước trên một lần, vì ID tiện ích đã được cố định. Các lựa chọn trong Cài đặt trở về mặc định.

## Sửa trong 1.15.0

- Google Drive: phân biệt xác nhận máy chủ từ chối với phản hồi nhắc tới chủ sở hữu/quyền truy cập nhưng chưa đủ bằng chứng. Phản hồi chưa rõ không đồng nghĩa được phép tải; chỉ tải khi Google xác nhận cho phép.
- Tệp gốc Drive: nhận đúng tên tệp từ Content-Disposition và phần mở rộng từ tên/MIME đã nhận diện. Không tự đổi WebM/MOV hoặc tệp chưa rõ định dạng thành MP4.
- YouTube: nếu trang không cung cấp nguồn tải tương thích, popup có nút YouTube Studio và hướng dẫn tải video của mình theo https://support.google.com/youtube/answer/56100/. Icon và khả năng nhận diện nguồn hợp lệ hiện có được giữ nguyên.
- Kiểm tra video trực tiếp: dấu hiệu byte đáng ngờ được báo là chưa xác nhận DRM, vẫn dừng an toàn. Không bỏ điều kiện quyền truy cập, bảo vệ hoặc định dạng không hỗ trợ.

## Sửa trong 1.14.1

- **Icon trên YouTube:** bản 1.11.0 đến 1.14.0 cố ý không hiện icon trên YouTube. Giới hạn đó đã được gỡ, icon hiện như trên trang khác khi có nguồn tải được.
- **Khi YouTube không đưa ra link:** nếu video phát bằng định dạng riêng của YouTube, popup nói rõ lý do thay vì chỉ ghi "Chưa thấy video".

## Có gì mới trong 1.14.0

- **Icon ở góc phải trên của video:** rê chuột để xem tên video, bấm để chọn cách tải. Trong lúc tải, icon hiện tiến trình.
- **Sửa tệp Facebook không mở được:** ứng dụng tải cả tệp thay cho một đoạn, rồi tự ghép hình với tiếng khi có Companion.

## Có gì mới trong 1.13.0

- **Lỗi HTTP nói đúng điều máy chủ trả lời:** 401, 403, 404, 429 và 5xx có mã riêng. Ứng dụng chỉ nêu nguyên nhân khi máy chủ hoặc địa chỉ xác nhận.
- **Biết lỗi ở đâu:** playlist đầu tiên, playlist con hay đoạn nào, do tiện ích hay Companion đọc, kèm mã chẩn đoán.
- **Báo cáo an toàn** trong Trợ giúp có thêm các thông tin trên, không chứa địa chỉ, token hay cookie.

## Sửa trong 1.12.1

- **Quyền tải Google Drive** có bốn trạng thái: được tải, bị chủ tệp chặn, cần quyền truy cập, chưa rõ. Lỗi mạng hoặc câu trả lời lạ của Google không còn bị ghi nhầm là "chủ tệp đã tắt quyền tải".

## Có gì mới trong 1.12.0

- **Google Drive:** mở video trên Drive rồi mở popup để chọn **Tệp gốc**, từng chất lượng hoặc **Chỉ tiếng**. Các chất lượng được tải theo đoạn với 6 kết nối. Khi hình và tiếng nằm riêng, Companion 1.12.0 tự ghép. Không có Companion thì hai tệp được giữ lại để bấm **Ghép tệp**.
- Chỉ tải được khi Google cho tài khoản đang đăng nhập tải tệp. Nếu chủ tệp đã tắt quyền tải xuống, popup ghi rõ và không tải. Tải theo đoạn cần chỗ trống khoảng gấp đôi dung lượng tệp trong lúc tải.
- **Lưu danh sách link (TXT):** nút nằm đầu Cài đặt và trong trang Hướng dẫn cài đặt. Tệp có tên, chất lượng, dung lượng, giờ hết hạn, cách tải và địa chỉ của mọi nguồn trong các tab đang mở. Link có thể kèm chữ ký truy cập, đừng chia sẻ. Báo cáo lỗi TXT vẫn không chứa địa chỉ.
- **Copy link** nằm ngay trên mỗi video.
- **Facebook:** popup và tên tệp dùng người đăng và nội dung bài, kèm thời lượng, chất lượng, và ghi rõ nguồn chỉ có hình, chỉ có tiếng hoặc chỉ là một phần.
- **Xem thử** video ngay trong popup trước khi tải.

Sau khi cập nhật, tải lại các tab Drive và Facebook đang mở. Google Drive và Facebook được kiểm thử bằng trang giả lập, không phải trang thật.

## Có gì mới trong 1.11.1

- Gỡ các chặn trong popup được thêm ở 1.10.0 và 1.11.0: YouTube, video gửi theo từng mảnh, và trang có trình phát dùng khóa. Nút tải hiện lại như 1.9.0.
- Nội dung thật sự được mã hóa vẫn dừng như trước. Netflix vẫn chỉ có hướng dẫn chính thức.

## Có gì mới trong 1.11.0

**Tự phát hiện video khi lướt web**

- Khi video bạn đang xem có nguồn tải được, một icon nhỏ hiện ở góc phải trên của video. Rê chuột để xem tên video. Bấm nút để mở bảng chọn của đúng video đó: chất lượng, tiếng, phụ đề, trạng thái tải. Không có gì tự tải.
- Nút tránh các nút có sẵn của trang, tự ẩn khi toàn màn hình, hình trong hình (PiP) hoặc khi đang ghi hình. Bấm **×** để ẩn cho video đó.
- Bảng tin cuộn vô hạn: chỉ xét video đang thấy, tối đa bốn nút cùng lúc. Nếu không chắc nguồn nào thuộc video nào thì không gợi ý. Popup vẫn liệt kê mọi nguồn như trước.
- Playlist HLS/DASH chỉ được đọc sau khi bạn bấm nút.

**Trên từng nền tảng**

| Trang | Hoạt động |
| --- | --- |
| Trang HTML5, HLS, DASH thông thường | Gợi ý khi thấy nguồn đầy đủ |
| Facebook, Instagram | Chỉ gợi ý khi trang dùng tệp video đầy đủ. Nhiều video được gửi theo từng mảnh, khi đó không có nút trên trang, popup vẫn liệt kê |
| X, Reddit, Vimeo, Dailymotion, TikTok | Gợi ý khi trang dùng tệp hoặc playlist đọc được. Máy chủ vẫn có thể từ chối |
| YouTube | Có icon và nút tải khi YouTube đưa ra playlist hoặc tệp. Nhiều video được phát bằng định dạng riêng, không có link nào để tải, và popup ghi rõ điều đó. Máy chủ cũng có thể chuyển hướng, khi đó lỗi là `ERR_REDIRECT_BLOCKED` |
| Netflix | Chỉ có hướng dẫn xem offline chính thức |

Các nền tảng trên được kiểm thử bằng trang giả lập, không phải trang thật. Chỉ tải nội dung của bạn hoặc được phép lưu.

**Cài đặt mới**

- **Gợi ý tải khi lướt web:** bật/tắt toàn bộ, nút nổi, số trên biểu tượng, thông báo trình duyệt (mặc định tắt, Chrome sẽ hỏi quyền), chỉ video đang thấy, thời lượng tối thiểu, danh sách trang cho phép và chặn.
- **Lựa chọn ưu tiên:** chất lượng tối đa, ngôn ngữ tiếng, ngôn ngữ phụ đề.
- **Tự ghép hình và tiếng:** tắt nếu chỉ muốn lưu phần hình. Cần Companion 1.11.0.

**Companion tự kết nối:** chỉ cần mở `Companion.exe` một lần. Nếu di chuyển thư mục, mở lại một lần nữa.

Sau khi cập nhật, tải lại các tab đang mở để nút xuất hiện.

## Có gì mới trong 1.10.0

- **Trang Netflix:** popup ghi rõ nội dung chỉ xem offline được trong ứng dụng chính thức và có nút **Cách xem offline** mở trang trợ giúp của Netflix. Tiện ích không liệt kê nguồn, không tải, không ghi hình và không gửi yêu cầu nào tới dịch vụ này. Tab khác vẫn dùng như bình thường. Thiết bị, phim và gói được hỗ trợ do Netflix quyết định và có thể thay đổi.
- **Dấu hiệu bảo vệ:** nếu tệp không nhận diện được có chuỗi byte đáng ngờ, Companion dừng và ghi rõ **chưa xác nhận DRM** (`ERR_PROTECTION_UNCONFIRMED`). Dấu hiệu nằm trong manifest hoặc cấu trúc MP4 vẫn là `ERR_DRM_PROTECTED`. VIDEO RECORDER kiểm tra cả các khung con của trang.
- **MP4 trực tiếp:** có **Tạm dừng** và **Tiếp tục**. Khi mất mạng giữa chừng, **Thử lại** nối tiếp phần đã tải nếu máy chủ hỗ trợ Range chuẩn. Chrome tự đối chiếu ETag hoặc Last-Modified, tệp đã đổi thì tải lại từ đầu. Địa chỉ không bị sửa. Lỗi 401/403 không được nối tiếp.
- **Ghép tệp có sẵn:** hộp xác nhận ghi độ phân giải, FPS, codec, thời lượng và ngôn ngữ của từng tệp. Nếu hai tệp lệch thời lượng hoặc khác ngôn ngữ, nút mặc định là **Không**.
- **Phiên bản:** nếu tiện ích và Companion khác phiên bản, popup nhắc thay cả hai. Companion 1.9.0 vẫn tải được với tiện ích 1.10.0.

Danh sách chức năng và cách từng chức năng được kiểm tra: [FEATURE_INVENTORY.md](https://github.com/nam110896/video_downloader_chrome_extension/blob/main/FEATURE_INVENTORY.md).

## Có gì thay đổi trong giao diện (1.9.0)

- Popup chỉ hiện video đang phát với một nút tải lớn. Quảng cáo và tệp khác nằm trong **Nguồn khác**.
- **Chọn chất lượng** thay cho Phân tích. **Phụ đề** và **Chi tiết** là mục thu gọn. Sao chép URL và Đọc lại nằm trong Chi tiết.
- Khi đang tải, có **Tạm dừng**, **Tiếp tục** và **Hủy tải** ngay trong popup. Tải xong có **Mở thư mục** (mở thư mục tải của Chrome).
- Nếu nguồn cần Companion mà chưa kết nối, popup báo trước khi bạn bấm tải.
- **Trợ giúp** thay cho Chẩn đoán. **Lưu báo cáo lỗi** thay cho Xuất TXT. Phần đo chi tiết nằm trong **Thông số kỹ thuật**.
- Xóa danh sách nguồn nằm trong **Cài đặt → Nâng cao**.

## Live Stream Diagnostics

- Mở tab video bạn có quyền xem và lưu, bấm Play. Tiện ích tự ghi nhận phản hồi playlist và dấu hiệu segment từ lúc được bật, kể cả khi đóng popup.
- Mở Video Stream Downloader → **Trợ giúp → Thông số kỹ thuật**. Dashboard tự cập nhật mỗi 2 giây khi mở. Nếu muốn kiểm tra mạng tổng quát, chọn **Đo chi tiết và tải lại**.
- Nếu chức năng tải lỗi, để nguyên tab và bấm **Lưu báo cáo lỗi** trong Trợ giúp hoặc ngay trên thẻ video bị lỗi. File TXT tải xuống qua Chrome, có hướng dẫn cho AI phân biệt lỗi mạng, xác thực, định dạng và ghép.
- File chứa mã playlist P1/P2, lần xuất hiện, thời gian UTC, exp JWT nếu đọc được, lượt chuyển trang, thay đổi URL, mã HTTP và giai đoạn ứng dụng. Không ghi URL, hostname, cookie, JWT đầy đủ, Referer, tiêu đề trang hay nội dung phản hồi. Giá trị exp chỉ được giải mã từ claim, chưa xác thực chữ ký. URL thay đổi không chứng minh token thay đổi hoặc chỉ dùng một lần.
- Thống kê là số sự kiện quan sát được (có thể gồm request lặp, audio hoặc quảng cáo). Không quan sát được mọi request cache/DRM/segment không nhận diện được. Không tạo request bổ sung để chẩn đoán. Bản Companion cũ không gửi mã HTTP chi tiết; hãy cập nhật Companion từ bản Full 1.11.1.
- Dữ liệu phiên giữ tối đa 12 tab, 80 playlist và 120 sự kiện gần nhất mỗi tab, hết hạn sau 60 phút không hoạt động; đóng tab, bấm Dừng và xóa báo cáo hoặc đóng trình duyệt sẽ xóa dữ liệu. Tự theo dõi tiếp khi có sự kiện media mới. Có thể mất vài sự kiện gần nhất nếu worker bị ngắt trước khi ghi. Không xuất hash hoặc salt dùng nội bộ để đối chiếu URL.
- Không thay đổi cơ chế xác thực, không lấy token từ API, không tự gửi lại URL và không giải mã nội dung được bảo vệ.

Nếu Companion dừng vì cấu trúc MP4 của segment có dấu hiệu bảo vệ, hoặc vì chuỗi byte đáng ngờ trong định dạng không nhận diện được, báo cáo TXT có sự kiện `protection_marker_unverified`, chỉ số phần đang xử lý, tổng số phần và dấu hiệu thuộc danh sách cố định. Đây là tín hiệu bảo thủ, không phải bằng chứng xác nhận DRM. Ứng dụng tiếp tục dừng an toàn như trước, không xuất dữ liệu media từ segment và không ghi URL, token hay cookie vào báo cáo.

## Tải MP4 một lần bấm

- Mở nội dung có quyền tải, bấm **Tải MP4** ngay khi nguồn HLS/DASH xuất hiện. Companion tự chọn chất lượng cao nhất trong playlist hiện tại, ưu tiên chiều cao khung hình rồi bitrate. Không bắt buộc bấm Chọn chất lượng trước. Bấm Chọn chất lượng nếu muốn xem các lựa chọn và chọn 720p/1080p thủ công.
- Bản Full tự lưu MP4 vào thư mục Downloads của Windows (kể cả khi thư mục đã được chuyển vị trí), dùng tiêu đề tab phim và tập làm tên tệp, giữ Unicode tiếng Việt. Ký tự không hợp lệ được thay thế, tên quá dài được rút gọn và tệp trùng tên có hậu tố (1), (2)... Không ghi đè.
- Nếu master HLS khai báo audio riêng bằng nhóm AUDIO, hoặc DASH có Representation âm thanh riêng được hỗ trợ, Companion chọn đúng track và ghép hình + tiếng thành một MP4. FFprobe xác nhận track trước khi báo đã ghép. Nếu chỉ có playlist video đơn lẻ không có quan hệ audio, không ghép ngẫu nhiên với URL khác; báo rõ nếu tệp chỉ có hình.
- Chất lượng hiển thị từ khai báo playlist và kích thước thật sau FFprobe. Playlist một chất lượng có thể không công bố độ phân giải, khi đó hiển thị chưa rõ đến khi xác minh tệp. Tiện ích không nâng độ phân giải. Không tự hạ chất lượng nếu nguồn cao nhất bị máy chủ từ chối.
- Cửa sổ Companion thu nhỏ khi tải, tự đóng sau khi hoàn tất hoặc thất bại; tạm dừng và hủy ngay trong popup hoặc trong cửa sổ Companion. Chỉ một tác vụ Companion cùng lúc. Cập nhật cả extension và Companion từ bản Full.
- Với video MP4 trực tiếp, Chrome lưu vào thư mục tải mặc định. Tắt “Hỏi vị trí lưu từng tệp trước khi tải xuống” trong Chrome Settings → Downloads nếu trình duyệt vẫn hỏi. Không thay đổi quyền hoặc cơ chế xác thực nguồn.

## Chất lượng, track tiếng, phụ đề và ghép tệp có sẵn (1.8.0)

**Chất lượng và track tiếng**

- Bấm **Chọn chất lượng** để xem mọi chất lượng mà playlist HLS/DASH thật sự khai báo, kèm FPS, codec và bitrate. `1080p60` chỉ hiện khi nguồn ghi FPS từ 50 trở lên. Thiếu thông tin thì để trống, không đoán. Dòng trùng nhau được gộp.
- Nếu nguồn có từ hai track tiếng, chọn trong danh sách **Tiếng**. Để Tự động thì dùng track mặc định của nguồn. Hình và tiếng riêng được tải song song rồi ghép thành một tệp.
- Nếu tiếng không lưu được trong MP4 (ví dụ Vorbis), tiếng được chuyển sang AAC và popup ghi rõ. Hình luôn giữ nguyên. Bật **Cài đặt → Lưu MKV khi hình không hợp MP4** cho VP8 và các codec tương tự.
- Nếu playlist ghi 1080p nhưng tệp thật là 720p, popup báo theo tệp thật.

**Phụ đề và transcript**

1. Bấm **Chọn chất lượng** (HLS/DASH) hoặc **Quét lại** (thẻ phụ đề của trang), rồi mở mục **PHỤ ĐỀ**.
2. Đánh dấu một hoặc nhiều ngôn ngữ, chọn định dạng SRT, VTT, TXT (chỉ lời thoại, kèm mốc giờ hoặc có cấu trúc) hay JSON.
3. Bấm **Tải phụ đề** để lấy riêng phụ đề, hoặc đánh dấu **Bao gồm phụ đề khi tải video** (mặc định tắt). Phụ đề nằm trong thư mục tải của Chrome, tên như `Tên phim_vi.srt` và `Tên phim_vi_transcript.txt`.

- Đọc được VTT, SRT, TTML/DFXP, phụ đề VTT trong HLS và tệp phụ đề rời trong DASH. Chưa hỗ trợ phụ đề đóng gói trong MP4 (stpp/wvtt), CEA-608/708, phụ đề mã hóa và phụ đề in sẵn trên hình.
- Loại phụ đề (tự động, thủ công, bản dịch) chỉ lấy từ nhãn của nguồn. Không có nhãn thì ghi chưa rõ.
- Phụ đề không được nhúng vào tệp video. Câu có mốc giờ sai bị bỏ qua và popup báo số câu.

**Ghép video + audio có sẵn, kể cả tệp tải từ Google Drive**

1. Tải tệp bằng chính nút tải của Google Drive khi chủ sở hữu cho phép. Tệp tải theo cách này thường đã đủ hình và tiếng, không cần ghép.
2. Nếu bạn có hai tệp riêng, bấm **Ghép tệp** ở chân popup, hoặc nhấp đúp `Windows/Companion.exe` và chọn mục cùng tên.
3. Chọn cả tệp hình và tệp tiếng cùng lúc (giữ Ctrl). Chọn đúng hai tệp thì tên có thể khác nhau. Chọn nhiều hơn thì Companion ghép theo tên, ví dụ `Bài 1.video1080p.mp4` với `Bài 1.audio.m4a`. Tệp không rõ cặp được liệt kê, không ghép đoán.
4. Kiểm tra danh sách cặp, bấm Yes, bấm **Ghép** rồi chọn thư mục lưu. Tệp gốc luôn được giữ, tệp cũ không bị ghi đè.

- Tiện ích không kết nối tài khoản Google Drive, không đọc cookie hay token và không tải được tệp mà chủ sở hữu đã tắt quyền tải xuống.

## Khi tải HLS/DASH thất bại (1.7.1)

- Popup hiện mã lỗi, cách xử lý, giai đoạn, track hình hay tiếng, số đoạn, mã HTTP, mã thoát FFmpeg hoặc lý do gián đoạn của Chrome nếu có. `ERR_DOWNLOAD_FAILED` chỉ còn dùng khi không có nguyên nhân cụ thể, ví dụ Companion bản cũ.
- **Lưu báo cáo lỗi** có mục `tasks` với 11 giai đoạn: phát hiện, phân loại playlist, đọc playlist, chọn video, chọn audio, chọn bộ tải, bắt đầu tải, tải xong, kiểm tra dữ liệu, ghép, kiểm tra tệp. Chỉ gồm trường trong danh sách cho phép, không có URL, hostname, tiêu đề, token hay cookie.
- Companion dùng FFprobe kiểm tra từng track trước khi ghép và kiểm tra tệp sau khi ghép. Tác vụ chỉ hoàn tất khi tệp có đủ track mong đợi. Hình không bao giờ bị mã hóa lại; nếu codec hình không lưu được trong MP4, Companion báo `ERR_CONTAINER_UNSUPPORTED` (hoặc lưu MKV nếu bạn bật trong Cài đặt).
- Playlist chỉ có tiếng được lưu thành M4A.
- Companion không đi theo chuyển hướng (`ERR_REDIRECT_BLOCKED`) và chưa hỗ trợ `EXT-X-DISCONTINUITY`. `ERR_URL_EXPIRED` chỉ xuất hiện khi máy chủ từ chối và chính địa chỉ ghi thời hạn đã qua.

## Turbo Download (1.7.0)

- Companion tải nhiều đoạn HLS/DASH cùng lúc. Mở **Cài đặt** → **Tốc độ tải** để chọn Nhẹ (4 luồng), Vừa (8) hoặc Nhanh (16). Mặc định là Vừa. Track video và audio riêng được tải đồng thời. Số luồng chỉ áp dụng cho HLS/DASH. Tệp MP4 trực tiếp vẫn do Chrome tải.
- Khi máy chủ trả HTTP 429/5xx hoặc mạng lỗi, Companion chờ, thử lại đoạn đó tối đa 4 lần và giảm một nửa số luồng, rồi tăng dần khi ổn định. HTTP 401/403 không được thử lại.
- Nếu tải dở vì lỗi mạng hoặc máy chủ từ chối, phần đã tải nằm trong thư mục `.vsd-….part` cạnh tệp đích. Bấm **Thử lại** trên cùng nguồn để tải tiếp. Nếu địa chỉ các đoạn đã đổi, Companion tải lại từ đầu. Thư mục này không chứa URL. Phần dở quá 24 giờ được dọn ở lần tải sau trong cùng thư mục. Bấm Hủy sẽ xóa phần đã tải.
- **Tạm dừng** và **Tiếp tục** có trong popup và trong cửa sổ Companion. Popup hiện phần trăm, số đoạn, tốc độ và thời gian còn lại.
- Dữ liệu chờ ghi trong RAM được giới hạn. Với đoạn lớn, số luồng thực tế tự giảm. FFmpeg ghép không mã hóa lại. Nếu hình và tiếng của hai track riêng lệch nhau nhiều, popup hiện cảnh báo nhưng vẫn giữ tệp.
- Bật **Ghi chất lượng vào tên tệp** để có tên như `Tên phim 1080p.mp4`, theo độ phân giải thật của tệp.
- Tốc độ thực tế phụ thuộc mạng và máy chủ. Nhiều luồng không phải lúc nào cũng nhanh hơn.

## Chọn bản tải

Chọn một gói 1.9.0. Nếu đang dùng bản cũ, xem mục Nâng cấp ở **Cài đặt nhanh**.

| Gói | Khi nào nên dùng |
| --- | --- |
| `VideoStreamDownloader-1.9.0-Chrome.zip` | Tải video trực tiếp, lưu VTT/SRT, xem chất lượng HLS/DASH trên Chrome. |
| `VideoStreamDownloader-1.9.0-Full-Win64.zip` | Windows 10/11 x64. Có cả tiện ích và Companion để tải và ghép luồng HLS/DASH thành MP4. |

Các liên kết **Source code** do GitHub tạo chỉ chứa mã nguồn. Nếu clone repo, bạn có thể nạp ngay thư mục `extension`. Phần Windows cần bản Full hoặc tự đóng gói theo hướng dẫn cuối trang.

> Chỉ dùng với nội dung bạn được phép lưu. Phiên bản 1.9.0 chưa ký số và chưa kiểm thử toàn bộ trên Windows thật. Không hỗ trợ DRM hoặc truyền hình trực tiếp.

## VIDEO RECORDER

1. Dùng Chrome 116 trở lên. Phát nội dung bạn có quyền ghi trong tab HTTP(S) bình thường. Đảm bảo trình phát có tiếng. Bấm biểu tượng tiện ích trong chính tab đó, chọn **Ghi màn hình**. Kiểm tra tên và số tab trong trang mới.
2. Chọn **Toàn tab** để ghi nội dung hiển thị trong tab cùng toàn bộ âm thanh của tab. Khi chuyển sang tab khác, nguồn ghi không đổi. Không cần toàn màn hình. Mọi thông báo hoặc quảng cáo xuất hiện trong vùng ghi đều có thể vào tệp.
3. Để cắt hình, chọn **Vùng trong tab** → **Chọn vùng bằng chuột**. Kéo hình chữ nhật trên trang, thả chuột hoặc bấm Esc để hủy. Vùng cố định theo khung nhìn, không bám theo video. Đừng cuộn trang hoặc đổi kích thước. Âm thanh vẫn là toàn bộ tab.
4. **Phần tử video** chỉ dùng được khi có đúng một thẻ video đang hiện và phát có tiếng ở tài liệu chính, cùng origin, có captureStream() và track hợp lệ. Không thu giao diện hay phụ đề HTML nằm ngoài video. Nếu không đủ điều kiện, tiện ích báo lỗi. Không dùng cho DRM.
5. Chọn Nguồn / Auto, 720p hoặc 1080p và 30 hoặc 60 FPS. Bấm **Bắt đầu ghi**. Trên máy yếu, thử 720p, 30 FPS trước. Độ phân giải thu là kích thước khung Chrome cung cấp, có thể khác video gốc. Giới hạn chỉ giảm kích thước, làm tròn xuống số chẵn. Cắt vùng không tăng độ phân giải. FPS mục tiêu và số lần vẽ mỗi giây không đảm bảo số khung hình riêng biệt trong tệp.
6. **Dừng và lưu** kiểm tra track âm thanh và kích thước video trước khi lưu Recording-…webm trong Tải xuống. Có track vẫn có thể im lặng nếu nguồn không phát tiếng. **Hủy ghi** bỏ dữ liệu tạm. Chỉ một phiên chạy cùng lúc. Có thể mở lại điều khiển từ chính tab nguồn. Đóng hoặc điều hướng tab nguồn sẽ ngắt ghi và thử lưu phần còn đọc được. Không đóng Chrome hay tắt tiện ích trong khi ghi.
7. Xuất MP4 bằng **Windows/Companion.exe → Đổi bản ghi màn hình WebM sang MP4**. Chọn WebM, rồi chọn tên MP4 mới. Quá trình này dùng FFmpeg cục bộ để mã hóa H.264 và AAC. Không cần đăng ký Native Messaging cho thao tác này.

Quyền tabCapture thu tab bạn đã chọn. offscreen giữ luồng ghi và tệp tạm trong vùng lưu trữ riêng của tiện ích. Âm thanh đi thẳng vào MediaRecorder, không kết nối Web Audio đến loa. Chế độ phần tử lấy track riêng và tạm tắt tiếng tab, sau đó khôi phục nếu tiện ích vẫn quản lý trạng thái này. Không thu micro. Để trống ít nhất gấp đôi kích thước dự kiến cho tệp tạm và bản tải. Nếu mất điện, Chrome gặp sự cố hoặc ổ đĩa đầy có thể mất phiên ghi.

## Cài đặt

1. Giải nén toàn bộ ZIP vào một thư mục cố định có quyền ghi. Giữ nguyên cấu trúc. Không chạy từ cửa sổ ZIP.
2. Mở chrome://extensions/ trong Google Chrome và bật Developer mode (Chế độ dành cho nhà phát triển).
3. Bấm Load unpacked (Tải tiện ích đã giải nén). Chọn thư mục **extension** chứa manifest.json. Ghim tiện ích vào thanh công cụ.
4. Mở lại trang có video bạn được phép lưu, tải lại trang, phát phim rồi bật phụ đề. Bấm tiện ích. Nút Quét lại cập nhật trạng thái tải và đọc các nguồn đã ghi nhận từ lúc tiện ích hoạt động. Nếu chưa có nguồn, thử đóng popup, phát thêm vài giây rồi mở lại.
5. Với MP4, MOV, WebM hoặc M4V, bấm Tải để lưu vào thư mục tải mặc định của Chrome. Chrome tiếp tục tải nếu bạn đóng popup. Xem lịch sử hoặc hủy ở chrome://downloads/. Với VTT, bạn có thể giữ nguyên hoặc chọn Lưu SRT.
6. Để tải HLS/DASH, dùng gói Full. Nhấp đúp **Windows/Companion.exe** và bấm **Kết nối với Chrome**. Không cần cài Python, FFmpeg hay dùng dòng lệnh. Tệp EXE chưa ký số. Nếu Windows chặn, hãy kiểm tra nguồn và chữ ký theo chính sách máy, không tắt bảo vệ.
7. Trong tiện ích, mở Cài đặt → Kiểm tra Companion. Bấm Tải MP4 trên nguồn HLS/DASH để tự lưu vào Downloads với chất lượng cao nhất. Có thể bấm Chọn chất lượng để chọn chất lượng thủ công. Giữ Chrome chạy đến khi hoàn tất. Có thể đóng popup.
8. Di chuyển thư mục thì mở Companion.exe và bấm Kết nối lại. Để gỡ, mở Companion.exe, bấm Gỡ kết nối với Chrome, gỡ tiện ích trong Chrome rồi xóa thư mục. Đăng ký chỉ dùng tài khoản Windows hiện tại (HKCU Software/Google/Chrome/NativeMessagingHosts/com.vsd.downloader). Lịch sử Companion lưu tối đa 20 tên tệp và kết quả trong HKCU Software/VSD/Downloads.

## Kiểm tra DU, DU #2 và HDX(ADS) song song

1. Trên trang tập phim animevietsub.zone, mở tiện ích rồi bấm **3 server** ở chân cửa sổ. Chọn **Quét 3 server**. Tiện ích mở ba tab nền và chỉ tìm liên kết có đúng tên server. Không bấm quảng cáo hoặc tự làm xác minh. Giữ trang quản lý mở.
2. Nếu cần tương tác, chọn **Mở tab**, kiểm tra đúng tên server, tự bấm Play của trình phát và chờ phim chạy. Quay lại trang quản lý, bấm **Quét lại** của dòng tương ứng. Nếu trang đòi xác minh, thực hiện trực tiếp trên trang. Không cần F12.
3. Kiểm tra thời lượng và độ phân giải. Đánh dấu các dòng phù hợp, chọn **Tải nguồn đã chọn**. Chrome lưu các tệp riêng vào thư mục tải, không tự ghép ba bản. Có thể hủy từng tệp hoặc mở lịch sử Chrome.
4. Chỉ những nguồn trực tiếp có URL và frame khớp, có IP hợp lệ, metadata, thẻ hiển thị từ 51.200 pixel vuông và dài ít nhất 120 giây mới đủ điều kiện tải theo nhóm. Nếu có nhiều video dài trong một tab, hãy chọn thủ công. Đây là bộ lọc giảm nhầm quảng cáo, không xác nhận nội dung. URL giống hệt trong một lượt chỉ tải một lần. Các liên kết khác nhau vẫn có thể chứa cùng một tập.
5. Nếu server từ chối tải, từng dòng báo lỗi riêng. Không tự tải blob, HLS, DASH hay nguồn được bảo vệ trong chế độ nhóm. Đóng ba tab sau khi dùng. Không có bảo đảm cả ba server hoạt động. Với máy yếu, bấm Quét lại từng dòng để chỉ mở server cần thiết.

## Kiểm tra khi video phát nhưng danh sách trống

1. Trong Chrome, bấm biểu tượng mảnh ghép → dấu ba chấm bên cạnh Video Stream Downloader → Quản lý tiện ích. Đảm bảo đang bật đúng bản 1.9.0. Kiểm tra Quyền truy cập trang web. Quyền bị giới hạn có thể bỏ sót iframe và CDN. Chỉ cấp quyền cho các trang bạn tin tưởng.
2. Quay lại tab phim. Mở tiện ích, kiểm tra trạng thái Đang theo dõi rồi bấm **Trợ giúp → Thông số kỹ thuật** ở chân cửa sổ.
3. Bấm **Đo và tải lại**. Thao tác này làm mới tab bỏ qua bộ nhớ đệm của trình duyệt và có thể làm mất vị trí phát. Nếu trang yêu cầu xác minh, làm theo hướng dẫn của trang. Bấm phát, chờ 15–30 giây và bật phụ đề nếu có. Mở lại tiện ích và chọn **Quét lại**.
4. Mở lại tiện ích trên chính tab đó → **Trợ giúp → Thông số kỹ thuật** → **Cập nhật**. Bấm **Sao chép báo cáo** để lấy JSON. Bấm **Trở lại** để phân tích nguồn, hoặc **Dừng và xóa báo cáo** để xóa số liệu. Không cần F12.
5. Nút **Quét lại** dùng quyền scripting để đọc một lần thẻ video trong các khung có quyền, đối chiếu với URL và frame của phản hồi mạng. Video có thời lượng dài được ưu tiên. Kiểm tra thời lượng và độ phân giải trước khi chọn để hạn chế nhầm quảng cáo. Không tự bấm trình phát hoặc liên kết. Trang có thể dùng URL blob hoặc nguồn phát khác URL mạng nên không phải lúc nào cũng khớp. Nó không thể dựng lại lưu lượng đã xảy ra trước khi cài tiện ích.

| Kết quả | Cách hiểu |
| --- | --- |
| Không có phản hồi từ worker | Tải lại tiện ích tại chrome://extensions/ và thử lại. |
| Quyền trang chưa rõ hoặc quyền mọi trang là Không | Kiểm tra Chi tiết tiện ích. Không thể kiểm tra trực tiếp từng CDN mà Chrome không cho quan sát. |
| Yêu cầu và phản hồi đều bằng 0 | Chưa có sự kiện quan sát được trong đợt đo. Chưa đủ dữ liệu để kết luận nguyên nhân. |
| Có phản hồi, không có dấu hiệu media | Kiểm tra số lượng trong iframe và các mục bị lọc. Không kết luận DRM. |
| Có media chưa rõ | Chrome báo loại media nhưng thiếu định dạng nhận diện được. Không tự suy đoán từ dữ liệu nhị phân. |
| Thiếu IP | Số này bao gồm cả tài nguyên không phải video. Nguồn chưa xác minh sẽ bị khóa tải cho tới khi có phản hồi hợp lệ. |
| Có dấu hiệu HLS/DASH | Đây là phân loại từ tên tệp hoặc MIME. Bấm Chọn chất lượng để kiểm tra nội dung manifest. |
| HTTP 401/403 | Có yêu cầu bị từ chối, có thể là tài nguyên khác. Không chứng minh video có bảo vệ. |

Bảng đo một tab trong tối đa 10 phút kể cả lúc popup đóng. Dữ liệu chỉ gồm bộ đếm, thời điểm, 12 sự kiện gần nhất theo loại, mã HTTP, frame và nhóm MIME. Báo cáo không kèm URL, IP, cookie hay header xác thực. Sự kiện không có tab được đếm riêng trên toàn worker và không gán vào tab phim. Nút đo mới thay thế lần trước. Dữ liệu chỉ giữ trong phiên, tự dọn sau khi đóng tab hoặc đến đợt dọn sau 20 phút. Danh sách tải thông thường có vòng đời riêng.

## Theo dõi tải

- Chọn **Đang tải** để xem tác vụ của tab. Đóng rồi mở lại popup ngay trên tab đó để theo dõi. Nếu đã chuyển trang hoặc xóa nguồn, mở **Lịch sử** để quản lý tệp trực tiếp, hoặc chuyển sang cửa sổ Companion với tác vụ ghép.
- Chọn **Chọn chất lượng** để xác định master HLS, nhóm các playlist con có URL trùng khớp, xem track trong phần thông tin và chọn chất lượng. Nếu chỉ nhận được đoạn nhỏ, hãy phát lại từ đầu. Không cần mở F12.
- Nút **Tải MP4** chuyển tác vụ HLS/DASH tới Companion. Với Companion 1.1, popup nhận trạng thái tải, ghép và kết quả. Với bản 1.0, chỉ theo dõi tại cửa sổ Windows. Tác vụ tải trực tiếp có thể hủy trong popup. Tác vụ ghép phải hủy tại Companion.
- Khi báo thất bại, kiểm tra lịch sử và thử lại. Với video trực tiếp, ứng dụng kiểm tra trạng thái Chrome, tệp tồn tại và kích thước khác 0. Với MP4 ghép, FFprobe kiểm tra track và thời lượng. Việc kiểm tra này không đảm bảo mọi khung hình đều phát đúng.

## Quyền và dữ liệu

- webRequest và quyền HTTP/HTTPS trên mọi trang giúp nhận diện phản hồi ở trang chính, iframe và CDN, kể cả tên tệp thiếu đuôi. Có thể giới hạn quyền theo trang trong Chrome, nhưng CDN và iframe cũng cần quyền. activeTab lấy tiêu đề khi mở popup. downloads lưu tệp trực tiếp. nativeMessaging kết nối ứng dụng đã đăng ký. storage và alarms lưu cấu hình và dọn nguồn tạm.
- Chọn vùng sẽ tạm hiển thị lớp kéo chuột trên trang. Không cần F12, không ghi cookie hay Authorization. Chỉ tải khi bấm. URL đầy đủ có thể chứa mã tạm, được lưu trong storage.session và có thể vào lịch sử tải mặc định của Chrome. Không chia sẻ URL riêng tư. Tắt tự phát hiện để xóa nguồn. Mặc định tối đa 200 mục/tab, dọn sau 60 phút không có nguồn mới, kiểm tra mỗi 5 phút. Chỉ giữ tối đa 40 dấu hiệu loại đoạn theo khung và máy chủ mỗi tab, không lưu URL từng đoạn.
- Không hỗ trợ giải mã, vượt đăng nhập hay khôi phục token. 401/403 không được gửi lại; ứng dụng chỉ nêu nguyên nhân khi máy chủ xác nhận. Không giả mạo thông tin truy cập. Companion chỉ chấp nhận nguồn công khai HTTP/HTTPS cổng chuẩn, ghim IP sau kiểm tra DNS (thử tối đa ba địa chỉ đã kiểm tra, giữ kết nối giữa các đoạn), từ chối chuyển hướng và dùng FFmpeg trên dữ liệu cục bộ. Phần Chrome lọc theo IP phản hồi và dùng trình tải Chrome nên không đảm bảo chặn mọi thay đổi DNS hoặc chuyển hướng sau khi quét. Chỉ sử dụng nguồn đáng tin cậy.

## Giới hạn bản này

- Giao diện tiếng Việt, tự đổi sáng/tối theo hệ thống. Một tác vụ Companion mỗi lần. Tải trực tiếp do Chrome quản lý. Chưa có đổi ngôn ngữ hoặc xếp hàng.
- Ưu tiên chọn master HLS để nhận diện âm thanh riêng. HLS hữu hạn TS hoặc fMP4 thông thường, không hỗ trợ live, byte range, discontinuity, key, LL-HLS. Thẻ EXT-X-DISCONTINUITY-SEQUENCE vẫn được chấp nhận. DASH tĩnh một Period, SegmentTemplate có initialization và duration hoặc SegmentTimeline hữu hạn, cần ID video phân biệt. Chọn audio mặc định HLS hoặc audio đầu tiên DASH. Không chuyển mã, codec phải phù hợp MP4. Tối đa 4 MiB cho danh sách, 64 MiB mỗi đoạn và khoảng 30.000 đoạn mỗi track. Nên để trống hơn gấp đôi dung lượng dự kiến. Không ghi đè MP4 đã có.
- HLS/DASH hiển thị thông tin track. Chỉ lưu phụ đề rời VTT/SRT được phát hiện thành URL riêng. Không ghép phụ đề phân đoạn, không OCR, không kết luận hard-sub. Nhãn tiếng Việt dựa vào URL hoặc Content-Language. SRT giữ lời và thời gian, bỏ thiết lập vị trí WebVTT.
- DRM được nhận diện theo dấu hiệu trong manifest, cấu trúc box MP4 của từng đoạn (Companion) và 1 MiB đầu của video trực tiếp (Chrome). Nếu thông tin moov nằm cuối tệp, Chrome có thể không thấy dấu hiệu này. Không phải bộ nhận diện DRM toàn diện. Không dùng cho nội dung được bảo vệ. Không bảo đảm phát hiện nguồn blob, bộ nhớ đệm thiếu IP, đoạn MP4 tên bất thường hoặc luồng cần cookie, referrer, URL chuyển hướng hay địa chỉ ký đã hết hạn. Tránh chọn đoạn ngắn hoặc quảng cáo. Không có bảo đảm tương thích website cụ thể.
- Chuyển WebM sang MP4 thủ công vẫn dùng hộp thoại chọn tệp. Nút hủy Companion có thể phải chờ yêu cầu mạng đang chạy kết thúc.

## Kiểm thử và mã nguồn

Bản này dùng worker.js cho sự kiện và bộ nhớ phiên, analysis.js cho phân tích, ui.js cho popup. Chỉ chèn mã ghi phần tử khi bạn chọn chế độ đó. Phần Python tách giao diện và giao thức trong main.py khỏi xử lý media trong engine.py. Thư mục Windows chứa bản chạy độc lập. Các lệnh dưới đây chỉ dành cho lập trình viên.

- Node.js 24, chạy `npm ci`, `npx playwright install chromium`, `npm run lint`, `npm test` và `npm run test:e2e`. Kiểm thử trình duyệt dùng bản sao tạm cho phép loopback và tắt hộp thoại Save As. Cần FFmpeg trong PATH.
- Python 3.12, PySide6-Essentials, defusedxml, FFmpeg và FFprobe. Chạy `python tests/test_engine.py` với mẫu cục bộ có hình và đường tiếng im lặng.
- So sánh số lần ghi bằng `node tests/bench.cjs` hoặc thêm đường dẫn thư mục extension phiên bản cũ làm tham số. Xem [báo cáo kiểm tra](AUDIT.md).
- Trong Ubuntu có Zig 0.13 qua gói Python ziglang, zip, unzip, npm và curl, chạy `bash scripts/package.sh` từ thư mục gốc để tạo gói trong release.

## Đóng gói lại

- Trên Windows x64 trong thư mục companion, dùng Python 3.12, chạy py -3.12 -m pip install -r requirements.txt rồi py -3.12 build.py. Giữ cả thư mục dist/Companion. Đăng ký lại bằng bản EXE mới. Cách PyInstaller này là tùy chọn, chưa chạy trên Windows.
- Bản portable đi kèm dùng launcher.c gọi Py_Main trực tiếp. Từ companion, dùng Zig 0.13 với lệnh zig cc -target x86_64-windows-gnu -municode -Wl,--subsystem,windows -Os -s launcher.c -lshell32 -luser32 -o ../Windows/Companion.exe sau khi tạo thư mục Windows. Chạy python portable.py THU_MUC_GOI với Python embedded 3.12.10 amd64 đổi tên thành python.zip, wheel Windows x64 PySide6 Essentials và shiboken6 6.8.3, defusedxml 0.7.1, imageio-ffmpeg 0.8.2 và gói npm @ffprobe-installer/win32-x64 5.1.0 dạng tgz. Giữ các thông báo giấy phép trong Windows/licenses.

## Cấu trúc dự án

| Đường dẫn | Vai trò |
| --- | --- |
| [recorder.html](extension/recorder.html), [recorder.js](extension/recorder.js), [recorder.css](extension/recorder.css) | Điều khiển phiên và chọn vùng. |
| [capture-worker.js](extension/capture-worker.js), [offscreen.js](extension/offscreen.js) | Quyền tab, vòng đời, tệp tạm và kiểm tra WebM. |
| [element.js](extension/element.js), [encoder.js](extension/encoder.js) | Lấy track từ video đủ điều kiện, cắt, giới hạn kích thước và ghi. |
| [tests/record.cjs](tests/record.cjs) | Chromium có cửa sổ trên Xvfb, âm thanh mẫu freedesktop và đầu ra ảo PulseAudio. Xem các bước chạy trong .github/workflows/upgrade.yml. |
| [extension/manifest.json](extension/manifest.json) | Khai báo quyền Chrome và các thành phần Manifest V3. |
| [extension/downloads.js](extension/downloads.js), [shared.js](extension/shared.js) | Theo dõi tác vụ, chuyển trạng thái và xử lý mã lỗi. |
| [diagnostics.js](extension/diagnostics.js), [panel.js](extension/panel.js) | Đếm sự kiện, kiểm tra quyền, bộ nhớ và đường truyền thông báo. |
| [extension/discover.js](extension/discover.js), [suggest.js](extension/suggest.js), [adapters.js](extension/adapters.js) | Tìm video trên trang và vẽ nút, ghép video với nguồn, khác biệt của từng nền tảng. |
| [extension/provider.js](extension/provider.js) | Nhận diện dịch vụ chỉ cho xem offline trong ứng dụng chính thức, theo tên máy chủ. |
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
| Companion chưa kết nối | Đảm bảo đã giải nén đầy đủ, mở Companion.exe, phần mềm tự kết nối. Sau khi di chuyển thư mục, mở lại một lần. |
| Video không có tiếng | Chọn playlist HLS chính nếu nguồn có âm thanh tách riêng. |
| Không có phụ đề rời | Bật phụ đề trong trình phát rồi quét lại. Chữ đã nằm trong hình ảnh sẽ không có tệp riêng. |
| Máy chủ từ chối (HTTP 401/403) | Chưa đủ để biết nguyên nhân. Mở Trợ giúp, bấm Xuất báo cáo an toàn để xem giai đoạn và nơi tải. Ứng dụng không gửi cookie, không gửi lại và không vượt xác minh. |
