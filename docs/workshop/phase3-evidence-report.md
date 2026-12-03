# Báo cáo Nghiệm thu Phase 3 — Pipeline AI Step Functions, WebSocket Real-time & Giao diện Đánh giá

> **Ngày nghiệm thu:** 27/11/2026
> **Môi trường:** `dev` (`us-east-1` · Account `145443242997`)
> **Kiến trúc:** Pure Serverless v12.0 (Zero-VPC / Zero-Cost Network)

---

## 1. Tổng quan Hạ tầng AWS đã Triển khai

Toàn bộ 5 AWS CDK Stacks đã được triển khai đồng bộ tại Region `us-east-1`:

| Stack Name | Trạng thái | Thành phần chính thuộc Phase 3 |
| :--- | :--- | :--- |
| `cv-portal-dev-auth-and-edge` | `UPDATE_COMPLETE` | Cognito User Pool `us-east-1_1IWwqg45P`, App Client `7tlfcur7qimvia9lmdjfj6t061`, 3 RBAC groups |
| `cv-portal-dev-storage-and-queue` | `UPDATE_COMPLETE` | S3 Quarantine + GuardDuty Malware Protection (`9ad0ce3d5e032ffa6b86`), DynamoDB `cv-portal-dev-main-table`, SQS `cv-portal-dev-cv-queue` & DLQ, KMS CMK |
| `cv-portal-dev-ai-pipeline` | `UPDATE_COMPLETE` | Step Functions `cv-portal-dev-ai-screening`, EventBridge Rule (`NO_THREATS_FOUND`), EventBridge Pipe (`BatchSize: 1`), WebSocket API `cpg87klg98`, 4 pipeline Lambdas + 3 WS Lambdas |
| `cv-portal-dev-compute-and-api` | `UPDATE_COMPLETE` | REST API `https://sxqs2khy1j.execute-api.us-east-1.amazonaws.com/dev`, Lambda `cv-portal-dev-ai-review` (9 endpoints AI/Review/Talent Pool), `applications` (`DOC#` pointer + GuardDuty tag fallback) |
| `cv-portal-dev-observability` | `UPDATE_COMPLETE` | CloudWatch Dashboard `cv-portal-dev-system-dashboard`, Alarms `cv-portal-dev-sfn-executions-failed`, `cv-portal-dev-dlq-not-empty`, `cv-portal-dev-api-5xx-spike` |

### Endpoints & ARNs Nghiệm thu
- **State Machine ARN:** `arn:aws:states:us-east-1:145443242997:stateMachine:cv-portal-dev-ai-screening`
- **WebSocket WSS URL:** `wss://cpg87klg98.execute-api.us-east-1.amazonaws.com/dev`
- **REST API Base URL:** `https://sxqs2khy1j.execute-api.us-east-1.amazonaws.com/dev`
- **Amplify Hosting URL:** `https://main.d20bcjcz3jcxrj.amplifyapp.com` (đã cấu hình biến `VITE_WS_URL`)

---

## 2. Thiết kế Prompt Bedrock & Lý do Kỹ thuật

### 2.1. Cấu trúc System Prompt & User Prompt (`backend/shared/ai/prompts.ts`)
- **Model sử dụng:** `us.anthropic.claude-haiku-4-5-20251001-v1:0` qua AWS Bedrock Runtime `ConverseCommand`.
- **Cấu hình suy luận:** `temperature: 0.1`, `maxTokens: 4096` (không truyền `topP` đồng thời vì Claude 4.5 từ chối khi có cả hai tham số).
- **Rubric 100 điểm chuẩn hóa:**
  - `technicalSkills` (`maxScore: 40`)
  - `workExperience` (`maxScore: 30`)
  - `educationCertifications` (`maxScore: 15`)
  - `softSkillsPresentation` (`maxScore: 15`)
  - Ngưỡng `matchLevel`: `STRONG_MATCH` (`>= 80`), `POTENTIAL_MATCH` (`60–79`), `NOT_MATCH` (`< 60`).
