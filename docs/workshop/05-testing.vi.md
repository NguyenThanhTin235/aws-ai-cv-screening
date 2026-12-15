# 05. Kiểm thử và xác thực

## Phân biệt phạm vi

Các bộ kiểm thử dưới đây xác nhận hành vi local, CDK synth hoặc mô phỏng in-memory. Chúng không tự chứng minh Textract, Bedrock, GuardDuty, SES, DLQ redrive hoặc UI hoạt động live trên AWS. Phase 5 authenticated live E2E và demo Website ba lượt đã được chủ dự án miễn; xem [báo cáo bằng chứng Phase 5](phase5-evidence-report.md) và [Test plan v2.0](../software/06-test-plan.md).

## 1. Chạy automated tests

Từ root repository:

```powershell
npm test --prefix backend
npm run build --prefix frontend
node --test tests/infra/verify-pure-serverless.test.mjs
node --test tests/e2e/workflow-integration.test.mjs
node --test tests/security/security-defense.test.mjs
node tests/load/concurrent-50-cv.mjs
```

WAF assertion chỉ synth, không deploy WAF. Trong PowerShell có thể bật biến tạm cho test:

```powershell
$previousWaf = $env:ENABLE_WAF
try {
  $env:ENABLE_WAF = "true"
  node --test tests/infra/verify-waf.test.mjs
} finally {
  if ($null -eq $previousWaf) {
    Remove-Item Env:ENABLE_WAF -ErrorAction SilentlyContinue
  } else {
    $env:ENABLE_WAF = $previousWaf
  }
}
```

Bằng chứng regression Phase 5 ngày 15/12/2026: backend 135/135, frontend build PASS, infra 9/9, WAF synth 2/2, workflow 5/5, security 27/27; local in-memory concurrency 50/50, 0 lỗi/rơi, 50 WebSocket pushes, p95 173.20 ms. Đây không phải đo latency AWS. Build có cảnh báo chunk chính vượt 500 kB; xem chi tiết trong test plan.

## 2. Public API smoke test

Lấy `ApiUrlOutput` hoặc `HealthCheckUrlOutput` từ CloudFormation stack `cv-portal-dev-compute-and-api`. Endpoint health hiện được cấu hình là `/api/v1/health`; jobs là `/api/v1/jobs`. Thay URL bằng output của môi trường đang kiểm tra:

```powershell
$apiBase = "<ApiUrlOutput-without-trailing-slash>"
Invoke-RestMethod "$apiBase/api/v1/health"
Invoke-RestMethod "$apiBase/api/v1/jobs"
```

Public smoke test chỉ kiểm tra endpoint công khai. Nó không xác nhận Candidate/Recruiter/Admin authorization hay toàn bộ luồng upload và scoring.

## 3. Walkthrough theo vai trò

Chỉ dùng CV giả lập trong [`samples/cvs/`](../../samples/cvs/). Không dùng hồ sơ cá nhân thật. Trước khi thử, lấy tài khoản test hợp lệ từ chủ hệ thống; tài liệu này không chứa mật khẩu/token.

### Candidate

1. Đăng nhập bằng môi trường test đã cấu hình Cognito.
2. Chọn một PDF mẫu, yêu cầu presigned URL và tải lên S3 Quarantine.
3. Theo dõi trạng thái ứng tuyển và xác nhận UI nhận cập nhật qua WebSocket mà không tải lại trang.
4. Xem kết quả/giải trình nếu pipeline đã xử lý, thử rút đơn trong trạng thái hợp lệ và kiểm tra consent.

### Recruiter / HR Team

1. Đăng nhập bằng recruiter thuộc đúng company.
2. Mở job và leaderboard; kiểm tra chỉ thấy hồ sơ trong phạm vi tenant.
3. Mở review side-by-side, ghi nhận đánh giá và audit trail.
4. Nếu có hồ sơ manual-review, kiểm tra luồng review theo cấu hình; không tạo sự kiện lỗi trong môi trường shared chỉ để minh họa.
5. Kiểm tra Talent Pool/Rediscovery với consent hợp lệ.

### Administrator

1. Mở monitoring dashboard và kiểm tra trạng thái API, pipeline, queue và alarm.
2. Xem DLQ ở chế độ đọc; không purge hoặc redrive nếu chưa xác nhận queue, tác động và phê duyệt.
3. Nếu thử DSR, chỉ dùng candidate giả lập và môi trường sandbox; xác nhận danh tính, scope và hậu quả xóa trước khi thực hiện.

## 4. Quan sát và FinOps

- CloudWatch Dashboard: [ảnh dashboard](images/aws-cloudwatch-dashboard.png). Chọn Region/stage chính xác rồi xem logs, metrics, alarms và Step Functions execution history.
- Application Lambda log groups: kiểm tra retention 14 ngày. Có tám CDK custom-resource handler log groups được báo cáo tách riêng, trong đó bốn có retention 1 ngày và bốn không có retention tường minh.
- AWS Budgets: tham khảo [budget overview](images/aws-budget-overview.png) và [budget alerts](images/aws-budget-alerts.png). Một budget dùng chung account không chứng minh chi phí riêng ứng dụng.
- Không chạy tải 50 CV qua AWS như một phần của lab mặc định; mỗi CV có thể tạo lệnh gọi Textract/Bedrock và phát sinh chi phí.
- Đọc [báo cáo chi phí](../cost/actual-vs-estimated-cost-report.md), phân biệt Cost Explorer account-wide với dự toán AWS Pricing Calculator.

## 5. Tiêu chí ghi nhận kết quả

Với mỗi lần test, ghi ngày/giờ, account/Region, stage, lệnh hoặc bước thao tác, kết quả, log/ảnh bằng chứng và giới hạn. Che thông tin cá nhân, access token, email/phone thật và mọi credential trước khi lưu ảnh. Không ghi PASS cho bước đã miễn hoặc chưa thực hiện.
