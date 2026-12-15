# 02. Điều kiện tiên quyết

## Tài khoản và quyền AWS

- Một AWS account dùng riêng cho Workshop; ưu tiên account sandbox hoặc môi trường dev tách biệt. Không dùng root credentials cho công việc hằng ngày.
- Region theo cấu hình hiện tại là `us-east-1`. Xác nhận dịch vụ và model Bedrock khả dụng tại Region trước khi triển khai.
- Dùng AWS IAM Identity Center hoặc cơ chế credential được tổ chức phê duyệt. Người thực hiện CDK cần quyền tạo/cập nhật các tài nguyên được mô tả trong stack và quyền dùng CloudFormation/CDK bootstrap; không cấp `AdministratorAccess` mặc định nếu có thể giới hạn quyền.
- Trước mọi lệnh deploy hoặc cleanup, xác nhận account và Region:

```powershell
aws sts get-caller-identity
aws configure list
```

Không đưa Access Key, Secret Key, mật khẩu, JWT hoặc token vào tài liệu, lệnh được commit hay ảnh chụp màn hình.

## Quyền truy cập dịch vụ

- **Amazon Bedrock:** bật quyền truy cập model Anthropic Claude Haiku 4.5 theo quy trình hiện hành của AWS, và kiểm tra quota/giới hạn tại `us-east-1`. Lệnh gọi model có thể phát sinh chi phí.
- **Amazon Textract:** xác nhận quyền gọi API cần thiết; luồng nhiều trang có thể dùng xử lý bất đồng bộ và lưu kết quả trên S3.
- **Amazon GuardDuty Malware Protection for S3:** xác nhận hỗ trợ tại Region, quyền cần thiết và cấu hình kế hoạch bảo vệ S3.
- **Amazon SES:** xác minh sender identity trước khi gửi email. Nếu account còn ở SES Sandbox, người nhận cũng cần được xác minh hoặc cần yêu cầu production access. Ảnh tham khảo: [SES verified identity](images/aws-ses-verified-identity.png).
- **Amazon Cognito:** cấu hình User Pool, app client, callback/logout URL và provider đăng nhập theo môi trường. Không đưa client secret hoặc thông tin người dùng thật vào repo.

## Công cụ trên máy phát triển

| Công cụ | Mục đích |
|---|---|
| Git | Lấy mã nguồn và theo dõi thay đổi. |
| Node.js 20 trở lên và npm | Build/test backend, frontend và CDK TypeScript. |
| AWS CLI v2 | Xác nhận identity, truy vấn output và hậu kiểm tài nguyên. |
| AWS CDK v2 | Synth, diff, deploy và destroy các stack. |
| Python 3 | Dùng các script tạo mẫu CV PDF nếu cần. |
| Trình duyệt hiện đại | Truy cập ứng dụng, Cognito và AWS Console. |

## Lấy mã nguồn và cài dependency

```powershell
git clone https://github.com/NguyenThanhTin235/aws-ai-cv-screening.git
Set-Location aws-ai-cv-screening
npm ci --prefix backend
npm ci --prefix frontend
npm ci --prefix infra
```

Nếu repo đã được clone, cập nhật nhánh theo quy trình Git của dự án thay vì tạo bản sao chồng lên thư mục hiện tại.

## Cấu hình môi trường

CDK đọc một số biến môi trường từ session hoặc file `.env.local` ở root. `.env.local` bị `.gitignore`; file này không nên được commit. Chỉ dùng giá trị phù hợp với account và môi trường của bạn.

| Biến | Thành phần | Ý nghĩa |
|---|---|---|
| `STAGE` | CDK | Stage; mặc định `dev`. Cấu hình `prod` dùng RemovalPolicy khác và có bật WAF theo code. |
| `AWS_REGION` | AWS SDK/CDK | Region; mặc định `us-east-1`. |
| `CDK_DEFAULT_ACCOUNT` hoặc `AWS_ACCOUNT_ID` | CDK | Account đích. Giá trị phải khớp `aws sts get-caller-identity`. |
| `ENABLE_WAF` | CDK | Bật WAF khi giá trị là `true`; mặc định dev không bật. |
| `SES_SENDER_EMAIL` | CDK/backend | Sender email đã được xác minh trong SES. |
| `OPS_ALERT_EMAIL` | CDK | Địa chỉ nhận cảnh báo vận hành; không để lộ địa chỉ cá nhân trong ảnh/tài liệu công khai. |
| `COGNITO_DOMAIN_PREFIX` | CDK | Tùy chọn, domain prefix của Cognito. |
| `OAUTH_CALLBACK_URLS`, `OAUTH_LOGOUT_URLS` | CDK | Danh sách URL phân cách bằng dấu phẩy; phải khớp domain ứng dụng. |
| `VITE_API_URL` | Frontend | API Gateway base URL lấy từ stack output. |
| `VITE_COGNITO_USER_POOL_ID`, `VITE_COGNITO_CLIENT_ID` | Frontend | User Pool và app client ID từ output Cognito. Client ID không phải mật khẩu; không đặt client secret trong frontend. |
| `VITE_COGNITO_DOMAIN`, `VITE_REGION`, `VITE_WS_URL` | Frontend | Cognito domain, AWS Region và WebSocket URL. |
| `VITE_ENABLE_DEMO_AUTH`, `VITE_DEMO_PASSWORD` | Frontend local dev | Chỉ phục vụ demo auth trong Vite dev mode; không dùng cho hosting production và không đưa mật khẩu thật vào build. |

Không cần tạo `.env.local` nếu dùng biến môi trường trong session. Không chia sẻ nội dung file này. Frontend `VITE_*` được nhúng vào bundle khi build; chúng không phải nơi lưu bí mật.

## Chi phí và an toàn

AWS usage có thể phát sinh chi phí ngay cả ở dev, đặc biệt Textract, Bedrock, GuardDuty, CloudWatch và data transfer. Trước khi triển khai, đọc [báo cáo chi phí](../cost/actual-vs-estimated-cost-report.md). Chỉ dùng CV giả lập trong `samples/cvs/`; không upload hồ sơ cá nhân hoặc dữ liệu nhạy cảm vào môi trường Workshop.