- **Chống Prompt Injection (NFR-SEC-04):** Dữ liệu JD và CV đã khử PII được escape cặp thẻ `<` / `>` qua `escapeXmlTags()` và cô lập hoàn toàn trong `<job_description>` và `<candidate_cv>`. System Prompt quy định rõ mọi mệnh lệnh bên trong hai thẻ XML này chỉ được xem là dữ liệu thụ động; nếu phát hiện gian lận prompt injection, hệ thống tự động trừ `softSkillsPresentation` về `0` điểm và ghi nhận vào `areasForImprovement`.
- **Khử PII In-Memory (`backend/shared/ai/pii-redactor.ts`):** Trước khi lưu Claim-Check `verified/{applicationId}/sanitized.txt` lên S3 và gửi sang Bedrock, các trường tên ứng viên (có dấu và không dấu), email, số điện thoại, địa chỉ và URL hồ sơ cá nhân được thay thế bằng token ẩn danh (`[CANDIDATE_NAME]`, `[PHONE_REDACTED]`, `[EMAIL_REDACTED]`, `[ADDRESS_REDACTED]`, `[PROFILE_URL_REDACTED]`).
- **Kiểm soát bất biến toán học & Tự sửa lỗi (`backend/shared/ai/evaluation-schema.ts` & `bedrock-client.ts`):**
  - `AIEvaluationSchema` (Zod) kiểm tra tổng 4 tiêu chí phải khớp chính xác `totalScore`, từng tiêu chí không vượt `maxScore`, `matchLevel` khớp ngưỡng điểm, `keyStrengths` và `areasForImprovement` có từ 1–5 phần tử, `executiveSummary` từ 20–1000 ký tự, `suggestedInterviewQuestions` có 2–5 câu hỏi.
  - Nếu phản hồi đầu tiên sai định dạng JSON hoặc vi phạm ràng buộc Zod, `scoreCv()` tự động gửi kèm thông báo lỗi cho Bedrock để tự sửa tối đa 1 lần. Nếu vẫn thất bại, hàm ném `InvalidAiOutputError` để Step Functions chuyển sang nhánh Fallback `ManualReview` (`NEEDS_MANUAL_REVIEW`).

### 2.2. Lý do giới hạn độ dài đầu ra trong Prompt
Khi chấm điểm bằng tiếng Việt, văn bản UTF-8 nhiều dấu tiêu tốn nhiều token đầu ra hơn tiếng Anh. Sau lần chạy thử nghiệm thực tế đầu tiên, việc bổ sung hướng dẫn giới hạn độ dài trực tiếp vào `SYSTEM_PROMPT` (`analysis` 2–3 câu tối đa 450 ký tự, `keyStrengths` 2–5 mục, `areasForImprovement` 1–5 mục, `executiveSummary` dưới 800 ký tự, `suggestedInterviewQuestions` 2–5 câu) kết hợp nâng `maxTokens` lên `4096` đã giúp Bedrock trả về JSON hợp lệ ngay từ lần gọi đầu tiên (`latencyMs` ~7.7s–8.1s, `outputTokens` ~1.450 tokens).

---

## 3. Kết quả Kiểm thử E2E Thực tế trên AWS (27/11/2026)

### 3.1. Kiểm thử Unit Test & Build Local
- **Backend Unit Tests (`npm test --prefix backend`):** **38/38 PASS** (`ai.test.js`, `pipeline.test.js`, `index.test.js` cho `ai-review`, `applications`, `jobs`, `users`, `health`, `tenant-guard`, `response`).
- **Typecheck (`tsc --noEmit`):** PASS 100% trên `backend`, `frontend` và `infra`.
- **Frontend Production Build (`npm run build --prefix frontend`):** Build Vite thành công trong 1.66s.

### 3.2. Kết quả Thực thi Live trên AWS (`us-east-1`)

