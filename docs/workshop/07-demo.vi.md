# 07. Kịch bản Demo và Troubleshooting

## Trạng thái bản ghi

> **Video:** Chưa ghi hình.
> **URL:** Chưa có.
> **Ảnh bằng chứng Phase 5:** Không có; authenticated live E2E và demo Website ba lượt đã được chủ dự án miễn trong Phase 5.

Không điền URL giả hoặc trình bày kế hoạch như một demo đã chạy. Trước khi quay, thực hiện lại các bước trên môi trường test được phê duyệt, dùng CV giả lập, kiểm tra account/Region và loại bỏ mọi secret/PII khỏi hình ảnh.

## Chuẩn bị trước khi quay

- Dùng stage dev/sandbox, tài khoản test theo ba vai trò và dữ liệu trong `samples/cvs/`.
- Kiểm tra health endpoint, Cognito callback, WebSocket kết nối, dashboard và Step Functions trước khi bắt đầu ghi.
- Chọn một CV mạnh, một CV nhiều trang, một CV low-text/manual-review và một CV có prompt-injection test fixture.
- Không mở terminal/file chứa credential, `.env.local`, JWT hoặc thông tin ứng viên thật.
- Không kích hoạt hành động destructive DLQ/DSR trên dữ liệu thật. DSR chỉ minh họa trên tài khoản giả lập có phê duyệt.

## Kịch bản video 7–10 phút

| Phân cảnh | Thời lượng gợi ý | Nội dung |
|---|---:|---|
| 1. Candidate và upload real-time | 1.5–2 phút | Đăng nhập bằng test account, chọn PDF mẫu, tải lên, theo dõi trạng thái qua WebSocket không refresh, xem kết quả và consent; minh họa rút đơn nếu trạng thái cho phép. |
| 2. AI pipeline | 2 phút | Mở Step Functions execution của lần chạy đã hoàn tất, giải thích idempotency, Textract sync/async, PII redaction, Bedrock rubric/JSON validation, retry và manual-review/A2I branch theo bằng chứng thật. |
| 3. Recruiter và HR Team | 2 phút | Mở job/leaderboard, review side-by-side, ghi chú/audit, xem manual-review nếu có fixture, và Talent Pool/Rediscovery với consent. |
| 4. Admin, security và DSR | 1.5–2 phút | Mở dashboard/alarms/DLQ ở chế độ an toàn, giải thích RBAC/tenant isolation, và mô tả quy trình DSR trên dữ liệu giả lập. Không purge/redrive hoặc xóa dữ liệu trong video nếu chưa được duyệt. |

Kết thúc bằng một slide/tóm tắt các kết quả đã kiểm chứng và giới hạn: local test không đồng nghĩa live performance; Cost Explorer account-wide không xác nhận chi phí riêng của app; live flow cần được demo thật trước khi tuyên bố hoạt động.

## Troubleshooting

| Triệu chứng | Kiểm tra và hướng xử lý |
|---|---|
| Cognito login/token lỗi | Kiểm tra Region, User Pool/app client, callback/logout URL chính xác, domain prefix, thời gian hệ thống và redirect URI khớp hosting domain. Không chia sẻ token; xóa session test và thử lại. |
| Presigned URL bị từ chối | Xác nhận Content-Type/size, URL còn hạn, object key do backend sinh, CORS và S3 permissions; không sửa key để truy cập prefix khác. |
| CV ở quarantine nhưng không chạy pipeline | Kiểm tra GuardDuty Malware Protection status, EventBridge rule/target, SQS metrics và CloudWatch logs. Chỉ file được rule đánh giá sạch mới được tiếp tục; không tự gắn nhãn sạch. |
| Step Functions retry/throttling | Mở execution history để xác định state/error, kiểm tra quota Textract/Bedrock và retry/backoff. Không tạo tải lặp lại trên account có chi phí. |
| PDF nhiều trang xử lý lâu | Kiểm tra kích thước/định dạng và nhánh Textract async, S3 output location, Step Functions execution. Dùng fixture nhiều trang; không upload hồ sơ thật. |
| WebSocket không cập nhật | Kiểm tra `VITE_WS_URL`, stage URL, `$connect` authorization, connection expiry/disconnect handling và callback permissions. Reload chỉ để khôi phục session, không dùng thay thế xác minh push real-time. |
| SES email không gửi | Kiểm tra sender identity đã verify, Region, sandbox mode, verified recipient, suppression list, IAM permissions và CloudWatch logs. |
| Chi phí cao hơn kỳ vọng | Dừng workload thử nghiệm; kiểm tra Textract/Bedrock calls, log retention, S3 lifecycle, NAT/WAF/CloudFront và Billing Console. Cost Explorer có độ trễ và có thể là account-wide. |

## Bài học FinOps và bảo mật

- Zero-VPC và không có NAT Gateway giảm một số chi phí mạng nhưng không làm hệ thống miễn phí.
- CV PDF nhỏ hơn 128 KB không có lợi khi chuyển S3 Standard-IA; lifecycle hiện tại giữ Standard và xóa `verified/` sau 90 ngày.
- Application Lambda log groups giữ 14 ngày; CDK custom-resource handlers có một số log group với retention khác và cần được hậu kiểm riêng.
- Không gửi PII thô tới Bedrock; xác nhận redaction và prompt isolation bằng tests/logs phù hợp.
- Không ghi nhận live scoring, token usage hay UI SLA nếu chỉ có bằng chứng local/in-memory.

## Tài liệu liên quan

- [Báo cáo bằng chứng Phase 5](phase5-evidence-report.md)
- [Test plan v2.0](../software/06-test-plan.md)
- [Báo cáo chi phí thực tế/dự toán](../cost/actual-vs-estimated-cost-report.md)
