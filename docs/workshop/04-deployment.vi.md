# 04. Triển khai

## Phạm vi và cảnh báo

Hướng dẫn này dành cho môi trường dev/sandbox. Không chạy deploy hoặc destroy cho account production nếu chưa có review, backup và phê duyệt. Cấu hình `dev` dùng `RemovalPolicy.DESTROY`; stack destroy có thể xóa tài nguyên và dữ liệu. Kiểm tra account/Region và đọc toàn bộ `cdk diff` trước khi xác nhận thay đổi.

Năm CDK stacks quản lý backend và nền tảng AWS. Frontend React/Vite được build riêng; Amplify Hosting cần cấu hình/triển khai riêng trong Amplify Console hoặc theo hosting workflow của dự án. `CloudFrontDomainOutput` trong compute/API stack là endpoint phân phối API, không phải URL frontend.

## 1. Clone và cài dependency

```powershell
git clone https://github.com/NguyenThanhTin235/aws-ai-cv-screening.git
Set-Location aws-ai-cv-screening
npm ci --prefix backend
npm ci --prefix frontend
npm ci --prefix infra
```

## 2. Kiểm tra local trước khi deploy

```powershell
npm test --prefix backend
npm run build --prefix frontend
node --test tests/infra/verify-pure-serverless.test.mjs
node --test tests/e2e/workflow-integration.test.mjs
node --test tests/security/security-defense.test.mjs
```

Các lệnh trên chạy kiểm thử/build local; chúng không deploy tài nguyên AWS. WAF synth-only test cần bật biến `ENABLE_WAF` tạm thời; xem phần kiểm thử.

## 3. Xác nhận identity, Region và bootstrap CDK

```powershell
aws sts get-caller-identity
$env:AWS_REGION = "us-east-1"
$env:STAGE = "dev"
$env:ENABLE_WAF = "false"
$account = (aws sts get-caller-identity --query Account --output text)
Push-Location infra
npx cdk bootstrap "aws://$account/us-east-1"
Pop-Location
```

Nếu identity không phải account sandbox được phê duyệt, dừng lại và không chạy lệnh tiếp theo. Bootstrap tạo CloudFormation/CDK Toolkit resources và có thể phát sinh chi phí nhỏ.

## 4. Synth và review diff

```powershell
Set-Location infra
npx cdk ls
npx cdk synth
npx cdk diff
```

Đọc diff của cả năm stacks. Xác nhận không thay thế/xóa nhầm S3 bucket, DynamoDB table, Cognito User Pool hoặc dữ liệu. Không dùng `--all` với `cdk diff` nếu phiên bản CLI cảnh báo không hỗ trợ flag này; `cdk diff` không có tên stack sẽ synth/diff các stack trong app.

## 5. Deploy năm stack

Chỉ tiếp tục sau khi review diff và xác nhận đúng account, Region, stage:

```powershell
npx cdk deploy --all --require-approval never
```

`--require-approval never` bỏ prompt duyệt IAM changes nên chỉ dùng trong môi trường đã kiểm tra. Dev mặc định không bật WAF; WAF được bật khi `ENABLE_WAF=true` hoặc `STAGE=prod`. Không đổi sang `prod` để thử nghiệm.

## 6. Đọc outputs và cấu hình frontend

Từ root repository, đọc output theo từng stack:

```powershell
aws cloudformation describe-stacks --stack-name cv-portal-dev-compute-and-api --region us-east-1 --query "Stacks[0].Outputs[*].[OutputKey,OutputValue]" --output table
aws cloudformation describe-stacks --stack-name cv-portal-dev-auth-and-edge --region us-east-1 --query "Stacks[0].Outputs[*].[OutputKey,OutputValue]" --output table
aws cloudformation describe-stacks --stack-name cv-portal-dev-ai-pipeline --region us-east-1 --query "Stacks[0].Outputs[*].[OutputKey,OutputValue]" --output table
```

Dùng các output `ApiUrlOutput`, `UserPoolId`, `UserPoolClientId`, `CognitoDomainOutput` và `WebSocketUrlOutput` để cấu hình tương ứng `VITE_API_URL`, `VITE_COGNITO_USER_POOL_ID`, `VITE_COGNITO_CLIENT_ID`, `VITE_COGNITO_DOMAIN`, `VITE_REGION` và `VITE_WS_URL`. Giá trị `VITE_*` là cấu hình public được nhúng vào frontend; không đặt secret/password/token vào đó.

Build frontend:

```powershell
Set-Location ..
npm run build --prefix frontend
```

Nếu dùng AWS Amplify Hosting, kết nối repository/branch trong Amplify Console, cấu hình build settings và các biến public `VITE_*` trước khi build. Xác nhận callback/logout URL Cognito khớp domain thật. Amplify app/hosting không được tạo bởi danh sách năm CDK stacks; kiểm tra tài nguyên Amplify riêng trước khi xóa.

## 7. Seed dữ liệu và xác minh dịch vụ

`node scripts/seed-data.cjs` tạo `scripts/seed-payload.json` và chạy dry-run. Có thể ghi trực tiếp vào bảng mặc định `cv-portal-dev-main-table` khi thêm `--write`; thao tác này làm thay đổi dữ liệu AWS. Chỉ dùng với bảng dev đã xác nhận và sau khi có phê duyệt phù hợp:

```powershell
node scripts/seed-data.cjs
```

Không thêm `--write` trong lần chạy đầu. Kiểm tra Cognito callback URL, SES verified identity, API health output, CloudWatch Logs và Step Functions trước khi thực hiện walkthrough. Ảnh tham khảo:

![Các CloudFormation stacks đã triển khai](images/aws-cloudformation-stacks-phase2.png)

![API Gateway routes cho Applications](images/aws-apigateway-applications-routes.png)

![Các item DynamoDB](images/aws-dynamodb-items-phase2.jpg)

![Danh sách Lambda functions](images/aws-lambda-functions-phase2.jpg)

![Amplify app trong console](images/aws-amplify-console-deployed.png)

![Frontend trên Amplify Hosting](images/aws-amplify-hosting-live.png)
