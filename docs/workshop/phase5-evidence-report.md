# Báo cáo bằng chứng Phase 5 — Kiểm thử và chuẩn bị đóng băng tính năng

> **Ngày cập nhật:** 15/12/2026
> **Môi trường AWS:** `dev` (`us-east-1` · Account `145443242997`)
> **Kiến trúc:** Pure Serverless v12.0 (Zero-VPC / Zero-Cost Network)
> **Phạm vi:** hardening local, CDK deploy dev và hậu kiểm chỉ đọc. Authenticated live E2E và demo Website ba lượt được chủ dự án miễn thực hiện; các waiver không được tính là kết quả PASS.

## 1. Tóm tắt điều hành

Phase 5 local quality gate và CDK deployment lên AWS dev đã hoàn tất. Hardening được commit ở `610dc1d` (`chore: harden phase 5 and set log retention`). Năm CDK stacks deploy thành công. Hậu kiểm xác nhận 25/25 application Lambda log groups có retention 14 ngày, 31 Lambda tổng cộng, không có Lambda gắn VPC và không có NAT Gateway.

Local regression mới nhất ghi nhận backend 135/135, frontend build PASS, pure-serverless synth 9/9, WAF synth-only 2/2, workflow 5/5, security 27/27 và mô phỏng concurrency 50/50. Line coverage của các module mục tiêu PII Redaction, Rubric Scoring và Idempotency đều đạt ít nhất 85%.

Chủ dự án miễn authenticated live E2E (`run-live-e2e.ps1`) và demo Website ba lượt ngày 15/12/2026. Vì vậy không có bằng chứng Phase 5 về live CV scoring, Textract/Bedrock usage, rescore cache, WebSocket UI SLA hay screenshot demo. Không gắn tag `v1.0.0`; tag chỉ được tạo sau khi người dùng xác nhận.

## 2. Thay đổi và kiểm chứng local

- Commit hardening: `610dc1d` — `chore: harden phase 5 and set log retention`.
- Thêm `logRetention: logs.RetentionDays.TWO_WEEKS` cho 14 Lambda trong `compute-and-api-stack.ts`.
- Bổ sung/duy trì assertion pure-serverless để bắt hồi quy cấu hình hạ tầng.
- Cấu hình Vite dev server bind `127.0.0.1`.
- WAF chỉ được synth với `ENABLE_WAF=true`; không deploy WAF.

| Kiểm tra | Kết quả mới nhất đã xác minh | Ghi chú |
|---|---:|---|
| Backend (`npm test --prefix backend`) | 135/135 PASS | Local; exit 0. |
| Frontend production build | PASS; 734 modules | Có cảnh báo chunk chính 516.14 kB vượt ngưỡng 500 kB. |
| Infra pure-serverless synth | 9/9 PASS | Compute/API stack tổng hợp 487 resources. |
| WAF synth (`ENABLE_WAF=true`) | 2/2 PASS | Synth-only; WAF không deploy. |
| Workflow integration | 5/5 PASS | In-memory. |
| Security defense | 27/27 PASS | Local test; không thay thế penetration test. |
| Concurrent 50 CV | 50/50; 0 lỗi/rơi; 50 WebSocket pushes | In-memory; p95 676.38 ms, tổng 685.13 ms; không đại diện AWS latency. |
| Public API smoke | Health HTTP 200 (`UP`); 38 job `OPEN` | Không xác thực role, không chạy luồng xử lý CV. |

### Line coverage mục tiêu

Đo bằng `node --test --experimental-test-coverage`:

| Nhóm | Module | Line coverage |
|---|---|---:|
| PII Redaction | `pii-redactor.js` | 91.67% |
| Rubric Scoring | `bedrock-client.js` | 97.27% |
| Rubric Scoring | `evaluation-schema.js` | 100.00% |
| Rubric Scoring | `prompts.js` | 86.54% |
| Idempotency | `pipeline/resolve/index.js` | 93.23% |
| Idempotency | `pipeline/persist/index.js` | 85.19% |

Ngưỡng được báo cáo là line coverage; không khẳng định branch/function coverage đạt 85%.

### Static security scan

- Pattern scan trên file tracked: không phát hiện hard-coded credential. `.env.local` bị gitignore; không đọc hoặc ghi lại giá trị bí mật.
- `npm audit --omit=dev`: backend có High advisory cho `zod <4.6.6`; frontend có 1 High và 1 Moderate advisory liên quan `react-router`; infra có 2 Moderate advisory `minimatch` gián tiếp qua `aws-cdk-lib`.
- Không chạy `npm audit fix --force`; ghi nhận các advisory để theo dõi cho v1.1.0.

## 3. CDK deployment và hậu kiểm AWS dev

