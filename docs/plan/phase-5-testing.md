# Phase 5 — Kiểm thử, Sửa lỗi & Tối ưu

> **Thời gian:** 14/12 – 20/12 · **Mốc kế hoạch:** M5 – Feature Freeze (20/12)
> **Cập nhật bằng chứng:** 15/12/2026.
> **Trạng thái:** Local quality gate và CDK deploy dev đã hoàn tất. Chủ dự án miễn authenticated live E2E và demo Website ba lượt; đây là waiver, không phải kết quả kiểm thử PASS. Tag `v1.0.0` chờ xác nhận riêng của người dùng.

## Mục tiêu và phạm vi

Hoàn thiện local regression, kiểm chứng hạ tầng dev, lưu các kết quả FinOps và chuẩn bị nghiệm thu M5 cho AI CV Screening Portal. Các kết quả local, AWS read-only smoke test và các hạng mục live/UI được miễn thực hiện được phân biệt rõ; không suy diễn live scoring, SLA hoặc Website demo từ test mô phỏng.

## 1. Kiểm thử chức năng và pipeline

- [x] Cập nhật `docs/software/06-test-plan.md` lên phiên bản 2.0 với ma trận Actor, inventory 20 CV PDF và phân biệt test local với live.
- [x] Backend regression: 135/135 PASS; workflow integration: 5/5 PASS; security defense: 27/27 PASS.
- [x] Kiểm thử local các luồng presigned-upload validation, magic bytes, idempotency, PII redaction, prompt-injection escaping, rubric/schema validation, RBAC, withdrawal, DSR và WebSocket push.
- [x] Mô phỏng đồng thời 50 CV ở local in-memory: 50/50 hoàn tất, 0 lỗi/rơi, 50 WebSocket pushes; p95 173.20 ms, tổng 175.99 ms. Số liệu không đại diện AWS latency.
- [x] Ghi nhận line coverage >=85% cho các module PII Redaction, Rubric Scoring và Idempotency trong `docs/software/06-test-plan.md`.
- [ ] Không thực hiện chấm CV live, rescore/cache verification hoặc đo token usage trên AWS: authenticated live E2E được chủ dự án miễn ngày 15/12/2026. Đây là giới hạn nghiệm thu, không phải PASS.
- [ ] Không đo WebSocket SLA trên Website; demo ba vai trò và ba lượt liên tiếp được chủ dự án miễn ngày 15/12/2026. Không có screenshot Phase 5.

## 2. Hạ tầng, an ninh và độ tin cậy

- [x] CDK synth pure-serverless: 9/9 PASS; compute/API template có 487 resources.
- [x] WAF synth-only: 2/2 PASS với `ENABLE_WAF=true`; không triển khai WAF.
- [x] Deploy thành công cả năm CDK stacks lên AWS dev, Account `145443242997`, Region `us-east-1`. CDK diff đã được rà soát trước deploy; không có thay thế ngoài dự kiến cho DynamoDB, Cognito hoặc S3.
- [x] Hậu kiểm: 31 Lambda thuộc `cv-portal-dev-`, 0 Lambda gắn VPC và 0 NAT Gateway.
- [x] 25/25 application Lambda log groups có retention 14 ngày. Trong đó 24 dùng prefix `/aws/lambda/cv-portal-dev-`; log group `cv-assistant` có tên custom.
- [ ] Tám log groups phụ thuộc CDK custom-resource handlers được ghi nhận riêng: bốn `LogRetention` groups có retention 1 ngày; bốn groups `CustomS3AutoDeleteObject`/`BucketNotificationsHandler` không có retention tường minh. Không tính các handler này vào 25 application log groups.
- [x] API smoke công khai: health HTTP 200 (`UP`); public jobs endpoint trả 38 job `OPEN`. Đây không phải kiểm thử authenticated role hoặc workflow CV.
- [ ] Không thực hiện kiểm thử live malware verdict, Textract/Bedrock/A2I, DLQ redrive, throttling/retry, hoặc TLS/WAF runtime trong phạm vi cập nhật này.

## 3. FinOps và giới hạn tải

