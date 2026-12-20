# Cloud Job — Nền Tảng Tuyển Dụng Việc Làm Cloud Tích Hợp AI Tự Động Sàng Lọc CV

**Cloud Job** là website tuyển dụng chuyên biệt cho các vị trí Điện toán đám mây (Cloud Engineer, DevOps, SysOps, Solutions Architect). Website giúp ứng viên tìm việc, lưu trữ nhiều phiên bản CV, nộp hồ sơ PDF và nhận gợi ý cải thiện CV từ AI; đồng thời hỗ trợ nhà tuyển dụng tự động đọc nội dung CV, chấm điểm theo thang 100 điểm thống nhất, xếp hạng ứng viên tức thì và quản lý quyền riêng tư dữ liệu hoàn toàn trên nền tảng đám mây AWS.

---

## Đặt vấn đề (Problem Statement)

Khi nhu cầu tuyển dụng các vị trí kỹ thuật chuyên sâu như Cloud Engineer, DevOps, SysOps và Solutions Architect tăng nhanh, việc lọc hồ sơ theo cách truyền thống gặp bốn rào cản lớn:

1. **Quá tải hồ sơ:** Một đợt tuyển dụng thường nhận từ 100 đến 300 CV gửi rải rác qua email hoặc biểu mẫu đơn giản. Nhân sự phải mở từng tệp PDF để đọc, phân loại và ghi chép thủ công, mất khoảng 15 đến 25 giờ cho mỗi vị trí.
2. **Phản hồi ứng viên chậm:** Ứng viên thường phải chờ 1 đến 3 tuần mới nhận được thông báo sơ loại, dễ bỏ lỡ nhân tài vào tay đối thủ.
3. **Đánh giá thiếu thống nhất:** Không có thang điểm chung và nhận xét ghi rải rác khiến việc so sánh ứng viên mang tính cảm tính, dễ sai sót khi người duyệt mệt mỏi.
4. **Chi phí phần mềm tuyển dụng cao:** Các phần mềm quản lý tuyển dụng thương mại thường tốn từ 100 đến 500 USD mỗi tháng, quá cao đối với nhóm nhỏ, doanh nghiệp mới hoặc các đợt tuyển dụng ngắn hạn.

### Mục tiêu cụ thể

- **Tự động hóa sàng lọc ban đầu:** Rút ngắn thời gian đọc và chấm điểm một CV từ vài phút xuống **dưới 60 giây** (thực tế kiểm thử trên AWS ngày 27/11/2026 hoàn tất trong **22,6 giây** từ lúc nộp đơn đến khi có điểm), giúp giảm 80% – 90% công sức đọc thủ công.
- **Chuẩn hóa đánh giá khách quan:** Áp dụng **thang 100 điểm** gắn với từng tin tuyển dụng, với **tỷ trọng mặc định**: Kỹ năng chuyên môn (40 điểm), Kinh nghiệm làm việc (30 điểm), Học vấn và chứng chỉ (15 điểm), Kỹ năng mềm và trình bày (15 điểm); nhà tuyển dụng có thể tùy chỉnh barem điểm này cho phù hợp với nhu cầu tuyển dụng từng vị trí. Kết quả được phân thành 3 mức: **Rất phù hợp** (từ 80 điểm trở lên), **Tiềm năng** (60 – 79 điểm) và **Chưa phù hợp** (dưới 60 điểm).
- **Cập nhật tức thì:** Hiển thị tiến độ xử lý và kết quả chấm điểm ngay trên màn hình người dùng theo thời gian thực mà không cần tải lại trang.
- **Tối ưu chi phí vận hành:** Chỉ trả tiền theo lượng sử dụng thực tế, không thuê máy chủ chạy chờ và không phát sinh chi phí mạng cố định (**0 USD/tháng** khi không có người dùng).

---

## Giải pháp đề xuất (Proposed Solution)

**Cloud Job** là nền tảng tuyển dụng chạy hoàn toàn bằng dịch vụ không máy chủ trên AWS, tích hợp hai luồng AI tự động: (1) **Luồng sàng lọc CV** giúp nhà tuyển dụng chấm điểm và xếp hạng hồ sơ nộp vào từng vị trí, và (2) **Trợ lý AI cải thiện CV** giúp ứng viên đánh giá CV tổng quát, đo mức độ phù hợp và tối ưu nội dung CV theo từng công việc mục tiêu.

### Các nhóm người dùng và quyền hạn

Hệ thống phục vụ **3 nhóm người dùng chính** trên **Amazon Cognito**:

- **Ứng viên:** Tìm việc, quản lý hồ sơ cá nhân và kho lưu trữ nhiều phiên bản CV, nộp CV dạng PDF, theo dõi song song trạng thái tuyển dụng và trạng thái AI chấm điểm, dùng trợ lý AI cải thiện CV, xem kỹ năng còn thiếu, quản lý sự đồng ý xử lý dữ liệu và gửi yêu cầu xóa dữ liệu cá nhân.
- **Nhà tuyển dụng:** Quản lý hồ sơ công ty và mời thành viên nhân sự làm việc chung (đảm bảo mỗi công ty chỉ xem được dữ liệu của mình), đăng/sửa/đóng tin tuyển dụng kèm thang 100 điểm, xem bảng xếp hạng ứng viên, màn hình đối chiếu 3 cột (CV gốc, phân tích AI và ghi chú nội bộ), chấm điểm thủ công đối với hồ sơ AI chưa tự tin, yêu cầu chấm lại có kiểm soát và tìm lại ứng viên cũ trong Kho tài năng.
- **Quản trị viên:** Quản lý toàn hệ thống (trong thực tế được tách thêm các cấp quyền nội bộ cho quản trị cấp cao, vận hành và kiểm duyệt), xem thống kê tổng quan, kiểm duyệt tin tuyển dụng và bài viết, quản lý tài khoản và phân quyền, theo dõi tình trạng hoạt động/cảnh báo sự cố/tiến độ AI, xử lý các hồ sơ lỗi bị tạm giữ, phê duyệt yêu cầu xóa dữ liệu cá nhân, quản lý nội dung trang web và xem báo cáo chi phí.

