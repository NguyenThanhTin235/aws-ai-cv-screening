# Báo cáo bằng chứng Phase 5 — Kiểm thử và chuẩn bị đóng băng tính năng

> **Ngày cập nhật:** 12/12/2026
> **Môi trường AWS đã kiểm tra:** `dev` (`us-east-1` · Account `145443242997`)
> **Kiến trúc:** Pure Serverless v12.0 (Zero-VPC / Zero-Cost Network)
> **Phạm vi cập nhật:** kiểm thử hồi quy cục bộ sau khi bổ sung RBAC/Monitoring/Accounts và sửa fixture `seedJob` cho E2E in-memory; không triển khai hay sửa đổi tài nguyên AWS.

## 1. Tóm tắt điều hành

Phase 5 đã hoàn thành các hạng mục phát triển và kiểm chứng cục bộ qua 5 stage. Bộ dữ liệu hiện có 20 CV PDF tổng hợp; test plan v2.0 có ma trận coverage cho bốn nhóm Actor. Fresh regression cục bộ ngày 12/12/2026 đã chạy: backend 124/124, frontend build đạt, infra 7/7, workflow integration 5/5 (sau khi cập nhật `seedJob(db)` cho Journey 2 và Journey 4 theo kiểm tra RBAC mới), security 27/27 và concurrency 50/50. Các bước live AWS và demo Website vẫn chưa hoàn tất.

**Feature Freeze `v1.0.0` chưa được xác nhận hoàn tất.** Cần hoàn thành demo Website trực tiếp ba lần, quyết định có chạy live E2E/k6 hay không, giải quyết các mục acceptance còn mở và chỉ tạo commit/tag sau khi người dùng chấp thuận.

## 2. Tổng hợp các stage

| Stage | Hạng mục và bằng chứng |
|---|---|
| Stage 1 | Thêm dependency injection và guard cho rút đơn, bổ sung `sourceIp` vào audit tải CV, thêm test WebSocket và kiểm tra pure-serverless. Các kiểm chứng trước đó: backend 71/71, frontend build đạt, infra 7/7 và CDK synth 5 templates. |
| Stage 2 | Thêm `tests/e2e/workflow-integration.test.mjs` với 5 hành trình in-memory (5/5 PASS) và `tests/e2e/run-live-e2e.ps1`. Script live chưa chạy trên AWS. |
| Stage 3 | Thêm security defense tests và WAF synth assertions; WAF synth đạt 2/2 khi bật `ENABLE_WAF=true`, không deploy. Kịch bản tải local là in-memory. Fresh regression Stage 5 xác nhận security 27/27 và 50/50 workflow, 0 lỗi/rơi, 50 WebSocket pushes; p95 100.92 ms, tổng 102.77 ms, không đại diện latency AWS. k6 chưa được cài và chưa chạy. |
| Stage 4 | Tạo [báo cáo chi phí thực tế và dự toán](../cost/actual-vs-estimated-cost-report.md) từ kiểm tra AWS chỉ đọc; không có deployment hay thay đổi budget. |
| Stage 5 | Tạo 14 CV Markdown mới và PDF `07`–`20`; giữ nguyên `06-low-text-manual-review.pdf`; xác minh đủ 20 PDF, header `%PDF-`, mỗi file dưới 5 MB, `20-multipage-staff-engineer.pdf` có 2 trang. Nâng `06-test-plan.md` lên v2.0, cập nhật inventory mẫu và tài liệu Phase 5. |

## 3. Kết quả kiểm thử

Fresh regression cục bộ được chạy ngày 12/12/2026. WAF synth 2/2 là bằng chứng Stage 3 khi `ENABLE_WAF=true`; lần này không deploy hay chạy lại WAF synth.

| Bộ kiểm thử | Kết quả xác minh mới nhất |
|---|---|
| Backend (`npm test --prefix backend`) | 124/124 PASS; exit 0 |
| Frontend production build (`npm run build --prefix frontend`) | PASS; 4.31 giây; 734 modules; bundle chính `683.51 kB` (cảnh báo vượt ngưỡng 500 kB) |
| Infra Pure Serverless (`verify-pure-serverless.test.mjs`) | 7/7 PASS; exit 0 |
| WAF synth (`verify-waf.test.mjs`) | 2/2 PASS ở Stage 3 với `ENABLE_WAF=true`; không deploy. |
| Workflow integration (`workflow-integration.test.mjs`) | 5/5 PASS; in-memory; exit 0 (đã bổ sung `seedJob(db)` ở Journey 2 & 4) |
| Security defense (`security-defense.test.mjs`) | 27/27 PASS; exit 0 |
| Concurrent 50 CV (`concurrent-50-cv.mjs`) | 50/50 PASS; 0 lỗi/rơi; 50/50 push; p95 102.52 ms; total 104.51 ms; local in-memory |
| Live AWS E2E (`run-live-e2e.ps1`) | Chưa chạy trong phạm vi này |
| k6 live (`concurrent-50-cv.k6.js`) | Chưa chạy; k6 chưa được cài đặt |
| Demo Website trực tiếp 3 lần liên tiếp | Chưa có bằng chứng Stage 5; cần thao tác và ghi nhận thủ công |

