# 06. Dọn dẹp tài nguyên

## Mục tiêu và cảnh báo

Thực hiện cleanup sau khi lab/demonstration được chủ tài khoản chấp thuận. Các lệnh xóa có thể làm mất dữ liệu vĩnh viễn. Đầu tiên xác nhận account, Region, stage, stack names, bucket/table names và backup cần giữ. Không chạy lệnh cleanup trên account dùng chung hoặc production.

Trong cấu hình CDK hiện tại, `dev` dùng `RemovalPolicy.DESTROY` và một số bucket bật `autoDeleteObjects`; `prod` dùng `RETAIN`. Việc xóa stack không đảm bảo hóa đơn về 0 ngay lập tức: billing data cập nhật trễ và có thể còn tài nguyên ngoài CDK.

## 1. Chốt phạm vi và sao lưu

```powershell
aws sts get-caller-identity
aws configure list
$env:AWS_REGION = "us-east-1"
$env:STAGE = "dev"
Push-Location infra
npx cdk ls
Pop-Location
```

Xác nhận account là sandbox dự kiến. Ghi lại outputs cần thiết, log/audit evidence và dữ liệu cần giữ. Nếu cần lưu CV/result, export hoặc backup bằng quy trình có phê duyệt trước khi xóa.

## 2. Kiểm kê S3 trước khi xóa

Lấy bucket name từ `QuarantineBucketNameOutput` trong `cv-portal-dev-storage-and-queue`. Kiểm tra object và phiên bản trước khi teardown. Không dùng lệnh recursive delete cho tất cả bucket trong account.

```powershell
aws s3api list-objects-v2 --bucket <bucket-name> --region us-east-1
aws s3api list-object-versions --bucket <bucket-name> --region us-east-1
```

Nếu versioning được bật, xóa marker và versions theo quy trình đã review. CDK dev bucket có thể được cấu hình auto-delete khi stack bị xóa; vẫn phải kiểm tra object/version state và xác nhận nội dung không cần giữ.

## 3. Xóa CDK stacks

Dependency order của app là storage/queue, auth/edge, AI pipeline, compute/API, observability. Thực hiện reverse dependency: observability, compute/API, AI pipeline, auth/edge, rồi storage/queue. Có thể dùng CDK để xử lý stack set, nhưng đọc danh sách và xác nhận prompt trước khi tiếp tục:

```powershell
Set-Location infra
$env:STAGE = "dev"
$env:AWS_REGION = "us-east-1"
npx cdk ls
npx cdk destroy --all
```

Không thêm `--force` trong hướng dẫn mặc định. Dừng nếu CLI cho thấy stack/resource ngoài phạm vi dự kiến hoặc bất kỳ dữ liệu nào cần giữ. Không đặt `STAGE=prod` khi chạy lệnh này.

## 4. Kiểm tra tài nguyên ngoài CDK

Sau destroy, kiểm tra từng dịch vụ ở đúng Region/account:

```powershell
aws cloudformation list-stacks --region us-east-1 --stack-status-filter CREATE_COMPLETE UPDATE_COMPLETE UPDATE_ROLLBACK_COMPLETE --query "StackSummaries[?contains(StackName, 'cv-portal-dev')].[StackName,StackStatus]" --output table
aws s3api list-buckets --query "Buckets[*].Name" --output table
aws dynamodb list-tables --region us-east-1 --output table
aws lambda list-functions --region us-east-1 --query "Functions[?starts_with(FunctionName, 'cv-portal-dev-')].FunctionName" --output table
aws logs describe-log-groups --region us-east-1 --log-group-name-prefix "/aws/lambda/cv-portal-dev-" --query "logGroups[*].logGroupName" --output table
```

Các lệnh trên chỉ liệt kê; đối chiếu tên và owner trước mọi thao tác xóa thủ công. Kiểm tra cả log group tên custom, các CDK custom-resource log groups, S3 Malware Protection plan nếu được tạo ngoài stack, và các CloudWatch resources còn lại.

Amplify Hosting nếu được tạo riêng cần được rà soát/xóa riêng trong Amplify Console sau khi xác nhận app/branch không còn dùng. Không xóa SES identity, AWS Budgets hoặc shared resources của account chỉ để đạt số dư bằng 0; chúng có thể phục vụ project khác.

## 5. Xác nhận billing

Sau khi xác minh không còn tài nguyên thuộc Workshop, theo dõi Cost Explorer/Billing Console qua thời gian để nhận các khoản phát sinh trễ. Cost Explorer account-wide có thể chứa chi phí từ dự án khác; không coi số liệu account-wide là chi phí của riêng `cv-portal`. Mục tiêu cleanup là không còn tài nguyên Workshop tính phí, không phải cam kết hóa đơn tức thời bằng 0.00 USD.