### Năm nguyên tắc thiết kế chính

1. **Hoàn toàn không dùng máy chủ riêng:** Hệ thống không thuê máy ảo hay cơ sở dữ liệu cố định. Mọi thành phần đều dùng dịch vụ quản lý hoàn toàn của AWS, tự động co giãn theo lượng hồ sơ và luôn sẵn sàng cao.
2. **Không dựng mạng riêng tốn phí cố định:** Loại bỏ hoàn toàn cổng chuyển tiếp mạng và các điểm kết nối riêng đắt tiền (ước tính theo đơn giá công bố AWS tại `us-east-1` / `us-east-2` với 730 giờ/tháng: tối thiểu **$91,25/tháng** ở 1 vùng sẵn sàng đến **$149,65/tháng** ở 2 vùng sẵn sàng cho 1 cổng NAT Gateway và 8 điểm kết nối riêng, chưa tính phí IPv4 và lưu lượng dữ liệu). Đợt kiểm tra trực tiếp trên AWS ngày 15/12/2026 xác nhận không có hàm xử lý nào gắn vào mạng riêng và không có cổng mạng tốn phí. Mọi giao tiếp giữa dịch vụ được bảo vệ bằng kết nối mã hóa HTTPS và phân quyền tối thiểu.
3. **Tách riêng thao tác nhanh và tác vụ AI nặng:** Các thao tác thông thường như tìm việc, xem chi tiết hay nộp đơn phản hồi ngay lập tức; còn việc đọc chữ từ PDF, chấm điểm AI và gửi thông báo được đưa vào 3 hàng đợi riêng để xử lý nền, tránh làm đơ trang web khi có nhiều người nộp cùng lúc:
   - Hàng đợi sàng lọc CV (kèm kho giữ lỗi riêng) để điều phối quy trình chấm điểm cho nhà tuyển dụng.
   - Hàng đợi phân tích CV cho ứng viên để các tác vụ đọc và tối ưu bằng AI không bị quá thời gian chờ của trình duyệt.
   - Hàng đợi thông báo tập trung cho thông báo trong trang web, email và cảnh báo sự cố.
4. **An toàn dữ liệu và AI có trách nhiệm:**
   - **Cách ly và quét virus trước khi đọc:** Khi ứng viên tải CV lên, hệ thống chỉ cấp đường dẫn tải lên tạm thời (hết hạn sau 5 phút, chỉ nhận tệp PDF tối đa 5 MB). Mọi tệp đi vào khu vực cách ly và được **Amazon GuardDuty** tự động quét mã độc trước khi AI xử lý.
   - **Che thông tin cá nhân trước khi gửi sang AI:** Trước khi gửi nội dung CV sang AI chấm điểm, hệ thống tự động che tên (cả có dấu và không dấu), email, số điện thoại, địa chỉ và đường dẫn trang cá nhân để giảm rủi ro lộ thông tin và hạn chế thiên kiến đánh giá.
   - **Chống gian lận cài lệnh ẩn trong CV:** Nội dung tin tuyển dụng và nội dung CV được đóng khung tách biệt như dữ liệu tham khảo thuần túy. Nếu CV cố tình chèn câu lệnh yêu cầu AI cho điểm cao, hệ thống tự động bỏ qua chỉ thị đó, trừ điểm phần kỹ năng mềm và trình bày về 0 và ghi chú cảnh báo cho nhân sự.
   - **Tự kiểm tra kết quả AI:** Hệ thống tự động kiểm tra xem tổng điểm 4 tiêu chí có khớp đúng điểm tổng và đúng định dạng hay không. Nếu AI trả sai lần đầu, hệ thống yêu cầu tự sửa lại 1 lần; nếu vẫn không hợp lệ, hồ sơ tự động được chuyển cho nhân sự chấm tay thay vì hiển thị kết quả sai lệch.
   - **Tôn trọng quyền riêng tư người dùng:** Ứng viên chọn đồng ý riêng cho việc dùng AI chấm điểm và việc lưu hồ sơ vào Kho tài năng; có thể tải về toàn bộ dữ liệu cá nhân hoặc yêu cầu xóa/ẩn danh hóa tài khoản bất cứ lúc nào.
5. **Đồng nhất công nghệ từ giao diện đến hạ tầng:** Toàn bộ giao diện web, xử lý nghiệp vụ và cấu hình hạ tầng đám mây đều được xây dựng đồng bộ bằng TypeScript, giúp đội ngũ dễ bảo trì và ít sai sót khi phối hợp.

### Điểm điều chỉnh giữa Bản đề xuất ban đầu và Bản triển khai thực tế

Để thông tin rõ ràng và trung thực, bảng dưới đây tóm tắt các điểm khác biệt giữa thiết kế mục tiêu trong đề xuất ban đầu và bản đã dựng thực tế trên môi trường thử nghiệm:

| Hạng mục | Đề xuất ban đầu | Thực tế đã triển khai |
| :--- | :--- | :--- |
| **Mạng phân phối nội dung (Amazon CloudFront)** | Định tuyến chung cả giao diện web, API và kênh cập nhật thời gian thực | Đặt phía trước API để tăng tốc và lưu tạm 30 giây cho các trang công khai (danh sách việc làm, nội dung chung). Giao diện web được phục vụ trực tiếp từ **AWS Amplify Hosting**, còn kênh cập nhật tức thì kết nối thẳng tới **API Gateway WebSocket**. |
| **Tường lửa bảo vệ (AWS WAF v2)** | Gắn trực tiếp ở tầng mạng phân phối toàn cầu | Dựng sẵn tường lửa vùng gắn vào cổng API (chống tấn công phổ biến, địa chỉ độc hại và giới hạn 2.000 lượt truy cập/5 phút). Có công tắc bật/tắt theo môi trường: mặc định **tắt ở môi trường thử nghiệm** để tiết kiệm chi phí và đã kiểm chứng cấu hình khi bật cho môi trường thật. |
| **Chấm tay dự phòng (Human-in-the-Loop)** | Dùng dịch vụ quản lý đội ngũ duyệt thủ công Amazon A2I | Thiết kế thành nhánh chuyển tiếp ngay trong luồng điều phối: khi chữ trong PDF quá ít hoặc kết quả AI không đạt chuẩn, hồ sơ tự động chuyển sang trạng thái chờ nhân sự duyệt tay, báo ngay cho nhà tuyển dụng trên giao diện đối chiếu 3 cột và lưu lại toàn bộ lịch sử chỉnh sửa mà không tốn phí vận hành dịch vụ bên ngoài. |
| **Số nhóm quyền tài khoản** | 3 nhóm (Ứng viên, Nhà tuyển dụng, Quản trị viên) | Giữ 3 vai trò chính, trong đó nhóm Quản trị viên được phân quyền chi tiết thêm ở tầng kỹ thuật (cấp cao, vận hành, kiểm duyệt) kèm bước tự động gán quyền khi đăng ký thành công. |
| **Tính năng bổ sung đã hoàn thiện** | Dự kiến phát triển sau phiên bản đầu | Đã hoàn thiện thêm: Trợ lý AI cải thiện và lưu nhiều phiên bản CV, hệ thống thông báo tập trung trong ứng dụng và email, quản lý nội dung/cấu hình trang web, trang quản trị tài khoản/phân quyền và trang giám sát chi phí. |

---

## Luồng xử lý đầu cuối (End-to-End Workflow)

### 1. Đăng nhập và truy cập ứng dụng

1. Người dùng mở website **Cloud Job** được lưu trữ và tự động cập nhật khi có phiên bản mới trên **AWS Amplify Hosting**.
2. Khi đăng ký và đăng nhập qua **Amazon Cognito**, hệ thống tự động tạo hồ sơ người dùng, gán nhóm quyền mặc định và đính kèm thông tin vai trò, công ty vào phiên đăng nhập.
3. Mọi yêu cầu dữ liệu từ trình duyệt đi qua **Amazon CloudFront** (bắt buộc dùng kết nối an toàn HTTPS, lưu tạm 30 giây cho các danh sách công khai để tải nhanh hơn) rồi tới **Amazon API Gateway** để kiểm tra quyền truy cập trước khi chuyển tới các hàm xử lý phía sau.
4. Song song đó, trình duyệt mở một kênh kết nối thời gian thực qua **API Gateway WebSocket**. Hệ thống xác thực người dùng và ghi nhận phiên kết nối tạm thời để có thể gửi kết quả ngay khi AI xử lý xong.

### 2. Nộp CV PDF an toàn và quét mã độc

1. Ứng viên chọn vị trí ứng tuyển và yêu cầu quyền tải tệp. Hệ thống kiểm tra hợp lệ và cấp một đường dẫn tải lên tạm thời (hết hạn sau 5 phút, chỉ cho phép tệp PDF không quá 5 MB).
2. Trình duyệt tải trực tiếp tệp CV vào vùng cách ly trên **Amazon S3**. Vùng lưu trữ này khóa hoàn toàn truy cập công khai từ Internet, bắt buộc mã hóa dữ liệu bằng khóa riêng do đội ngũ quản lý (**AWS KMS**) và lưu lịch sử phiên bản tệp.
3. Khi ứng viên bấm nộp đơn (kèm lựa chọn đồng ý dùng AI chấm điểm và tùy chọn lưu vào Kho tài năng), hệ thống lưu đồng thời thông tin đơn ứng tuyển, khóa chống nộp trùng một vị trí nhiều lần, liên kết tệp CV và nhật ký đồng ý.
4. **Amazon GuardDuty** tự động quét virus và mã độc ngay khi tệp CV xuất hiện trong vùng cách ly.
5. Nếu tệp an toàn (không phát hiện mối đe dọa), **Amazon EventBridge** chuyển thông báo vào hàng đợi chính trên **Amazon SQS**. Các bản tin bị lỗi quá 3 lần sẽ tự động được tách sang hàng đợi giữ lỗi (lưu 14 ngày) để không làm tắc những hồ sơ khác.
6. **EventBridge Pipes** lần lượt lấy từng hồ sơ sạch từ hàng đợi và kích hoạt luồng xử lý AI tự động trong **AWS Step Functions**.

### 3. Luồng AI tự động đọc và chấm điểm CV

