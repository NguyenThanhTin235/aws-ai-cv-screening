# Báo cáo đối chiếu chi phí thực tế và dự toán

- **Ngày kiểm tra:** 15/12/2026
- **AWS account:** `145443242997`
- **Region kiểm tra tài nguyên:** `us-east-1`
- **Phạm vi:** hậu kiểm chỉ đọc sau CDK deploy ngày 15/12/2026; Cost Explorer MTD là account-wide và chưa phân bổ được riêng cho workload `cv-portal`.
- **Nguồn dự toán:** [cost-estimation.md](cost-estimation.md), lập theo AWS Pricing Calculator ngày 30/10/2026.

## Tóm tắt điều hành

1. Cost Explorer MTD `2026-12-01..2026-12-16` (`End` độc quyền) được đánh dấu `Estimated=true`. Tổng tự cộng từ nhóm service là `-$0.0000024585` (làm tròn `$0.00`); đây là dữ liệu account-wide trong tháng chưa hoàn tất, không phải hóa đơn chốt.
2. Các service có amount khác 0 chủ yếu gồm AWS Data Transfer `-$0.0196008297`, ECR `$0.0169159989`, EC2 - Other `$0.0026777663`, RDS `$0.0000069615`, cùng một số khoản âm rất nhỏ. Data Transfer âm bù các khoản dương; nguyên nhân không được xác định.
3. `aws ce list-cost-allocation-tags --status Active` trả về **0** tag active. Không thể phân bổ MTD riêng cho `cv-portal`.
4. Hậu kiểm sau deploy: 31 Lambda `cv-portal-dev-` (bao gồm custom-resource handlers), 0 hàm gắn VPC, 0 NAT Gateway. Có 25 application Lambda log groups retention 14 ngày; 8 log group phụ là CDK custom-resource handlers.
5. Cost Explorer account-wide gần `$0.00` không chứng minh Workshop đạt mục tiêu `<$2.00/tháng`; cũng không so sánh trực tiếp được với kịch bản AWS Pricing Calculator khi tải và Bedrock assumptions khác nhau.

## Đối chiếu Cost Explorer với dự toán

Các khoảng ngày dưới đây dùng ngày kết thúc `End` độc quyền theo API Cost Explorer.

| Kỳ / kịch bản | Cost Explorer, nhóm theo dịch vụ | Dự toán hiện có | Diễn giải |
|---|---:|---:|---|
| MTD 01–16/12/2026, `Estimated=true` | Tổng tự cộng các nhóm service: `-$0.0000024585` (làm tròn `$0.00`), account-wide | Workshop target: `<$2.00/tháng` | Không có active cost allocation tags; amount có Data Transfer âm và không thể quy riêng cho `cv-portal`. |
| AWS Pricing Calculator Demo, 100 CV/tháng | Không phải hóa đơn thực tế | `$18.63/tháng` | Bedrock assumptions và mức tải khác với Workshop target; không dùng Cost Explorer account-wide hiện tại để chứng minh mục tiêu `<$2.00`. |
| AWS Pricing Calculator Production SMB, 2.000 CV/tháng | Không phải hóa đơn thực tế | `$28.08/tháng` | Kịch bản production riêng; phần Bedrock trong dự toán là `$11.70/tháng`. |

Mục tiêu Workshop `<$2.00/tháng`, Demo `$18.63/tháng` (100 CV/tháng) và Production SMB `$28.08/tháng` (2.000 CV/tháng) là ba kịch bản khác nhau. Hai mức Demo/Production là số AWS Pricing Calculator, không phải hóa đơn; dự toán tính Bedrock `$11.70/tháng` cho mỗi kịch bản. Workshop dùng ít CV hơn và chủ động không chạy 50 CV qua Bedrock/Textract; Free Tier, thời gian đo và workload cũng khác. MTD account-wide `Estimated=true`, không có tag active, nên không xác nhận được target riêng của Workshop.

### Dịch vụ có số tiền khác 0 được trả về

- **Tháng 12 MTD (`Estimated=true`):** AWS Data Transfer `-$0.0196008297`; ECR `$0.0169159989`; EC2 - Other `$0.0026777663`; RDS `$0.0000069615`; KMS `-$0.000001288`; Secrets Manager `-$0.0000010336`; Amplify `-$0.0000000331`; S3 `-$0.0000000008`. Tổng tự cộng các nhóm là `-$0.0000024585`.
- Amount âm của Data Transfer chiếm phần lớn tổng ròng âm. Bằng chứng hiện có không xác định nguyên nhân khoản âm; không gán khoản này cho refund, credit hay điều chỉnh cụ thể.