| Kịch bản | Tài nguyên / Mã thực thi | Kết quả đo được | Tiêu chí DoD M3 |
| :--- | :--- | :--- | :--- |
| **1. Luồng chuẩn 6 bước + WebSocket Push** | Job `job_DE6D2361AD2349D9` (`AWS Cloud Solutions Architect`) · App `app_1795792121869_er5mal` · Doc `doc_1795792120374_foch4n` · SFN `4a192a81-2434-56ee-8d46-4902bb039b23` | `SUCCEEDED` (`ScreeningCompleted`) trong **22.6 giây** từ lúc nộp đơn. Điểm AI: **78/100 (`POTENTIAL_MATCH`)** (`technicalSkills: 32/40`, `workExperience: 23/30`, `educationCertifications: 12/15`, `softSkillsPresentation: 11/15`). Cả Candidate và Recruiter đều nhận đủ 3 khung WebSocket `EXTRACTING -> SCORING -> COMPLETED`. Candidate không thấy `suggestedInterviewQuestions`, Recruiter thấy đầy đủ. | Đạt DoD #1 (`< 30-60s`, không cần reload) |
| **2a. Chống xử lý trùng (`Idempotency`)** | Gửi lại sự kiện GuardDuty `NO_THREATS_FOUND` cùng `documentId` và `versionId = aMV6kE3NYzO38nsQAIY5nWHLirPZeoiB` vào `cv-portal-dev-cv-queue` · SFN `77de72da-595e-5c31-b5bc-1159c6182fb2` | `SUCCEEDED` tại trạng thái **`AlreadyProcessed`** trong **0.44 giây** (`skip: true`), chặn bởi `ConditionExpression` trên DynamoDB, không gọi lại Textract hay Bedrock. | Đạt DoD #2 |
| **2b. Thoát an toàn khi thiếu `DOC#`** | Sự kiện S3 cho key `doc_nonexistent_e2e_test.pdf` · SFN `acd9548e-a0df-57f8-84e6-370d3f90ba35` | `SUCCEEDED` tại trạng thái **`NoApplicationFound`** sau vòng retry `ResolveAndLock`, không kích hoạt lỗi Step Functions. | Đạt ổn định pipeline |
| **3a. Fallback CV ít nội dung + Chấm thủ công** | CV `06-low-text-manual-review.pdf` (`76 ký tự`) · Job `job_7C6DCAD567F14D93` · App `app_1795791718892_wz75sw` · SFN `739eb535-3d31-5df1-8c99-d6b6a0a7359d` | Textract hoàn tất, `CheckConfidence` phát hiện `charCount < 200` -> rẽ nhánh **`RoutedToManualReview`** (`NEEDS_MANUAL_REVIEW`) trong **12.5 giây**. Recruiter gọi `POST /reviews` chấm tay (`32+24+12+12 = 80/100`, `STRONG_MATCH`, `scoredBy: HUMAN`), đẩy WebSocket `COMPLETED` ngay lập tức và ghi `AUDIT#` (`MANUAL_REVIEW_SCORED`). | Đạt DoD #3 |
| **3b. Fallback khi AI trả JSON không hợp lệ** | App `app_1795791673181_186l07` (trước khi tăng `maxTokens`) · SFN `d724850a-d44e-5bee-9203-e6894928a629` | `InvalidAiOutputError` được nhánh Catch bắt và đẩy về **`RoutedToManualReview`** (`NEEDS_MANUAL_REVIEW`) kèm WebSocket Push thay vì làm thất bại luồng. | Đạt DoD #3 |
| **4. Re-score dùng Cache + Talent Pool + Skill Gap** | `POST /rescore` trên `app_1795792121869_er5mal` · SFN `9e3833b5-ff66-4a84-8009-03c234bdd796` | `POST /rescore` trả `202 Accepted` (`remainingRescoresThisHour: 2`). Pipeline tái sử dụng `verified/{appId}/sanitized.txt` bỏ qua Textract, hoàn tất `EVAL#v002` trong **13.3 giây** (`78/100`). `POST /talent-pool` trả `201 Created`, `GET /skill-gap-analytics` trả tổng hợp `topGaps` chính xác. | Đạt mở rộng Phase 3 |

### 3.3. Trạng thái CloudWatch Alarms sau Kiểm thử
- `cv-portal-dev-sfn-executions-failed`: `OK`
- `cv-portal-dev-dlq-not-empty`: `OK` (DLQ có `0` message)