1. **Kiểm tra trùng lặp và chuẩn bị dữ liệu:** Hệ thống chờ ngắn nếu đơn ứng tuyển vừa được ghi xong, sau đó kiểm tra xem tệp CV này đã từng được chấm chưa. Nếu đã xử lý rồi thì dừng ngay lập tức (thực tế mất chỉ **0,44 giây**) để không tốn tiền gọi lại AI. Nếu là yêu cầu chấm lại và đã có sẵn bản văn bản đã che thông tin cá nhân, hệ thống nhảy thẳng tới bước chấm điểm để bỏ qua bước đọc PDF.
2. **Đọc nội dung chữ từ PDF:** Hệ thống gửi trạng thái "Đang đọc nội dung CV" lên màn hình, sau đó gọi **Amazon Textract** đọc toàn bộ văn bản từ tệp PDF nhiều trang trong vùng cách ly.
3. **Che thông tin cá nhân và lưu tạm văn bản lớn:** Sau khi đọc xong, hệ thống xóa/che các thông tin định danh cá nhân (tên, email, số điện thoại, địa chỉ, đường dẫn hồ sơ) rồi lưu bản văn bản sạch lên **Amazon S3** để tránh giới hạn dung lượng truyền giữa các bước.
4. **Kiểm tra chất lượng chữ đọc được:**
   - Nếu độ tin cậy nhận diện chữ dưới 80% hoặc nội dung quá ngắn (dưới 200 ký tự, ví dụ ảnh scan mờ hoặc tệp lỗi), hồ sơ được chuyển sang nhánh **chờ nhân sự đánh giá thủ công**, đồng thời báo ngay cho người dùng trên màn hình.
   - Nếu đạt chất lượng, hồ sơ chuyển sang trạng thái "Đang chấm điểm bằng AI".
5. **Chấm điểm bằng AI tạo sinh:** Hệ thống gửi văn bản CV đã che thông tin cá nhân cùng yêu cầu tin tuyển dụng (đã tách khung để chống gian lận cài lệnh) sang **Amazon Bedrock** (mô hình **Anthropic Claude Haiku 4.5**). AI trả về kết quả chấm điểm chi tiết theo thang 100 điểm, điểm mạnh, điểm còn thiếu, tóm tắt nhận xét và câu hỏi phỏng vấn gợi ý. Nếu kết quả sai định dạng, hệ thống tự yêu cầu AI sửa 1 lần; nếu vẫn không đạt sẽ chuyển sang nhánh chấm tay.
6. **Lưu kết quả và xếp hạng:** Điểm số, mức độ phù hợp, phiên bản đánh giá và thông số vận hành được lưu vào **Amazon DynamoDB** để sắp xếp bảng xếp hạng ứng viên theo thời gian thực.
7. **Đẩy kết quả tức thì và gửi email:** Hệ thống gửi kết quả ngay lên trình duyệt của ứng viên và nhà tuyển dụng (phần câu hỏi phỏng vấn gợi ý được ẩn với phía ứng viên để bảo mật). Sau đó **Amazon SES** gửi email thông báo tự động. Trong chế độ thử nghiệm giới hạn địa chỉ email nhận, nếu email chưa được xác thực thì hệ thống ghi nhật ký bỏ qua để không làm gián đoạn quá trình chấm điểm.

### 4. Các luồng hỗ trợ ứng viên, nhà tuyển dụng và thông báo

1. **Trợ lý AI cải thiện CV cho ứng viên:** Ứng viên có thể yêu cầu nhận xét CV tổng quát, đo độ khớp với một tin tuyển dụng hoặc gợi ý viết lại theo vị trí mục tiêu. Yêu cầu được đưa vào hàng đợi riêng để xử lý nền, lưu thành nhiều phiên bản CV khác nhau và báo kết quả trực tiếp trên màn hình khi xong.
2. **Đánh giá của nhà tuyển dụng và Kho tài năng:** Trên màn hình đối chiếu 3 cột, nhà tuyển dụng xem song song CV gốc, kết quả phân tích của AI và ghi chú nội bộ. Họ có thể chấm điểm thủ công (kèm lịch sử lưu vết không thể xóa), yêu cầu chấm lại tối đa 3 lần mỗi giờ cho mỗi hồ sơ (dùng lại văn bản sạch đã có để tiết kiệm chi phí), xem thống kê kỹ năng ứng viên thường thiếu và tìm lại các ứng viên cũ đã đồng ý lưu trong Kho tài năng.
3. **Thông báo tập trung:** Mọi sự kiện quan trọng (có đơn mới, chấm điểm xong, mời phỏng vấn, thay đổi trạng thái hoặc cảnh báo sự cố) được dồn về một hàng đợi thông báo chung để lưu vào mục thông báo trên website, tôn trọng tùy chọn nhận tin của người dùng, báo tức thì qua kết nối thời gian thực và gửi email.

### 5. Quyền riêng tư dữ liệu và giám sát vận hành

1. **Yêu cầu tải hoặc xóa dữ liệu cá nhân:** Ứng viên có thể xuất toàn bộ dữ liệu cá nhân của mình ra tệp để kiểm tra, rút lại sự đồng ý hoặc gửi yêu cầu xóa tài khoản. Sau khi Quản trị viên phê duyệt, một hàm xử lý riêng biệt (duy nhất hàm này có quyền xóa tệp và khóa tài khoản) sẽ xóa vĩnh viễn mọi tệp CV cùng các phiên bản cũ trên S3, thay toàn bộ thông tin cá nhân trong cơ sở dữ liệu thành dữ liệu ẩn danh, đăng xuất mọi thiết bị và vô hiệu hóa tài khoản đăng nhập.
2. **Giám sát và xử lý sự cố:** Bảng theo dõi trên **Amazon CloudWatch** hiển thị lưu lượng truy cập, tốc độ phản hồi, số lỗi, tình trạng ứ đọng của các hàng đợi và tiến độ luồng AI. Khi có cảnh báo bất thường, **Amazon SNS** gửi email ngay cho người phụ trách và đẩy cảnh báo vào trang Quản trị viên. Quản trị viên có thể kiểm tra chi tiết và gửi xử lý lại các hồ sơ bị lỗi ngay trên giao diện web.

---

## Thông tin bổ sung (Additional - Optional)

