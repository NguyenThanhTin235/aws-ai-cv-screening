# Báo cáo Nghiệm thu Phase 4 — Amazon SES, Quyền Riêng Tư DSR, CloudWatch/CloudTrail & Admin Portal

> **Ngày nghiệm thu:** 02/12/2026
> **Môi trường:** `dev` (`us-east-1` · Account `145443242997`)
> **Kiến trúc:** Pure Serverless v12.0 (Zero-VPC / Zero-Cost Network)

---

## 1. Tổng quan Hạ tầng & Tài nguyên Phase 4 đã Triển khai

| Thành phần | Tài nguyên AWS / File nguồn | Trạng thái |
| :--- | :--- | :--- |
| **Step 6 Email (`Amazon SES`)** | `cv-portal-dev-pipeline-send-email` (`backend/functions/pipeline/send-email/index.ts`), `backend/shared/email/` (`templates.ts`, `ses-service.ts`) | `UPDATE_COMPLETE` |
| **Privacy & Consent API** | `cv-portal-dev-privacy` (`backend/functions/api/privacy/index.ts`) — 4 endpoints `/api/v1/privacy/*` | `CREATE_COMPLETE` |
| **DSR Anonymization Worker** | `cv-portal-dev-dsr-anonymize` (`backend/functions/pipeline/dsr-anonymize/index.ts`) — tách biệt quyền S3 Delete & Cognito Disable | `CREATE_COMPLETE` |
| **Admin Portal API** | `cv-portal-dev-admin` (`backend/functions/api/admin/index.ts`) — 9 endpoints `/api/v1/admin/*` | `CREATE_COMPLETE` |
| **SNS Ops Alerts** | `arn:aws:sns:us-east-1:145443242997:cv-portal-dev-ops-alerts` (Subscription: `tinthanhn81@gmail.com`) | `CREATE_COMPLETE` |
| **AWS CloudTrail** | `arn:aws:cloudtrail:us-east-1:145443242997:trail/cv-portal-dev-audit-trail` + Bucket `cv-portal-dev-cloudtrail-145443242997` (Lifecycle 90 ngày) | `CREATE_COMPLETE` |
| **Structured JSON Logger** | `backend/shared/logger.ts` (`traceId`, `applicationId`, `requestId`, `executionTimeMs`) + Log Retention 14 ngày | `UPDATE_COMPLETE` |

---

## 2. Rà soát IAM Least Privilege & Bảo mật

- **Tách biệt quyền hạn (Separation of Duties):**
  - `PrivacyFunction`: chỉ được `dynamodb:GetItem/PutItem/UpdateItem/Query/DeleteItem` trên `cv-portal-dev-main-table`; không có quyền xóa S3 hoặc gọi Cognito Admin API.
  - `DsrAnonymizeFunction`: là Lambda duy nhất được cấp `s3:DeleteObject` (giới hạn trên prefix `quarantine/*` và `verified/*`), `kms:Decrypt/Encrypt` và `cognito-idp:AdminDisableUser`, `cognito-idp:ListUsers` (giới hạn đúng ARN của `cv-portal-dev-user-pool`).
  - `AdminFunction`: giới hạn `sqs:GetQueueAttributes`, `sqs:StartMessageMoveTask`, `sqs:PurgeQueue` trên đúng `cv-queue` & `cv-dlq`; `states:ListExecutions` trên `cv-portal-dev-ai-screening`; `cloudwatch:DescribeAlarms` trên prefix `cv-portal-dev-*`; `lambda:InvokeFunction` chỉ trên `DsrAnonymizeFunction`.
  - `PipelineSendEmailFunction`, `ApplicationsFunction`, `AiReviewFunction`: quyền `ses:SendEmail`, `ses:SendRawEmail` giới hạn trên `arn:aws:ses:us-east-1:145443242997:identity/*`.
- **Không dùng `Action: "*"`** trong bất kỳ custom IAM policy nào được tạo mới ở Phase 4.

---

## 3. Kết quả Kiểm thử E2E Thực tế trên AWS (02/12/2026)

### 3.1. Unit Test & Build Local
- **Backend Unit Tests (`npm test --prefix backend`):** **43/43 PASS** (bao gồm 5 test case mới cho SES Sandbox fallback, thu hồi Consent xóa Talent Pool, kiểm tra `confirmationText` DSR, `executeDsrAnonymization` và Admin RBAC / DLQ Redrive).
- **Frontend Production Build (`npm run build --prefix frontend`):** Build Vite thành công không lỗi (gồm `PrivacyDsrTab` và 4 phân hệ Admin Portal).
- **Infra Typecheck & CDK Synth:** Pass 100% cả 5 stacks.

