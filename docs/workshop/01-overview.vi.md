# 01. Tổng quan Workshop

## Mục tiêu

Workshop hướng dẫn xây dựng và vận hành một cổng tuyển dụng có hỗ trợ AI để tiếp nhận hồ sơ PDF, trích xuất nội dung, che thông tin định danh và hỗ trợ nhà tuyển dụng đánh giá mức độ phù hợp giữa CV với mô tả công việc. Hệ thống được triển khai theo hướng serverless trên AWS; việc chấm điểm AI hỗ trợ quyết định, không thay thế đánh giá của con người.

Sau Workshop, người học có thể:

- Đọc sơ đồ kiến trúc và giải thích vai trò của các dịch vụ AWS trong luồng xử lý CV.
- Triển khai năm CDK stacks ở môi trường dev, kiểm tra log/metric và dọn dẹp tài nguyên.
- Thực hành với bộ CV giả lập, kiểm tra luồng nghiệp vụ và phân quyền.
- Trình bày các giới hạn kiểm thử, chi phí và bảo mật một cách có căn cứ.

## Bài toán

Quy trình sàng lọc thủ công thường tốn thời gian, khó áp dụng tiêu chí nhất quán và có thể làm lộ dữ liệu cá nhân. AI CV Screening Portal cung cấp quy trình xử lý có kiểm soát: hồ sơ được đưa vào vùng cách ly, kiểm tra định dạng và malware, trích xuất văn bản, khử PII, sau đó chấm theo rubric có cấu trúc. Recruiter xem giải trình và quyết định nghiệp vụ; hệ thống lưu vết thao tác và hỗ trợ quyền riêng tư.

## Người dùng

| Vai trò | Nhiệm vụ chính |
|---|---|
| Candidate | Quản lý hồ sơ và consent, nộp CV PDF, theo dõi kết quả, rút đơn hoặc gửi yêu cầu quyền riêng tư. |
| Recruiter / HR Team | Quản lý công việc tuyển dụng, xem ứng viên trong phạm vi công ty, rà soát kết quả, xử lý hồ sơ cần review thủ công và quản lý Talent Pool khi có consent. |
| Administrator | Giám sát hệ thống, quản lý phân quyền, kiểm duyệt, theo dõi DLQ và xử lý yêu cầu DSR theo quyền được cấp. |

## Luồng xử lý CV sáu bước

1. Ứng dụng yêu cầu API cấp presigned URL có thời hạn; CV được tải trực tiếp vào S3 Quarantine.
2. GuardDuty Malware Protection kiểm tra đối tượng. Sự kiện/quyết định sạch mới được chuyển tiếp theo cấu hình sang hàng đợi xử lý.
3. SQS tiếp nhận sự kiện; cơ chế idempotency ngăn cùng một hồ sơ bị xử lý lặp ngoài ý muốn.
4. Step Functions điều phối Textract đồng bộ hoặc bất đồng bộ theo loại/tính chất tài liệu; văn bản OCR được đưa qua bước khử PII.
5. Bedrock Claude Haiku 4.5 đánh giá nội dung đã khử định danh theo rubric JSON. Retry và nhánh manual-review/A2I fallback được dùng theo cấu hình pipeline khi gặp lỗi hoặc đầu vào không đạt điều kiện.
6. Kết quả và audit metadata được lưu trong DynamoDB; trạng thái được gửi qua WebSocket và thông báo có thể được phát qua SES theo cấu hình.

Các dải điểm trong test plan là kỳ vọng kiểm thử, không phải kết quả chấm live cho mọi CV. Xem [Test plan v2.0](../software/06-test-plan.md) và [báo cáo bằng chứng Phase 5](phase5-evidence-report.md).

## Khả năng chính

- Cognito authentication, RBAC và cô lập tenant theo `company_id`.
- S3 Quarantine, kiểm tra malware, giới hạn loại/kích thước PDF và lifecycle.
- Pipeline AI có idempotency, xử lý tài liệu nhiều trang, khử PII, rubric scoring và xử lý lỗi.
- Cập nhật trạng thái qua WebSocket, review thủ công, audit trail và DSR anonymization.
- Dashboard, CloudWatch Logs/Metrics/Alarms và SQS DLQ.

## Chi phí và phạm vi

Workshop đặt mục tiêu chi phí thấp, nhưng Cost Explorer hiện có dữ liệu account-wide, không có Cost Allocation Tags active và không thể chứng minh riêng workload `cv-portal` dưới 2 USD/tháng. Không chạy k6 50 CV qua Textract/Bedrock; giữ S3 Standard rồi xóa `verified/` sau 90 ngày vì PDF CV nhỏ hơn 128 KB. Đọc [dự toán chi phí](../cost/cost-estimation.md) và [đối chiếu chi phí thực tế/dự toán](../cost/actual-vs-estimated-cost-report.md) trước khi triển khai.

> [!NOTE]
> Trong Phase 5, local regression và CDK deploy dev đã được kiểm chứng. Chủ dự án miễn authenticated live E2E và demo Website ba lượt; đây là waiver, không phải kết quả PASS live. Hướng dẫn demo trong phần 07 là kịch bản để thực hiện sau, không phải bằng chứng video đã có.

## Tài liệu trong bộ Lab Guide

1. [Tổng quan](01-overview.vi.md)
2. [Điều kiện tiên quyết](02-prerequisites.vi.md)
3. [Kiến trúc](03-architecture.vi.md)
4. [Triển khai](04-deployment.vi.md)
5. [Kiểm thử](05-testing.vi.md)
6. [Dọn dẹp](06-cleanup.vi.md)
7. [Kịch bản demo và xử lý sự cố](07-demo.vi.md)