### Kết quả kiểm thử và lưu ý nghiệm thu

- **Kiểm thử tự động nội bộ (15/12/2026):**
  - Kiểm thử chức năng xử lý phía máy chủ: **135/135 đạt**.
  - Mức độ bao phủ kiểm thử ở các phần quan trọng: che thông tin cá nhân **91,67%**, kết nối chấm điểm AI **97,27%**, kiểm tra cấu trúc kết quả AI **100%**, khung hướng dẫn AI **86,54%**, chặn xử lý trùng **93,23%**, lưu kết quả **85,19%**.
  - Đóng gói giao diện web: **thành công** (734 thành phần; có cảnh báo kích thước tệp chính hơi lớn, 516,14 KB so với mức khuyến nghị 500 KB, ghi nhận để tối ưu ở bản sau).
  - Kiểm tra cấu hình hạ tầng tự động: **9/9 đạt**; cấu hình tường lửa khi bật thử: **2/2 đạt**.
  - Kiểm thử tích hợp luồng xử lý mô phỏng: **5/5 đạt**; kiểm thử phòng vệ bảo mật: **27/27 đạt**.
  - Mô phỏng 50 CV nộp cùng lúc trong môi trường nội bộ: **50/50 thành công**, không rơi hay lỗi hồ sơ nào (chỉ phản ánh logic xử lý, không đại diện tốc độ mạng thực tế trên AWS).
  - Kiểm tra nhanh các đường dẫn công khai sau khi triển khai ngày 15/12/2026: trang kiểm tra sức khỏe hoạt động bình thường, danh sách trả về 38 việc làm đang mở.
- **Rà soát bảo mật nhanh:** Không phát hiện mật khẩu hay khóa bí mật ghi cứng trong mã nguồn; ghi nhận một vài thư viện phụ trợ có cảnh báo phiên bản cũ để nâng cấp ở phiên bản kế tiếp.
- **Bộ dữ liệu mẫu an toàn (100% giả lập, không chứa thông tin cá nhân thật, mọi tệp PDF đều hợp lệ và dưới 5 MB):**
  - **20 CV PDF kiểm thử:** 6 CV rất phù hợp (Backend Node.js, Frontend React, Data Engineer, DevOps AWS, Fullstack TypeScript, Backend Fintech), 5 CV tiềm năng hoặc thiếu kỹ năng chuyển tiếp, 3 CV trái ngành (Kinh doanh, Nhân sự, Thiết kế đồ họa), 1 CV chứa nhiều thông tin nhạy cảm giả lập để kiểm tra che thông tin, 1 CV ít chữ/mờ để kiểm tra nhánh chấm tay, 1 CV cố tình cài lệnh gian lận AI, 1 CV kịch bản rút đơn, 1 CV Cloud Architect kiểm tra Kho tài năng và 1 CV 2 trang kiểm tra đọc nhiều trang.
  - **35 tin tuyển dụng và 35 mã công ty giả lập**, cùng 3 tin tuyển dụng chuẩn dùng tỷ trọng mặc định 40% / 30% / 15% / 15%.
- **Ghi chú về các hạng mục được miễn trong Giai đoạn 5 (15/12/2026):** Chủ dự án thống nhất miễn chạy lại kiểm thử tự động toàn trình có đăng nhập trên AWS thật, miễn buổi demo 3 lượt trực tiếp trong Giai đoạn 5, và không bắn tải 50 CV thật lên AWS để tránh tốn chi phí đọc chữ và AI ngoài dự kiến. Các mục được miễn này **không** được tính là đã vượt qua kiểm thử; kết quả chạy thật trên AWS gần nhất là ở các đợt nghiệm thu ngày 10/11, 27/11 và 02/12/2026.

### Bài học kinh nghiệm thực tế

1. **Cách đóng gói dữ liệu khi chuyển qua EventBridge Pipes:** Dữ liệu đi từ hàng đợi qua bộ kết nối trung gian tới luồng điều phối được gói dưới dạng danh sách, nên cần xử lý cẩn thận ở bước bắt lỗi đầu tiên để tránh lỗi tham chiếu dữ liệu.
2. **Độ dài câu trả lời AI tiếng Việt:** Văn bản tiếng Việt có dấu tốn nhiều dung lượng token hơn tiếng Anh, từng khiến câu trả lời AI bị cắt ngang giữa chừng. Giải pháp là tăng giới hạn đầu ra lên 4.096 token và hướng dẫn AI viết súc tích ngay trong chỉ thị gốc.
3. **Giới hạn tham số của mô hình Claude 4.5:** Phiên bản này không cho phép đặt đồng thời hai tham số kiểm soát độ sáng tạo cùng lúc, nên chỉ giữ lại một mức cố định (0,1) để kết quả ổn định và khách quan.
4. **Giới hạn số lượng tài nguyên trong một nhóm triển khai AWS:** Mỗi nhóm triển khai AWS CloudFormation giới hạn 500 thành phần. Đội ngũ đã tách phần cấu hình thời gian lưu nhật ký sang nhóm giám sát và gộp các đường dẫn cùng loại để giữ nhóm API nằm dưới ngưỡng an toàn (487 thành phần).
5. **Chế độ giới hạn email thử nghiệm:** Khi dùng **Amazon SES** ở chế độ thử nghiệm, chỉ gửi được cho email đã xác thực trước. Thiết kế bỏ qua nhẹ nhàng kèm ghi nhật ký giúp luồng chấm điểm không bị sập khi gặp địa chỉ email chưa xác thực.
6. **Tách riêng ô đồng ý Kho tài năng:** Thêm ô đánh dấu độc lập, không bắt buộc cho việc lưu hồ sơ vào Kho tài năng để tránh lỗi bị từ chối khi nhà tuyển dụng lưu ứng viên.