- [x] Cost Explorer MTD `2026-12-01..2026-12-16` (`End` độc quyền) là `Estimated=true`; tổng tự cộng theo service `-$0.0000024585`, account-wide. Có 0 Cost Allocation Tags active nên không xác định được chi phí riêng của `cv-portal`.
- [x] Ghi nhận ngoại lệ kiểm thử tải: 50 CV chỉ chạy trong mô phỏng local in-memory; không chạy k6 50 CV lên AWS để tránh phát sinh chi phí Textract/Bedrock không cần thiết.
- [x] Giữ lifecycle S3 hiện tại: Standard rồi xóa object `verified/` sau 90 ngày; không chuyển Standard-IA sau 30 ngày vì PDF CV dưới 128 KB và không có lợi ích chi phí cho workload này. `quarantine/error/` hết hạn sau 1 ngày.
- [ ] Không đo mức tiết kiệm cache rescore, token usage Bedrock hoặc chi phí trên mỗi CV trong live workload.
- [ ] Không kết luận mục tiêu Workshop `<$2.00/tháng` từ số Cost Explorer account-wide gần `$0.00`; đối chiếu Calculator `$18.63/tháng` cho Demo 100 CV/tháng và `$28.08/tháng` cho Production SMB 2.000 CV/tháng trong [báo cáo chi phí](../cost/actual-vs-estimated-cost-report.md).

## 4. Bộ dữ liệu mẫu

- [x] Có 20 CV PDF tổng hợp trong `samples/cvs/`, gồm Strong/Potential/Not Match, PII, low-text/manual review, prompt injection, withdrawn metadata, Talent Pool và PDF nhiều trang.
- [x] PDF có magic bytes `%PDF-`, dung lượng dưới 5 MB; `20-multipage-staff-engineer.pdf` có 2 trang. `06-low-text-manual-review.pdf` được giữ nguyên.
- [x] Kiểm tra tĩnh `scripts/seed-data.cjs`/`data.json`: 35 JD và 35 company ID duy nhất. Không chạy seed ghi lên AWS.

## 5. Coverage và static security scan

Line coverage được đo bằng `node --test --experimental-test-coverage`:

| Nhóm | Module | Line coverage |
|---|---|---:|
| PII Redaction | `pii-redactor.js` | 91.67% |
| Rubric Scoring | `bedrock-client.js` | 97.27% |
| Rubric Scoring | `evaluation-schema.js` | 100.00% |
| Rubric Scoring | `prompts.js` | 86.54% |
| Idempotency | `pipeline/resolve/index.js` | 93.23% |
| Idempotency | `pipeline/persist/index.js` | 85.19% |

- Pattern scan trên file tracked không phát hiện hard-coded credential; `.env.local` bị gitignore và không đọc/hiển thị giá trị.
- `npm audit --omit=dev`: backend có High advisory cho `zod <4.6.6`; frontend có 1 High và 1 Moderate advisory liên quan `react-router`; infra có 2 Moderate advisory `minimatch` gián tiếp qua `aws-cdk-lib`.
- Không chạy `npm audit fix --force`; các advisory được ghi nhận để theo dõi cho v1.1.0.

## 6. Định nghĩa hoàn thành và quyết định

- [x] Local regression, frontend build, infra synth, coverage mục tiêu và static scan đã được ghi nhận.
- [x] Dev deployment và hậu kiểm tài nguyên/log retention đã được ghi nhận.
- [x] Các ngoại lệ FinOps và waiver của chủ dự án được mô tả rõ, không gắn nhãn PASS cho hạng mục không chạy.
- [x] Feature Freeze M5 được ghi nhận theo phạm vi local/dev đã hoàn tất và các waiver nêu trên; không đồng nghĩa nghiệm thu live scoring hoặc UI.
- [ ] Annotated tag `v1.0.0`: chỉ tạo sau xác nhận rõ ràng của người dùng.

## Nhật ký

| Ngày | Ghi chú |
|---|---|
| 08/12/2026 | Tạo và xác minh 20 CV PDF; regression local tại thời điểm đó: backend 71/71, frontend build PASS, infra 7/7, workflow 5/5, security 27/27, concurrency 50/50. Không deploy hoặc seed lên AWS. |
| 12/12/2026 | Regression local: backend 124/124, frontend build PASS, infra 7/7, workflow 5/5, security 27/27, concurrency 50/50. Live AWS, Website demo và tag vẫn chưa hoàn tất tại thời điểm ghi nhận. |
| 15/12/2026 | Hoàn tất hardening/log retention (commit `610dc1d`), local regression mới nhất: backend 135/135, frontend build PASS, infra 9/9, WAF synth 2/2, workflow 5/5, security 27/27, concurrency 50/50. Deploy năm CDK stacks lên dev; xác nhận 25/25 application Lambda log groups có retention 14 ngày. Chủ dự án miễn authenticated live E2E và Website demo ba lượt; k6 live và S3 Standard-IA transition được giữ là ngoại lệ FinOps. `v1.0.0` chưa được tag. |