Cost Explorer trả về Data Transfer âm. Bằng chứng đã thu thập không xác định nguyên nhân của khoản âm, nên báo cáo không gán khoản này cho credit, refund hay điều chỉnh cụ thể. Các khoản khác nhỏ hơn `$0.0001` không liệt kê ở trên.

## AWS Budgets đang hoạt động

| Tên budget | Hạn mức tháng | ActualSpend | ForecastedSpend | Ngưỡng thông báo trả về |
|---|---:|---:|---:|---|
| `Car-Service` | $40 | $0.00 | $43.183 | Actual: 25%, 50%, 100% |
| `MonthlyCostBudget-ap-southeast-1-1796096367787-VyegqWfOujFf` | $45 | $0.00 | $43.183 | Actual: 80%; forecast: 100% |
| `cv-portal-monthly-budget` | $10 | $0.00 | $43.183 | Actual: 50%, 80% |

Người dùng xác nhận budget `Car-Service` $40/tháng thuộc một dự án khác dùng chung account; chỉ `cv-portal-monthly-budget` $10/tháng là của `cv-portal`. Cả ba budget không có `CostFilters` và cùng hiển thị forecast `$43.183`, nên đây là forecast dùng chung ở cấp account, không thể quy toàn bộ cho `cv-portal`. Budget `$45` không được quy cho `cv-portal` trong báo cáo này.

Các trạng thái budget/notification được trả về là `HEALTHY`/`OK`. Budget `cv-portal-monthly-budget` có ngưỡng thông báo `ACTUAL` 50% và 80%, nhưng không có ngưỡng `FORECASTED`. Kết quả `describe-notifications-for-budget` không có thông tin subscriber/email, do đó chưa xác minh được người nhận hoặc việc gửi email thực tế.

**Theo dõi:** xác minh forecast account-wide `$43.183`, subscriber và việc gửi thông báo trong AWS Billing Console; không xem đó là vượt dự toán riêng của `cv-portal`.

## Tài nguyên và cấu hình FinOps được kiểm tra trực tiếp

### Mạng và WAF