## 4. FinOps và tài nguyên AWS

- Cost Explorer trả về nhóm dịch vụ gần `$0.00` cho tháng 11/2026; tháng 12 MTD cũng gần `$0.00` nhưng được đánh dấu `Estimated=true`. Số liệu là account-wide, có khoản Data Transfer âm và chưa phân bổ chắc chắn riêng cho ứng dụng.
- Budget `cv-portal-monthly-budget` là `$10`/tháng. Theo xác nhận của người dùng, budget `Car-Service` `$40` thuộc dự án khác dùng chung account. Các budget không có `CostFilters` cùng trả về forecast `$43.183` cấp account; không quy forecast đó thành chi phí riêng của `cv-portal`.
- Kiểm tra read-only không thấy NAT Gateway, VPC ứng dụng riêng hay WAF Web ACL trong `us-east-1`; 26 Lambda `cv-portal-dev-` không gắn VPC.
- DynamoDB TTL `expire_at` bật; lifecycle của bucket có xóa quarantine/error sau 1 ngày và file `verified/` sau 90 ngày.
- Có 12/25 CloudWatch log groups không có `retentionInDays`; cần chọn retention theo yêu cầu audit trước khi cấu hình.
- Chi tiết và giới hạn phân bổ: [actual-vs-estimated-cost-report.md](../cost/actual-vs-estimated-cost-report.md).

## 5. Bộ dữ liệu mẫu

Thư mục `samples/cvs/` có 20 PDF tổng hợp cho Strong Match, Potential Match, Not Match, PII, manual review, prompt injection, withdrawal metadata, Talent Pool và PDF nhiều trang. Không có hồ sơ cá nhân thật.

- Danh sách và mục tiêu kiểm thử: [samples/README.md](../../samples/README.md).
- CV Markdown mới: `07-strong-data-engineer.md` đến `20-multipage-staff-engineer.md`.
- Bộ PDF sinh từ Markdown: `scripts/generate_sample_binaries.py`.
- Dữ liệu company/job: `scripts/seed-data.cjs` và `data.json`; kiểm tra tĩnh hiện có 35 JD và 35 company ID duy nhất. Không chạy seed ghi lên AWS.
- PDF low-text `06-low-text-manual-review.pdf` được giữ nguyên; SHA-256 trước/sau sinh PDF trùng khớp.

## 6. Tài liệu và file trong Stage 5

- Cập nhật `samples/README.md` để liệt kê 20 PDF và mục tiêu kiểm thử.
- Tạo `samples/cvs/07-strong-data-engineer.md` đến `samples/cvs/20-multipage-staff-engineer.md` cùng 14 PDF tương ứng.
- Cập nhật `docs/software/06-test-plan.md` lên v2.0: actor coverage, kết quả local/live tách biệt, inventory 20 CV và DoD chưa hoàn tất.
- Tạo `docs/workshop/phase5-evidence-report.md`.
- Cập nhật `docs/plan/phase-5-testing.md` sau khi kiểm chứng regression và xác định hạng mục còn mở.

## 7. Điều kiện còn mở trước Feature Freeze

- Hoàn thành ba lượt demo trực tiếp liên tiếp trên Website và lưu bằng chứng.
- Chạy `tests/e2e/run-live-e2e.ps1` hoặc `k6` nếu được chấp thuận sau khi xác nhận account, workload, chi phí và môi trường.
- Đo code coverage theo ngưỡng DoD; security unit tests không thay thế scan toàn hệ thống.
- Xem lại 12 log groups không có retention và khác biệt giữa yêu cầu lifecycle trong test plan với cấu hình AWS đọc được.
- Chỉ sau khi người dùng chấp thuận mới tạo commit và annotated tag `v1.0.0`; hiện chưa commit/tag.

Regression local cuối đã đạt theo các kết quả nêu trên. Phase 5 chưa được tuyên bố nghiệm thu live hoặc Feature Freeze cho tới khi các điều kiện thủ công còn lại được xử lý.