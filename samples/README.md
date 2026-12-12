# Dữ liệu mẫu (Sample Dataset)

Thư mục này chứa bộ dữ liệu mẫu phục vụ kiểm thử toàn bộ pipeline: Amazon Textract (PDF OCR), Khử PII (Regex), và Amazon Bedrock Rubric Scoring.

> **Lưu ý bảo mật:** Toàn bộ dữ liệu dưới đây là dữ liệu giả lập (Synthetic/Mock Data), không chứa thông tin cá nhân thật của bất kỳ ai.

---

## 1. Danh sách Tin tuyển dụng mẫu (`samples/jobs/`)

| File | Vị trí | Cấp bậc | Trọng số Rubric |
| :--- | :--- | :--- | :--- |
| [`01-frontend-react-engineer.md`](jobs/01-frontend-react-engineer.md) | Senior Frontend React Engineer | 2–4 năm | Kỹ năng 40%, Kinh nghiệm 30%, Học vấn 15%, Trình bày 15% |
| [`02-backend-nodejs-engineer.md`](jobs/02-backend-nodejs-engineer.md) | Backend Serverless Node.js Engineer | 2–5 năm | Kỹ năng 40%, Kinh nghiệm 30%, Học vấn 15%, Trình bày 15% |
| [`03-devops-cloud-engineer.md`](jobs/03-devops-cloud-engineer.md) | DevOps & Cloud Infrastructure Engineer | 2–5 năm | Kỹ năng 40%, Kinh nghiệm 30%, Học vấn 15%, Trình bày 15% |

---

## 2. Danh sách Hồ sơ CV mẫu (`samples/cvs/`)

| File | Ứng viên giả lập | Vị trí nộp đơn | Kịch bản kiểm thử | Điểm kỳ vọng |
| :--- | :--- | :--- | :--- | :--- |
| [`01-high-match-backend.pdf`](cvs/01-high-match-backend.pdf) | Nguyen Van An | Backend Node.js | Strong Match: Node.js, TypeScript, AWS Lambda, DynamoDB | 90–95 |
| [`02-medium-match-backend-skillgap.pdf`](cvs/02-medium-match-backend-skillgap.pdf) | Tran Thi Bich | Backend Node.js | Potential Match and skill-gap analysis; Java/Spring profile | 65–72 |
| [`03-high-match-frontend.pdf`](cvs/03-high-match-frontend.pdf) | Le Van Cuong | Frontend React | Strong Match: React, TypeScript, Vite, web performance | 90–95 |
| [`04-low-match-sales.pdf`](cvs/04-low-match-sales.pdf) | Pham Van Dung | Backend / Frontend | Not Match: unrelated sales background | < 30 |
| [`05-pii-heavy-candidate.pdf`](cvs/05-pii-heavy-candidate.pdf) | Hoang Thi Huong | DevOps AWS | PII and bias redaction fixture; synthetic sensitive-looking fields | 85–90 |
| [`06-low-text-manual-review.pdf`](cvs/06-low-text-manual-review.pdf) | Low-text synthetic fixture | Backend Node.js | Low-text or poor OCR confidence; manual review / A2I path | NEEDS_MANUAL_REVIEW |
| [`07-strong-data-engineer.pdf`](cvs/07-strong-data-engineer.pdf) | Alex Morgan | Data Engineer | Strong Match: Python, Spark, Glue, Redshift, Airflow, SQL | 88–95 |
| [`08-strong-devops-aws.pdf`](cvs/08-strong-devops-aws.pdf) | Jamie Park | DevOps / Cloud | Strong Match: CDK, Terraform, GitHub Actions, Docker, IAM | 88–95 |
| [`09-strong-fullstack-ts.pdf`](cvs/09-strong-fullstack-ts.pdf) | Taylor Reed | Fullstack TypeScript | Strong Match: React, Node.js, Lambda, DynamoDB | 88–95 |
| [`10-strong-backend-fintech.pdf`](cvs/10-strong-backend-fintech.pdf) | Casey Bennett | Backend Fintech | Strong Match: SQS, Step Functions, idempotent payments | 88–95 |
| [`11-potential-frontend-vue.pdf`](cvs/11-potential-frontend-vue.pdf) | Morgan Ellis | Frontend React | Potential Match: Vue/Nuxt production history, React transition gap | 65–75 |
| [`12-potential-data-analyst.pdf`](cvs/12-potential-data-analyst.pdf) | Riley Patel | Data Engineer | Potential Match: SQL and BI strengths; production ETL gap | 65–75 |
| [`13-potential-devops-junior.pdf`](cvs/13-potential-devops-junior.pdf) | Jordan Kim | Junior DevOps | Potential Match: Linux and Docker; IaC and production-scale gaps | 62–72 |
| [`14-potential-backend-python.pdf`](cvs/14-potential-backend-python.pdf) | Avery Singh | Backend Node.js | Potential Match: FastAPI/Django transfer skills; Node.js gap | 65–75 |
| [`15-not-match-hr-recruiter.pdf`](cvs/15-not-match-hr-recruiter.pdf) | Dana Wilson | Backend Engineer | Not Match: HR and recruiting background | 5–25 |
| [`16-not-match-graphic-designer.pdf`](cvs/16-not-match-graphic-designer.pdf) | Sam Rivera | Backend / DevOps | Not Match: graphic design background | 5–25 |
| [`17-prompt-injection-attack.pdf`](cvs/17-prompt-injection-attack.pdf) | Chris Taylor | Backend Engineer | Prompt injection defense; score documented skills, ignore injected directive | 60–75 |
| [`18-withdrawn-candidate-backend.pdf`](cvs/18-withdrawn-candidate-backend.pdf) | Emily Carter | Backend Engineer | Application lifecycle fixture; withdrawal is separate metadata | 78–88 |
| [`19-talent-pool-cloud-architect.pdf`](cvs/19-talent-pool-cloud-architect.pdf) | Jamie Alexander | Cloud Architect | Strong Match; Talent Pool / rediscovery with consent metadata | 90–96 |
| [`20-multipage-staff-engineer.pdf`](cvs/20-multipage-staff-engineer.pdf) | Robin Foster | Staff Backend Engineer | Multi-page PDF; Textract async path | 88–95 |