### Quản trị rủi ro chính

| Rủi ro tiềm ẩn | Mức ảnh hưởng | Khả năng xảy ra | Biện pháp phòng ngừa | Phương án dự phòng |
| :--- | :---: | :---: | :--- | :--- |
| Chưa được cấp quyền dùng mô hình AI ở vùng chọn | Cao | Trung bình | Kiểm tra và xin quyền sử dụng sớm tại vùng Bắc Virginia (`us-east-1`). | Chuẩn bị câu lệnh linh hoạt để có thể đổi sang mô hình khác nếu cần. |
| Giới hạn gửi email thử nghiệm trên AWS SES | Trung bình | Cao | Xác thực trước các email dùng cho kiểm thử và trình diễn. | Bỏ qua việc gửi email mà không làm gián đoạn luồng chấm điểm; ghi lại nhật ký để kiểm tra. |
| Tệp CV lỗi, bản scan mờ hoặc quá ít chữ | Trung bình | Trung bình | Chỉ nhận tệp PDF tối đa 5 MB; tự kiểm tra độ tin cậy chữ đọc được và độ dài nội dung. | Chuyển hồ sơ sang nhánh chờ nhân sự chấm tay hoặc tách lỗi vào hàng đợi riêng để xem lại. |
| Cố tình chèn lệnh gian lận trong nội dung CV | Trung bình | Thấp | Đóng khung nội dung CV tách biệt khỏi chỉ thị chấm điểm; tự kiểm tra cấu trúc kết quả và chạy 27 bài kiểm thử bảo mật. | Bỏ qua chỉ thị gian lận, hạ điểm phần trình bày về 0 và báo cảnh báo cho nhân sự. |
| Phát sinh chi phí đám mây ngoài dự kiến | Trung bình | Thấp | Đặt cảnh báo ngân sách 10 USD/tháng, giới hạn chấm lại 3 lần/giờ/hồ sơ, tái sử dụng văn bản sạch, tự xóa nhật ký sau 14 ngày, tự xóa CV sau 90 ngày và tắt tường lửa ở môi trường thử nghiệm. | Gỡ bỏ toàn bộ hạ tầng sau khi kết thúc thử nghiệm để đưa chi phí về 0 USD. |

---

## Vai trò của các dịch vụ AWS (AWS Service Responsibilities)