- NAT Gateway tại `us-east-1`: **0**.
- VPC: chỉ có default VPC `vpc-06df35c7b45251ab2`; không thấy VPC ứng dụng riêng.
- Lambda `cv-portal-dev-`: **31 hàm** (bao gồm CDK custom-resource handlers), **0** hàm có VPC/Subnet configuration.
- NAT Gateway `us-east-1`: **0**. WAF không được deploy trong lần cập nhật này; WAF synth-only `ENABLE_WAF=true` đạt 2/2 nhưng cấu hình dev mặc định tắt WAF.
- Mã cấu hình stage `dev`; WAF chỉ bật khi `ENABLE_WAF=true` hoặc stage là `prod` ([environment.ts](../../infra/config/environment.ts#L47-L56)).

### Vòng đời lưu trữ và log

Bucket `cv-portal-dev-quarantine-145443242997` có các rule đã bật:

- Hủy multipart upload chưa hoàn tất sau 1 ngày.
- Xóa object trong `quarantine/error/` sau 1 ngày.
- Xóa object trong `verified/` sau 90 ngày.

DynamoDB table `cv-portal-dev-main-table` có TTL **ENABLED** trên thuộc tính `expire_at`.

### Ngoại lệ S3 Standard-IA

Giữ lifecycle hiện tại: S3 Standard rồi xóa object trong `verified/` sau 90 ngày; không chuyển sang Standard-IA sau 30 ngày. Lý do FinOps được chủ dự án chốt: CV PDF dưới 128 KB, nhỏ hơn kích thước tối thiểu tính phí của Standard-IA, nên transition không mang lại lợi ích chi phí cho workload này. Quarantine/error tiếp tục hết hạn sau 1 ngày.

Sau deploy có **25/25 application Lambda log groups** đã xác nhận retention 14 ngày: 24 log groups nằm dưới prefix `/aws/lambda/cv-portal-dev-` và một log group custom name của `cv-assistant` (`cv-portal-dev-compute-and-api-CvAssistantLogGroup32E8A4C9-tBUAS7sdPSmd`).

Ngoài ra có 8 log group prefixed thuộc CDK custom-resource handlers, không phải Lambda ứng dụng: 4 log group `LogRetention` được CDK giữ 1 ngày; 4 log group của `CustomS3AutoDeleteObject`/`BucketNotificationsHandler` không cấu hình `retentionInDays`. Đây là các handler hạ tầng phụ, được ghi nhận riêng; không tính vào 25 application log groups.

## Kiểm soát chi phí ở cấp mã nguồn

Các mục dưới đây là bằng chứng từ code, không phải số đo billing:

- **Tái sử dụng văn bản đã khử định danh khi chấm lại:** resolve kiểm tra `verified/<applicationId>/sanitized.txt` và trả lại key đã có để đi tiếp sang bước scoring, thay vì chạy lại OCR khi file tồn tại ([resolve/index.ts](../../backend/functions/pipeline/resolve/index.ts#L109-L153)).
- **Giới hạn chấm lại:** tối đa 3 lần mỗi giờ trên mỗi hồ sơ; bộ đếm có TTL một giờ trong DynamoDB ([ai-review/index.ts](../../backend/functions/api/ai-review/index.ts#L524-L552)). Đây là giới hạn cho thao tác rescore, không phải giới hạn tổng số lần gọi AI trên toàn hệ thống.
- **Bedrock:** model mặc định là Claude Haiku 4.5; scoring đặt `maxTokens=4096`, `temperature=0.1` và có một lần tự sửa khi đầu ra không qua kiểm tra schema ([bedrock-client.ts](../../backend/shared/ai/bedrock-client.ts#L11-L12), [bedrock-client.ts](../../backend/shared/ai/bedrock-client.ts#L120-L175)). Lần thử lại có thể phát sinh thêm token; cần theo dõi usage thực tế.
- **Giới hạn đầu ra prompt:** yêu cầu JSON hợp lệ, giới hạn độ dài một số trường và số câu hỏi đề xuất ([prompts.ts](../../backend/shared/ai/prompts.ts#L43-L52)).

## Kết luận và khuyến nghị

1. **Theo dõi forecast đúng phạm vi:** forecast `$43.183` hiện là mức dùng chung account, không phải chi phí riêng của `cv-portal`; dùng cost allocation tags hoặc scope phù hợp để theo dõi riêng trước khi kết luận về ngân sách dự án.
2. **Đối chiếu budget với tài liệu:** tài liệu dự toán mô tả budget Demo $10 và Production $35. Người dùng xác nhận budget `Car-Service` $40 thuộc dự án khác; chỉ `cv-portal-monthly-budget` $10 là của `cv-portal`. Không quy budget $45 cho dự án này khi chưa xác minh; đối chiếu cấu hình và thông báo trong Billing Console.
3. **Log retention:** 25/25 application Lambda log groups đã đặt retention 14 ngày; 8 log group CDK custom-resource handlers được liệt kê riêng ở trên.
4. **Tách chi phí theo ứng dụng:** kiểm tra và bật cost allocation tags phù hợp (ví dụ project/stage), sau đó dùng báo cáo theo tag để so sánh workload `cv-portal-dev` với dự toán. Hiện số liệu account-wide và khoản Data Transfer âm khiến việc đối chiếu riêng ứng dụng chưa đáng tin cậy.
5. **Hợp nhất mục tiêu Workshop:** giải thích rõ vì sao Phase 5 đặt mục tiêu dưới $2/tháng trong khi Calculator Demo 100 CV/tháng là $18.63/tháng; nêu rõ giả định về CV, Bedrock, Free Tier và khoảng thời gian đo trước khi chốt kết quả.
6. **Theo dõi unit cost:** sau khi có cost allocation và dữ liệu số CV đã xử lý, tính chi phí trên mỗi CV từ usage thực tế; không suy ra unit cost từ kỳ billing hiện tại gần $0.

## Phương pháp và giới hạn

- Hậu kiểm read-only sau CDK deploy: `Cost Explorer`, cost allocation tags, S3 lifecycle, DynamoDB TTL, Lambda/VPC, CloudWatch Logs, EC2 NAT và WAFv2 tại account/region nêu đầu báo cáo. Việc deploy được ghi riêng trong [phase5-evidence-report.md](../workshop/phase5-evidence-report.md).
- Cost Explorer MTD `2026-12-01..2026-12-16` là `Estimated=true`; ngày End độc quyền.
- Cost Explorer được nhóm theo service, không theo tag ứng dụng; hiện 0 Cost Allocation Tags Active. Tổng nhóm dịch vụ có khoản âm và không khẳng định được chi phí riêng của ứng dụng.
- Không có thay đổi budget trong quá trình hậu kiểm.

## Nguồn nội bộ

- [Dự toán chi phí](cost-estimation.md)
- [Kế hoạch kiểm thử Phase 5](../plan/phase-5-testing.md#L8-L8)
- [Cấu hình môi trường và WAF](../../infra/config/environment.ts#L47-L56)
- [Resolve/rescore cache](../../backend/functions/pipeline/resolve/index.ts#L109-L153)
- [Giới hạn rescore](../../backend/functions/api/ai-review/index.ts#L524-L552)
- [Cấu hình Bedrock scoring](../../backend/shared/ai/bedrock-client.ts#L120-L175)
- [Ràng buộc đầu ra AI](../../backend/shared/ai/prompts.ts#L43-L52)
