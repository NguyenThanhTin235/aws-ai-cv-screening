# 03. Kiến trúc và luồng dữ liệu

## Nguyên tắc thiết kế

Kiến trúc CDK hiện tại là Pure Serverless v12.0: không gắn VPC vào các Lambda ứng dụng đã hậu kiểm trên dev và không có NAT Gateway ở Region đó. Đây không có nghĩa toàn bộ workload miễn phí. Mỗi dịch vụ vẫn có pricing riêng; xem [báo cáo chi phí](../cost/actual-vs-estimated-cost-report.md).

CDK khởi tạo năm stack có dependency:

| Stack | Trách nhiệm chính |
|---|---|
| `cv-portal-{stage}-storage-and-queue` | S3 Quarantine, DynamoDB, SQS, DLQ và KMS. |
| `cv-portal-{stage}-auth-and-edge` | Cognito, nhóm/quyền xác thực và cấu hình WAF nếu được bật. |
| `cv-portal-{stage}-ai-pipeline` | Step Functions, Textract/Bedrock integration, SQS processing và WebSocket. |
| `cv-portal-{stage}-compute-and-api` | Lambda API, API Gateway REST, CloudFront distribution cho API và các endpoint vận hành. |
| `cv-portal-{stage}-observability` | CloudWatch dashboard, alarms và tài nguyên giám sát. |

Frontend website hosting qua Amplify được quản lý riêng; nó không phải một trong năm CDK stacks trên. CloudFront output của `compute-and-api` là edge distribution trước API, không mặc nhiên là hosting frontend.

## Luồng xử lý sáu bước

```mermaid
flowchart TD
    A["1. Candidate: yêu cầu presigned URL"] --> B["2. Tải PDF vào S3 Quarantine"]
    B --> C["GuardDuty kiểm tra malware"]
    C -->|"Sạch theo rule"| D["3. Sự kiện qua SQS"]
    C -->|"Có phát hiện hoặc lỗi"| X["Cách ly, ghi trạng thái và xử lý theo policy"]
    D --> E["Idempotency lock trong DynamoDB"]
    E --> F["4. Step Functions điều phối OCR"]
    F --> G["Textract Sync hoặc Async"]
    G --> H["PII redaction trước khi gọi model"]
    H --> I["5. Bedrock rubric, prompt cô lập cv_text và JSON validation"]
    I -->|"Thành công"| J["6. Lưu kết quả và audit trong DynamoDB"]
    I -->|"Lỗi có thể retry"| R["Retry với backoff"]
    R --> I
    I -->|"Cần người rà soát"| M["Manual review / A2I fallback theo cấu hình"]
    M --> J
    J --> K["WebSocket cập nhật trạng thái"]
    J --> L["SES notification nếu được cấu hình"]
```

Các rule EventBridge, trạng thái malware và lỗi OCR/AI phải được kiểm chứng trên chính môi trường triển khai. Unit/in-memory tests không chứng minh được trạng thái dịch vụ AWS live.

## Bảo mật, tenant isolation và quyền riêng tư

- Cognito phát hành danh tính/token; backend xác thực token và áp dụng RBAC. `company_id` được dùng để giới hạn dữ liệu giữa các công ty.
- S3 Quarantine chặn truy cập công khai. Client tải trực tiếp qua presigned URL có thời hạn; backend kiểm tra loại/kích thước tệp và quyền truy cập.
- Idempotency dựa trên khóa điều kiện trong DynamoDB để hạn chế xử lý trùng. Dữ liệu ứng dụng dùng single-table design; TTL `expire_at` được bật cho các bản ghi có thời hạn.
- CV được khử PII trước khi đưa vào prompt. Nội dung không tin cậy được cô lập trong XML `<cv_text>` và escape để hạn chế prompt injection; chấm điểm không thay thế quyết định của Recruiter.
- DSR Anonymization và audit trail hỗ trợ quy trình quyền riêng tư; thao tác xóa/ẩn danh cần kiểm tra quyền và hậu quả trước khi áp dụng.
- WAF mặc định không bật ở dev. Code bật WAF khi `ENABLE_WAF=true` hoặc `STAGE=prod`; không bật WAF trong dev nếu chưa đánh giá chi phí và yêu cầu.

## FinOps và vận hành

- Lifecycle hiện tại giữ S3 Standard, xóa `quarantine/error/` sau 1 ngày và `verified/` sau 90 ngày. Không chuyển Standard-IA sau 30 ngày vì PDF CV trong workload dưới 128 KB.
- Application Lambda log groups được cấu hình retention 14 ngày. Hậu kiểm Phase 5 ghi riêng tám log groups của CDK custom-resource handlers vì retention của chúng khác.
- SQS/DLQ, Step Functions retry và CloudWatch alarms hỗ trợ phát hiện/xử lý lỗi; cần kiểm tra dashboard/logs theo môi trường.
- Không suy luận chi phí riêng của ứng dụng từ Cost Explorer account-wide hiện tại; hiện chưa có active cost allocation tags cho workload.

## AWS Well-Architected

Khi đánh giá kiến trúc, ghi nhận bằng chứng và trade-off theo sáu trụ cột: Operational Excellence, Security, Reliability, Performance Efficiency, Cost Optimization và Sustainability. Không đánh dấu đạt chỉ dựa trên việc có tên dịch vụ trong sơ đồ; cần liên kết mỗi nhận định với cấu hình hoặc kiểm thử.

## Ảnh tham khảo

![S3 Quarantine chặn truy cập công khai](images/aws-s3-quarantine-block-public-access.png)

![GuardDuty Malware Protection for S3](images/aws-s3-guardduty-malware-plan.png)

![Cognito User Pool](images/aws-cognito-user-pool.png)