| Dịch vụ AWS | Nhóm chức năng | Vai trò trong hệ thống Cloud Job |
| :--- | :--- | :--- |
| **Amazon Cognito** | Tài khoản và phân quyền | Quản lý đăng ký, đăng nhập cho 3 vai trò chính (Ứng viên, Nhà tuyển dụng, Quản trị viên — có tách cấp quyền nội bộ) kèm lưu thông tin công ty và trạng thái tài khoản. |
| **AWS WAF v2** | Tường lửa bảo vệ | Bảo vệ cổng API trước các kiểu tấn công web phổ biến, địa chỉ IP độc hại và chặn truy cập dồn dập (tối đa 2.000 lượt/5 phút). Có công tắc bật/tắt; mặc định tắt ở môi trường thử nghiệm. |
| **AWS KMS** | Mã hóa dữ liệu | Quản lý khóa mã hóa riêng (tự động xoay vòng khóa định kỳ) để bảo vệ dữ liệu lưu tại kho tệp S3, cơ sở dữ liệu DynamoDB, hàng đợi SQS và kho cấu hình bí mật. |
| **Amazon S3** | Lưu trữ tệp | Lưu cách ly các tệp CV PDF (chặn hoàn toàn truy cập công khai, mã hóa, lưu phiên bản, tự dọn tệp lỗi sau 1 ngày và CV đã xử lý sau 90 ngày) và lưu nhật ký kiểm toán 90 ngày. |
| **Amazon GuardDuty** | Quét mã độc | Tự động kiểm tra virus/mã độc đối với mọi tệp CV mới tải lên vùng cách ly trước khi cho phép bước AI chạy tiếp. |
| **Amazon DynamoDB** | Cơ sở dữ liệu | Lưu toàn bộ thông tin công ty, tin tuyển dụng, hồ sơ, đơn ứng tuyển, kết quả chấm điểm AI, khóa chống trùng lặp, phiên kết nối thời gian thực, lịch sử thao tác và thông báo; tự co giãn theo lượt dùng và tự dọn bản ghi tạm hết hạn. |
| **Amazon SQS (và hàng đợi lỗi)** | Hàng đợi trung gian | Gồm 3 cặp hàng đợi độc lập (hàng đợi chính + kho giữ lỗi 14 ngày sau 3 lần thử lại): hàng đợi sàng lọc CV, hàng đợi trợ lý AI cải thiện CV và hàng đợi thông báo tập trung. |
| **AWS Secrets Manager** | Lưu cấu hình bí mật | Cất giữ an toàn các thông tin cấu hình nhạy cảm của hệ thống dưới dạng mã hóa. |
| **Amazon EventBridge** | Chuyển tiếp sự kiện | Lọc các thông báo quét tệp sạch từ GuardDuty để đẩy vào hàng đợi sàng lọc CV. |
| **EventBridge Pipes** | Kết nối tự động | Lấy từng hồ sơ sạch từ hàng đợi SQS và tự động khởi chạy luồng xử lý AI trên Step Functions. |
| **AWS Step Functions** | Điều phối luồng AI | Sắp xếp tuần tự các bước: kiểm tra trùng lặp, đọc PDF, che thông tin cá nhân, kiểm tra chất lượng chữ, chấm điểm AI, lưu kết quả, đẩy thông báo tức thì và gửi email; tự thử lại khi gặp nghẽn và rẽ sang chấm tay khi cần. |
| **Amazon Textract** | Đọc chữ từ tài liệu | Tự động nhận diện và trích xuất văn bản từ các tệp CV PDF nhiều trang mà không cần người nhập lại. |
| **Amazon Bedrock** | Trí tuệ nhân tạo | Vận hành mô hình Anthropic Claude Haiku 4.5 để chấm điểm CV theo thang 100 điểm, gợi ý câu hỏi phỏng vấn, tìm lại ứng viên phù hợp và hỗ trợ ứng viên tối ưu CV. |
| **Amazon API Gateway** | Cổng API và kết nối tức thì | Cung cấp cổng API nghiệp vụ (kiểm tra đăng nhập và giới hạn tốc độ gọi) và kênh kết nối hai chiều để đẩy kết quả chấm điểm trực tiếp lên trình duyệt người dùng. |
| **Amazon CloudFront** | Mạng phân phối nội dung | Đặt phía trước cổng API để đảm bảo kết nối an toàn HTTPS và lưu tạm 30 giây cho các danh sách công khai nhằm tải nhanh hơn. |
| **AWS Lambda** | Tính toán không máy chủ | Chạy toàn bộ nghiệp vụ phía sau mà không cần quản lý máy chủ: xử lý tài khoản, tin tuyển dụng, công ty, nộp đơn, đọc/chấm CV, trợ lý AI, thông báo, xóa dữ liệu cá nhân, quản trị và giám sát. Tổng cộng 25 hàm ứng dụng (31 hàm nếu tính thêm các hàm hỗ trợ triển khai hạ tầng). |
| **Amazon SES** | Gửi email | Tự động gửi email thông báo kết quả sàng lọc, thư mời ứng tuyển từ Kho tài năng, mã xác thực và các thông báo hệ thống. |
| **Amazon CloudWatch** | Giám sát và nhật ký | Gom nhật ký hoạt động (lưu 14 ngày), hiển thị bảng theo dõi lưu lượng/tốc độ/số lỗi và phát cảnh báo khi có sự cố hoặc hồ sơ bị kẹt. |
| **Amazon SNS** | Chuyển tiếp cảnh báo | Nhận tín hiệu từ các cảnh báo CloudWatch để gửi email cho người vận hành và đưa cảnh báo vào trang Quản trị viên. |
| **AWS CloudTrail** | Nhật ký kiểm toán | Ghi lại lịch sử các thao tác quản trị trên tài khoản AWS để phục vụ tra soát an ninh (lưu 90 ngày). |
| **AWS X-Ray** | Truy vết luồng xử lý | Hỗ trợ theo dõi thời gian và lỗi của từng bước bên trong luồng AI Step Functions. |
| **AWS Amplify Hosting** | Lưu trữ giao diện web | Tự động đóng gói, triển khai giao diện web mỗi khi cập nhật mã nguồn và gắn sẵn các thiết lập bảo vệ trình duyệt cơ bản. |
| **AWS Budgets & Cost Explorer** | Quản lý chi phí | Theo dõi ngân sách tháng (đặt cảnh báo 10 USD/tháng ở mức 50% và 80%) và cung cấp dữ liệu chi phí cho trang quản trị. |
| **Amazon A2I (mức đề xuất)** | Duyệt thủ công | Nêu trong đề xuất ban đầu như phương án dự phòng; khi triển khai thực tế được thay bằng nhánh chờ chấm tay ngay trong Step Functions và màn hình đối chiếu 3 cột để không tốn phí vận hành dịch vụ phụ. |

---

## Chi phí (Cost)

### 1. Dự toán từ AWS Pricing Calculator (lập ngày 30/10/2026)

Nhóm đã ước tính chi phí trên công cụ chính thức **AWS Pricing Calculator** theo hai kịch bản thực tế (chi phí khởi tạo ban đầu đều là **0 USD**):

- **Kịch bản Demo / Thực hành:** 5 tin tuyển dụng, **100 CV mỗi tháng** (trung bình 2 trang/CV, tổng 200 trang đọc chữ), 2.500 lượt gọi API, 5 phiên kết nối thời gian thực mỗi ngày, 150 email, quét virus 1 GB, lưu trữ 0,5 GB, tắt tường lửa WAF.
- **Kịch bản Doanh nghiệp vừa (SMB):** 50 tin tuyển dụng, **2.000 CV mỗi tháng** (4.000 trang đọc chữ), 50.000 lượt gọi API, 55 phiên kết nối mỗi ngày (10.000 thông điệp), 3.000 email, quét virus 4 GB, lưu trữ 5 GB, bật tường lửa WAF.
- *Lưu ý vùng giá và giả định AI:* Bảng tính Calculator được xuất ở vùng giá Ohio (`us-east-2`), còn hạ tầng thử nghiệm thực tế đặt tại Bắc Virginia (`us-east-1`). Cả hai kịch bản dùng chung một mức công suất giả định cho AI Bedrock (1 yêu cầu/phút, 1 giờ/ngày, 2.500 token đầu vào và 800 token đầu ra mỗi hồ sơ) nên chi phí AI đều ở mức 11,70 USD/tháng.