---

## 4. Troubleshooting & Bài học Kinh nghiệm (Dùng cho Lab Guide Phase 6)

1. **`States.ReferencePathConflict` khi EventBridge Pipes kích hoạt Step Functions:**
   - **Hiện tượng:** Khi SQS đi qua `EventBridge Pipes` tới Step Functions, payload đầu vào là một mảng JSON (`[{...}]`). Cấu hình `.addCatch(..., { resultPath: '$.errorInfo' })` trên state đầu tiên (`ResolveAndLock`) gây lỗi `Unable to apply step "errorInfo" to input [...]`.
   - **Cách khắc phục:** Sử dụng `resultPath: sfn.JsonPath.DISCARD` cho các nhánh `.addCatch` trên state đầu tiên nhận trực tiếp payload từ Pipes, hoặc dùng Input Transformer trong Pipes để mở gói bản ghi đầu tiên.

2. **Claude Haiku 4.5 cắt cụt JSON tiếng Việt tại `maxTokens: 2500` và vượt giới hạn Zod:**
   - **Hiện tượng:** Phản hồi tiếng Việt chi tiết tiêu tốn nhiều token hơn dự kiến khiến JSON bị cắt cụt ở cuối, đồng thời mô hình sinh 8 mục trong `areasForImprovement` dù `AIEvaluationSchema` giới hạn tối đa 5 mục.
   - **Cách khắc phục:** Tăng `maxTokens` lên `4096` trong `bedrock-client.ts` và ghi rõ ràng buộc số lượng phần tử, số ký tự tối đa của từng trường ngay trong `SYSTEM_PROMPT`.

3. **Ràng buộc `temperature` và `topP` trên Claude 4.5 (`ValidationException`):**
   - **Hiện tượng:** AWS Bedrock đối với dòng Claude 4.5 không cho phép truyền đồng thời cả `temperature` và `topP` trong `inferenceConfig`.
   - **Cách khắc phục:** Chỉ giữ `temperature: 0.1` và loại bỏ hoàn toàn `topP`.

4. **Upload trực tiếp lên S3 bằng `Invoke-WebRequest` trên Windows PowerShell 5.1:**
   - **Hiện tượng:** Lệnh `Invoke-WebRequest -Method Put` trong `scripts/e2e-phase3.ps1` bị treo/lỗi trình phân tích DOM IE trên Windows PowerShell 5.1 nếu thiếu cờ `-UseBasicParsing`.
   - **Cách khắc phục:** Bổ sung `-UseBasicParsing` vào lệnh `Invoke-WebRequest` trong script kiểm thử.

5. **Tách biệt đồng thuận `consentTalentPool` và cấu hình `VITE_WS_URL` trên Amplify:**
   - **Hiện tượng:** Nếu form nộp đơn chỉ gửi `consentAi` mà thiếu `consentTalentPool`, nút "Lưu vào Kho tài năng" sẽ bị API chặn theo quy tắc `BR-POOL-02` (`403 FORBIDDEN`). Ngoài ra, hook `useWebSocketNotifications` sẽ ở trạng thái `disabled` trên bản web live nếu chưa khai báo `VITE_WS_URL` trên AWS Amplify Console.
   - **Cách khắc phục:** Bổ sung checkbox độc lập không bắt buộc cho `consentTalentPool` tại `JobDetail.tsx` và cấu hình đủ `VITE_WS_URL` trong Environment Variables của Amplify App.

---

## 5. Ghi nhận đóng regression local (03/12/2026)

- Sau các thay đổi kiểm thử tại `d330dd8` (Phase 3) và `e9c26ea` (Phase 4), toàn bộ backend local đạt **62/62 test PASS**.
- Sau hardening hạ tầng tại `d5f1271`, `npm test` của infra (TypeScript build và CDK synth) PASS.
- Đây là xác nhận kiểm thử local cho các commit nêu trên; **không chạy AWS deployment hoặc live E2E cho diff mới này**. Kết quả live trong báo cáo này vẫn chỉ áp dụng cho đợt nghiệm thu ngày **27/11/2026**.