- Xác nhận đích deploy: AWS Account `145443242997`, Region `us-east-1`, stage `dev`.
- Rà soát CDK diff trước khi áp dụng; năm stacks deploy thành công. Không có thay thế ngoài dự kiến cho DynamoDB table, Cognito User Pool hoặc S3 bucket.
- WAF mặc định tắt ở dev và không được deploy.
- Hậu kiểm Lambda: 31 hàm `cv-portal-dev-` (bao gồm CDK custom-resource handlers), 0 hàm có VPC/Subnet configuration, 0 NAT Gateway.
- Application Lambda log groups: 25/25 retention 14 ngày. Có 24 group theo prefix `/aws/lambda/cv-portal-dev-` và một group custom name của `cv-assistant`: `cv-portal-dev-compute-and-api-CvAssistantLogGroup32E8A4C9-tBUAS7sdPSmd`.
- Ngoại lệ log group hạ tầng: tám group thuộc CDK custom-resource handlers. Bốn `LogRetention` groups có retention 1 ngày; bốn `CustomS3AutoDeleteObject`/`BucketNotificationsHandler` groups không có retention tường minh. Chúng được tách khỏi số liệu 25 application log groups.
- API smoke công khai sau deploy: health endpoint trả HTTP 200 và `status: UP`; endpoint jobs trả 38 job `OPEN`.

## 4. FinOps và các hạng mục được miễn

- Cost Explorer MTD `2026-12-01..2026-12-16` (`End` độc quyền) có `Estimated=true`; tổng tự cộng từ service groups là `-$0.0000024585` (làm tròn `$0.00`). Dữ liệu account-wide; hiện có 0 Cost Allocation Tags active, nên không quy được chi phí riêng cho `cv-portal`.
- Không chạy k6 50-CV lên AWS. Mô phỏng local 50/50 là kết quả tải duy nhất; đây là ngoại lệ FinOps đã chốt để tránh phát sinh chi phí Bedrock/Textract.
- Giữ S3 lifecycle hiện tại: Standard rồi xóa object `verified/` sau 90 ngày; không chuyển Standard-IA sau 30 ngày vì PDF CV dưới 128 KB. `quarantine/error/` hết hạn sau 1 ngày.
- Không đo live Bedrock token usage, E2E latency, cache rescore savings, DLQ depth hoặc chi phí trên mỗi CV trong phạm vi này.
- Cost Explorer account-wide gần `$0.00` không chứng minh mục tiêu Workshop `<$2.00/tháng`; kịch bản AWS Pricing Calculator Demo 100 CV/tháng là `$18.63/tháng`, Production SMB 2.000 CV/tháng là `$28.08/tháng`. Chi tiết ở [báo cáo chi phí](../cost/actual-vs-estimated-cost-report.md).

### Waiver của chủ dự án

Ngày 15/12/2026, chủ dự án đồng ý bỏ qua:

1. Authenticated live AWS E2E bằng `tests/e2e/run-live-e2e.ps1`, bao gồm live upload/scoring và role-specific flow.
2. Demo Website trực tiếp ba lượt liên tiếp cho Candidate, Recruiter và Admin.

Các bước trên không chạy và không có bằng chứng live/screenshot Phase 5. Waiver không chứng minh các luồng hoạt động trên Website/AWS và không được ghi là PASS. Live k6 50-CV là ngoại lệ FinOps độc lập, cũng không chạy.

## 5. Bộ dữ liệu mẫu

`samples/cvs/` có 20 CV PDF tổng hợp, không chứa hồ sơ cá nhân thật, dùng cho các kịch bản Strong/Potential/Not Match, PII, manual review, prompt injection, withdrawal metadata, Talent Pool và PDF nhiều trang.

- PDF có magic bytes `%PDF-`, kích thước dưới 5 MB.
- `20-multipage-staff-engineer.pdf` có 2 trang.
- `06-low-text-manual-review.pdf` được giữ nguyên; hash trước/sau sinh các PDF khác không đổi.
- `scripts/seed-data.cjs` và `data.json` có 35 JD cùng 35 company ID duy nhất; không chạy seed ghi lên AWS.
- Danh mục và mục tiêu kiểm thử: [samples/README.md](../../samples/README.md).

## 6. Tài liệu nghiệm thu và trạng thái release

- [Kế hoạch kiểm thử Phase 5](../plan/phase-5-testing.md): kết quả local/deploy, coverage, waiver và ngoại lệ FinOps.
- [Test plan v2.0](../software/06-test-plan.md): actor coverage, 20 CV, regression, coverage và giới hạn live.
- [Báo cáo chi phí thực tế/dự toán](../cost/actual-vs-estimated-cost-report.md): Cost Explorer, tài nguyên dev, log retention và quyết định lifecycle S3.
- [README](../../README.md): trạng thái M5 Feature Freeze.

M5 Feature Freeze được ghi nhận trong phạm vi local quality gate và dev deployment, cùng với waiver đã nêu. Đây không phải nghiệm thu live CV scoring, UI, SLA hoặc demo trực tiếp. Tag annotated `v1.0.0` chưa được tạo và cần xác nhận rõ ràng của người dùng.