### 3.2. Kết quả Thực thi Live trên AWS (`us-east-1`)

| Tiêu chí DoD M4 | Kịch bản kiểm thử | Kết quả đo được |
| :--- | :--- | :--- |
| **Admin Overview & Moderation** | Admin gọi `GET /api/v1/admin/overview` và `GET /api/v1/admin/moderation/jobs` | Trả về đầy đủ `35` tin tuyển dụng, `35` doanh nghiệp, `5` đơn ứng tuyển (`4` AI completed, `1` strong match, `1` manual review) và trạng thái `OK` của cả 3 CloudWatch Alarms (`api-5xx-spike`, `dlq-not-empty`, `sfn-executions-failed`). |
| **DLQ Incident Manager & Redrive** | Đẩy 1 thông điệp thử nghiệm vào `cv-portal-dev-cv-dlq` -> gọi `GET /api/v1/admin/dlq/messages` -> gọi `POST /api/v1/admin/dlq/redrive` | Trước redrive: `approximateCount = 1`, đọc được JSON payload. Sau redrive (`200 OK`): `approximateCount = 0`, thông điệp được chuyển về `cv-queue` sạch sẽ. |
| **Candidate Privacy & DSR Anonymization** | Tài khoản test `e2e-phase4-dsr-victim@example.com` upload CV PDF (`app_1796180290373_zkcoos`), xuất dữ liệu JSON (`GET /privacy/export-data`), gửi yêu cầu xóa (`dsr_1796180292607_jmd3f3`) -> Admin gọi `POST /admin/dsr-requests/{id}/approve` | `200 OK`: `deletedS3Objects = 2`, `anonymizedApplications = 1`, `deletedUserRecords = 2`, `cognitoDisabled = true`. Kiểm tra trực tiếp AWS: `s3api head-object` không còn tồn tại (`false`), DynamoDB `APP#app_1796180290373_zkcoos` có `candidateId = "ANONYMIZED_USER"`, `candidateName = "ANONYMIZED_USER"`, Cognito `admin-get-user` xác nhận `Enabled = false`. |

---

## 4. Troubleshooting & Lưu ý Vận hành

1. **AWS SES Sandbox Mode:** Tài khoản hiện ở chế độ SES Sandbox (`us-east-1`), chỉ gửi được email tới các địa chỉ đã verify (`tinthanhn81@gmail.com`, `thanhtin243@gmail.com`, `23110340@student.hcmute.edu.vn`). Hàm `sendTemplatedEmail()` được thiết kế non-blocking: nếu gửi tới email chưa verify, hàm ghi log JSON mức `WARN` (`SES_EMAIL_SKIPPED`) và trả về `{ sent: false }` để không làm gián đoạn luồng Step Functions hay cập nhật trạng thái HR.
2. **Xác nhận SNS Subscription:** SNS Topic `cv-portal-dev-ops-alerts` đã đăng ký email `tinthanhn81@gmail.com`; cần bấm nút `Confirm subscription` trong hộp thư để nhận email cảnh báo khi Alarm chuyển sang `ALARM`.
3. **Tra cứu tài khoản Cognito khi thực thi DSR:** Vì người dùng đăng nhập qua Google OAuth hoặc Email có `Username` khác với `sub`, worker `dsr-anonymize` lưu sẵn `cognitoUsername` lúc tạo yêu cầu DSR và có cơ chế fallback tìm theo `Filter: sub = "<userId>"` trước khi gọi `AdminDisableUser`.

---

## 5. Ghi nhận đóng regression local (03/12/2026)

- Sau các thay đổi kiểm thử tại `d330dd8` (Phase 3) và `e9c26ea` (Phase 4), toàn bộ backend local đạt **62/62 test PASS**.
- Sau hardening hạ tầng tại `d5f1271`, `npm test` của infra (TypeScript build và CDK synth) PASS.
- Đây là xác nhận kiểm thử local cho các commit nêu trên; **không chạy AWS deployment hoặc live E2E cho diff mới này**. Kết quả live trong báo cáo này vẫn chỉ áp dụng cho đợt nghiệm thu ngày **02/12/2026**.