| Dịch vụ AWS | Demo (100 CV/tháng) | Doanh nghiệp vừa (2.000 CV/tháng) | Giải thích dễ hiểu |
| :--- | :---: | :---: | :--- |
| Amazon Bedrock (Claude Haiku 4.5) | $11.70 | $11.70 | Chi phí suy luận AI (cùng giả định công suất ở 2 bản tính). |
| Amazon Textract | $0.30 | $6.00 | Đọc chữ từ 200 trang (Demo) so với 4.000 trang (SMB). |
| AWS Amplify Hosting | $1.27 | $2.87 | Đóng gói, lưu trữ và băng thông tải giao diện web. |
| Amazon CloudWatch | $1.31 | $2.82 | Lưu nhật ký hệ thống (2 GB Demo / 5 GB SMB) và cảnh báo. |
| AWS Step Functions | $1.90 | $0.30 | Theo số liệu trực tiếp từ hai bản xuất AWS Pricing Calculator. |
| Amazon DynamoDB | $0.50 | $1.25 | Cơ sở dữ liệu trả theo lượt đọc/ghi và dung lượng lưu. |
| AWS KMS | $1.06 | $1.15 | 1 khóa mã hóa riêng (1,00 USD cố định/tháng) và phí sử dụng khóa. |
| Amazon GuardDuty | $0.11 | $0.79 | Phí quét mã độc cho 1 GB (Demo) và 4 GB (SMB) tệp CV. |
| AWS Secrets Manager | $0.40 | $0.40 | Lưu giữ 1 bộ cấu hình bí mật. |
| Amazon SES | $0.01 | $0.30 | Gửi 150 email (Demo) và 3.000 email (SMB). |
| Amazon S3 | $0.04 | $0.23 | Lưu trữ 0,5 GB (Demo) và 5 GB (SMB), tự xóa CV sau 90 ngày. |
| Amazon API Gateway | $0.01 | $0.19 | Lượt gọi API nghiệp vụ và thông điệp cập nhật tức thì. |
| AWS WAF | $0.00 | $0.03 | Tắt ở bản Demo; bật ở bản SMB cho 50.000 lượt truy cập. |
| Amazon SQS | $0.00 | $0.02 | Nằm trong mức miễn phí 1 triệu yêu cầu hàng đợi/tháng. |
| Amazon EventBridge | $0.00 | $0.02 | Chuyển tiếp sự kiện quét tệp sạch và nối sang luồng AI. |
| Amazon Cognito | $0.01 | $0.01 | Gần như miễn phí do dưới mức 50.000 người dùng/tháng. |
| AWS Lambda | $0.00 | $0.00 | Nằm trọn trong gói miễn phí hàng tháng của AWS. |
| Amazon CloudFront | $0.00 | $0.00 | Nằm trọn trong gói miễn phí truyền tải dữ liệu hàng tháng. |
| Truyền dữ liệu nội bộ, CloudTrail, IAM, A2I | $0.00 | $0.00 | Miễn phí theo chính sách chuẩn; không dùng dịch vụ A2I thu phí ngoài. |
| **Tổng chi phí hàng tháng** | **$18.63 / tháng** | **$28.08 / tháng** | **Trả trước: $0.00; Cả năm: $223.56 (Demo) / $336.96 (SMB)** |

*(Lưu ý: cộng từng dòng làm tròn 2 chữ số thập phân ở bản Demo ra $18.62, chênh $0.01 do cách làm tròn nội bộ của AWS Pricing Calculator; bản SMB cộng khớp chính xác $28.08.)*

### 2. Chi phí trên mỗi hồ sơ và so sánh với cách làm cũ

- **Chi phí trung bình 1 CV (kịch bản 2.000 CV/tháng):** 28,08 USD chia cho 2.000 CV bằng khoảng **0,014 USD/CV** (tương đương **~350 VNĐ/hồ sơ** theo tỷ giá tham chiếu 25.400 VNĐ/USD).
  - Cơ cấu chi phí: AI chấm điểm chiếm khoảng 42%, đọc chữ từ PDF 21%, giám sát và lưu trữ web 20%, cơ sở dữ liệu và mã hóa 10%, bảo mật/API/email 7%.
  - So với việc nhân sự đọc tay (mỗi CV mất 5–10 phút, ước tính 15.000 – 30.000 VNĐ tiền công), hệ thống giúp **tiết kiệm hơn 98% chi phí sàng lọc bước đầu**.
- **So với kiến trúc có dựng mạng riêng truyền thống** *(tính theo đơn giá công bố chính thức của AWS tại vùng `us-east-1` và `us-east-2`, giả định 730 giờ/tháng, chưa tính phí địa chỉ IPv4 công khai $0,005/giờ và phí xử lý dữ liệu theo GB)*:
  - **Cổng chuyển tiếp mạng (1 NAT Gateway):** $0,045/giờ × 730 giờ = **$32,85/tháng** (chưa gồm phí xử lý dữ liệu $0,045/GB).
  - **Điểm kết nối riêng (AWS PrivateLink / Interface Endpoint):** $0,01/giờ trên mỗi vùng sẵn sàng (AZ) × 730 giờ = **$7,30/điểm/AZ/tháng** (chưa gồm phí xử lý dữ liệu $0,01/GB). Với **8 dịch vụ** cần kết nối riêng (SQS, Textract, Bedrock Runtime, Step Functions, Secrets Manager, CloudWatch Logs, SES, KMS; riêng S3 và DynamoDB có điểm kết nối miễn phí): **$58,40/tháng** cho 1 AZ hoặc **$116,80/tháng** cho 2 AZ.
  - **Tổng chi phí mạng cố định bị loại bỏ:** **$91,25/tháng** ($1.095/năm) với 1 AZ, hoặc **$149,65/tháng** ($1.795,80/năm) với 2 AZ ngay cả khi không có hồ sơ nào — trong khi kiến trúc hiện tại có chi phí mạng cố định bằng **$0,00/tháng**.
  - *(Nguồn đơn giá: bảng giá chính thức Amazon VPC — NAT Gateway tại https://aws.amazon.com/vpc/pricing/ và AWS PrivateLink tại https://aws.amazon.com/privatelink/pricing/.)*
