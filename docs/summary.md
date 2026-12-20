# Cloud Job — Cloud Recruitment Platform Powered by Automated AI Resume Screening

**Cloud Job** is a recruitment website built for Cloud Computing roles (Cloud Engineer, DevOps, SysOps, Solutions Architect). Candidates can search jobs, store multiple CV versions, upload PDF resumes, and receive AI-powered CV improvement suggestions; recruiters get automated resume reading, 100-point scoring, real-time candidate ranking, and built-in data privacy controls running entirely on AWS.

---

## Problem Statement

As hiring demand grows for specialized Cloud roles such as Cloud Engineer, DevOps, SysOps, and Solutions Architect, traditional manual resume screening faces four major hurdles:

1. **Application Overload:** A typical hiring cycle attracts 100 to 300 resumes scattered across emails or basic forms. Opening, reading, sorting, and taking notes manually takes roughly 15 to 25 hours per open position.
2. **Slow Candidate Turnaround:** Applicants frequently wait 1 to 3 weeks for initial feedback, increasing drop-off rates and losing strong candidates to competing employers.
3. **Inconsistent Evaluations:** Without a shared scoring rubric, dispersed notes make objective comparisons difficult and prone to bias or fatigue-related mistakes.
4. **High Commercial ATS Costs:** Commercial recruitment SaaS platforms typically charge $100 to $500 USD/month, which is costly for small teams, startups, or short-term hiring drives.

### Target Objectives

- **Automate Initial Screening:** Reduce reading and scoring time per resume from several minutes to **under 60 seconds** (live AWS testing on Nov 27, 2026 finished in **22.6 seconds** from submission to scored result), cutting 80% – 90% of manual reading work.
- **Standardize Objective Scoring:** Apply a **100-point rubric** tied to each job posting, with **default weights** of Technical Skills (40 points), Work Experience (30 points), Education & Certifications (15 points), and Soft Skills & Presentation (15 points); recruiters can customize these weights to match each role's hiring needs. Results are grouped into three levels: **Strong Match** (80+ points), **Potential Match** (60 – 79 points), and **Not Match** (under 60 points).
- **Real-Time Updates:** Show live processing progress and scoring results directly in the browser without refreshing the page.
- **Cost-Efficient Operations:** Pay only for actual usage with zero idle servers and **$0.00/month** in fixed networking overhead.

---

## Proposed Solution

**Cloud Job** is a fully serverless recruitment platform on AWS with two automated AI workflows: (1) an **AI Screening Pipeline** that scores and ranks candidate resumes against each job posting, and (2) an **AI CV Assistant** that helps candidates review general CVs, check fit against target jobs, and generate tailored CV versions.

### User Roles and Permissions

The platform serves **three main user roles** managed through **Amazon Cognito**:

- **Candidate:** Searches jobs, manages profile and multi-version CV Vault, uploads PDF resumes, tracks both hiring status and AI screening progress, uses the AI CV Assistant, views skill gaps, manages data-processing consents, and requests personal data export or deletion.
- **Recruiter:** Manages company profile and invites internal HR teammates (each company can only view its own data), publishes/edits/closes job postings with customizable 100-point rubrics, reviews the candidate leaderboard, uses the 3-column side-by-side review screen (original PDF, AI analysis, and internal notes), scores low-confidence resumes manually, triggers controlled re-scores, and rediscovers consenting past applicants in the Talent Pool.
- **Admin:** Oversees the entire platform (internally separated into sub-levels for super admin, operations, and moderation), views system overview metrics, moderates job postings and articles, manages accounts and permissions, monitors system health/alerts/AI progress, resolves stalled applications, approves personal data deletion requests, manages website content, and reviews cost reports.

### Five Core Design Principles

1. **Fully Serverless Infrastructure:** No virtual machines or always-on database servers. Every component runs on managed AWS services that scale automatically with hiring volume and remain highly available.
2. **Zero Fixed Private-Network Overhead:** Avoids custom private networks, NAT Gateways, and private endpoints (which cost at least **$91.25/month** for 1 Availability Zone to **$149.65/month** for 2 Availability Zones at published `us-east-1` / `us-east-2` rates assuming 730 hours/month for 1 NAT Gateway and 8 interface endpoints, excluding public IPv4 and per-GB data fees). The Dec 15, 2026 AWS check confirmed 0 functions attached to a VPC and 0 NAT Gateways. All service calls travel over encrypted HTTPS with least-privilege permissions.
3. **Separate Fast Actions from Heavy AI Work:** Everyday actions like browsing jobs, viewing details, and submitting applications respond immediately, while PDF reading, AI scoring, and notifications run asynchronously across three separate queues so spikes never freeze the website:
   - Screening queue (with a dedicated error-holding queue) for recruiter resume evaluations.
   - Candidate CV analysis queue so heavy AI reviews and rewrites never hit browser timeouts.
   - Centralized notification queue for in-app alerts, emails, and operational notices.
4. **Built-In Data Safety and Responsible AI:**
   - **Quarantine and Malware Scanning:** Uploads use temporary 5-minute links restricted to PDF files up to 5 MB. Every file lands in a quarantined storage area and is automatically scanned by **Amazon GuardDuty** before any AI step runs.
   - **Personal Information Masking:** Before sending resume text to the AI scorer, the system automatically masks names (accented and unaccented), emails, phone numbers, addresses, and profile links to protect privacy and reduce scoring bias.
   - **Protection Against Hidden Instructions in CVs:** Job descriptions and resume contents are strictly framed as passive reference data. If a resume tries to inject instructions telling the AI to assign a high score, the system ignores them, sets Soft Skills & Presentation to 0, and flags the warning for HR review.
   - **Automatic Result Verification:** Every AI response is checked to ensure the four criteria sum to the total score and follow the required format. If an output is invalid, the AI gets one self-correction attempt; if it still fails, the application is routed to manual HR review instead of showing bad data.
   - **User Privacy Controls:** Candidates give separate consent for AI screening and Talent Pool storage, and can export their personal data or request account deletion/anonymization at any time.
5. **Unified Language Across the Stack:** The website interface, backend logic, and cloud infrastructure definitions are all written in TypeScript for easier maintenance and fewer integration errors.

### Differences Between Original Proposal and Actual Implementation

To remain transparent, the table below summarizes adjustments made between the initial Proposal and the deployed testing environment:

| Area | Original Proposal | Actual Implementation |
| :--- | :--- | :--- |
| **Content Delivery Network (Amazon CloudFront)** | Unified front door for website, API, and real-time channel | Sits in front of the API to enforce HTTPS and cache public listings (jobs, public content) for 30 seconds. The web app is served directly by **AWS Amplify Hosting**, and real-time updates connect directly to **API Gateway WebSocket**. |
| **Web Application Firewall (AWS WAF v2)** | Global firewall attached to CloudFront | Implemented as a regional firewall attached to the API gateway (blocking common attacks, bad IPs, and limiting traffic to 2,000 requests per 5 minutes). Controlled by an environment toggle: **off by default in testing** to save cost, and verified when switched on for production. |
| **Manual Review Fallback (Human-in-the-Loop)** | Managed Amazon A2I workforce | Built directly as a fallback branch inside the workflow: low-text PDFs or invalid AI outputs automatically move to a manual-review state, notify recruiters on the 3-column review screen, and log an immutable audit trail without incurring external workforce fees. |
| **Account Role Groups** | 3 groups (Candidate, Recruiter, Admin) | Keeps 3 main roles, while internally separating Admin permissions into sub-levels (super admin, operations, moderation) with automatic default role assignment on sign-up. |
| **Extra Features Delivered** | Planned post-MVP | Completed inside the current build: AI CV Assistant with versioning, centralized in-app and email notifications, site config/content management, account/role administration, and cost monitoring. |

---

## End-to-End Workflow

### 1. Sign-In and Application Access

1. Users open **Cloud Job**, hosted and automatically rebuilt on every update via **AWS Amplify Hosting**.
2. During sign-up and sign-in through **Amazon Cognito**, the system automatically creates the user profile, assigns the default role, and attaches role and company details to the session.
3. Data requests pass through **Amazon CloudFront** (enforcing HTTPS and caching public lists for 30 seconds for faster loads) to **Amazon API Gateway**, which verifies login and permissions before invoking backend handlers.
4. In parallel, the browser opens a live **API Gateway WebSocket** connection. The system verifies the user and tracks the active session temporarily so results can be pushed the moment AI finishes.

### 2. Safe PDF Upload and Malware Scanning

1. A candidate selects a job and requests upload permission. The system verifies eligibility and issues a temporary upload link (valid for 5 minutes, PDF only, up to 5 MB).
2. The browser uploads the resume directly into a quarantined **Amazon S3** bucket that blocks all public internet access, enforces encryption with a customer-managed **AWS KMS** key, and retains file versions.
3. When the candidate submits the application (with required AI-screening consent and optional Talent Pool consent), the system atomically saves the application, duplicate-application guard, file link, and consent record.
4. **Amazon GuardDuty** automatically scans every new file placed in quarantine for malware.
5. Clean files trigger **Amazon EventBridge** to place a message onto the main **Amazon SQS** queue. Messages failing after 3 retries move to an error-holding queue (kept for 14 days) so other resumes are never blocked.
6. **EventBridge Pipes** pulls clean resumes one at a time and starts the automated AI workflow in **AWS Step Functions**.

### 3. Automated AI Reading and Scoring Workflow

1. **Duplicate Check and Preparation:** The workflow briefly waits if the application record is still settling, then checks whether this resume was already processed. Duplicates exit immediately (measured at **0.44 seconds**) to avoid paying for AI twice. For re-scores with an already cleaned text copy, the workflow skips PDF reading and jumps straight to scoring.
2. **PDF Text Extraction:** The system pushes a "Reading resume" update to the browser, then invokes **Amazon Textract** to extract text across multi-page PDFs directly from quarantine storage.
3. **Privacy Masking and Large-Text Storage:** Extracted text has personal identifiers masked (name, email, phone, address, profile links) and the cleaned text is saved back to **Amazon S3** so large resumes never exceed workflow payload limits.
4. **Text Quality Gate:**
   - If reading confidence is below 80% or text length is under 200 characters (for example blurry scans or corrupted files), the resume routes to **manual HR review** and immediately notifies users in the browser.
   - Otherwise, the status updates to "AI is scoring."
5. **Generative AI Scoring:** The cleaned resume and job requirements (framed separately to block hidden instructions) are sent to **Amazon Bedrock** (**Anthropic Claude Haiku 4.5**). The model returns a 100-point breakdown, key strengths, missing gaps, executive summary, and suggested interview questions. Malformed outputs trigger one automatic self-repair call; persistent failures route to manual review.
6. **Persistence and Ranking:** Scores, match levels, evaluation version, and runtime metrics are saved in **Amazon DynamoDB** to power live candidate leaderboards.
7. **Instant Push and Email Notification:** Results are pushed directly to both candidate and recruiter browsers (suggested interview questions stay hidden from candidates). **Amazon SES** then sends notification emails; in sandbox mode, unverified email addresses are safely skipped and logged without interrupting scoring.

### 4. Supporting Flows for Candidates, Recruiters, and Notifications

1. **Candidate AI CV Assistant:** Candidates can request general CV feedback, job-fit analysis, or targeted CV improvements. Jobs run asynchronously through a dedicated queue, save as versioned resumes, and update the screen when complete.
2. **Recruiter Review and Talent Pool:** Using the 3-column review screen, recruiters inspect the original PDF, AI breakdown, and internal notes side by side. They can score manually (creating a permanent audit entry), request up to 3 re-scores per hour per application (reusing the cleaned text to save cost), view skill-gap summaries, and rediscover consenting past applicants in the Talent Pool.
3. **Centralized Notifications:** Important events (new applications, finished scores, interview invitations, status updates, and system alerts) flow through one notification queue that saves in-app alerts, honors user notification preferences, pushes real-time updates, and sends emails.

### 5. Data Privacy and Operational Monitoring

1. **Data Export and Deletion Requests:** Candidates can export their personal data, revoke consents, or request account deletion. After Admin approval, a dedicated isolated worker (the only function permitted to delete files and disable accounts) permanently removes all resume files and older versions from S3, replaces personal fields in DynamoDB with anonymous placeholders, signs the user out everywhere, and disables their login account.
2. **Monitoring and Incident Recovery:** An **Amazon CloudWatch** dashboard tracks traffic, latency, errors, queue depth, and AI pipeline speed. When an alert triggers, **Amazon SNS** emails operators and posts the alert into the Admin dashboard, where admins can inspect and requeue failed items directly from the web UI.

---

## Additional (Optional)

### Test Results and Acceptance Notes

- **Local Automated Testing (Dec 15, 2026):**
  - Backend functional tests: **135/135 passed**.
  - Line coverage on critical modules: personal info masking **91.67%**, AI scoring client **97.27%**, AI output validator **100%**, AI prompt templates **86.54%**, duplicate-check handler **93.23%**, result persistence **85.19%**.
  - Frontend production build: **passed** (734 modules; minor warning that the main bundle is 516.14 KB versus the 500 KB advisory threshold, noted for future splitting).
  - Infrastructure configuration checks: **9/9 passed**; firewall enabled check: **2/2 passed**.
  - Simulated end-to-end workflow tests: **5/5 passed**; security defense tests: **27/27 passed**.
  - In-memory 50-resume concurrency simulation: **50/50 completed** with zero errors (validates processing logic only, not live AWS network latency).
  - Post-deploy public smoke check on Dec 15, 2026: health endpoint responded normally and listings returned 38 open jobs.
- **Quick Security Scan:** No hard-coded passwords or secret keys were found in tracked source code; a few transitive dependency advisories were noted for upgrading in the next release.
- **Safe Sample Dataset (100% synthetic data, zero real personal info, all PDFs verified valid and under 5 MB):**
  - **20 synthetic PDF resumes:** 6 Strong Match profiles (Backend Node.js, Frontend React, Data Engineer, DevOps AWS, Fullstack TypeScript, Backend Fintech), 5 Potential Match / skill-gap profiles, 3 unrelated Not Match profiles (Sales, HR, Graphic Design), 1 privacy-heavy fixture to test masking, 1 low-text/blurry resume to test manual review, 1 hidden-instruction attack test, 1 withdrawn-application fixture, 1 Cloud Architect Talent Pool fixture with consent metadata, and 1 two-page resume exercising multi-page extraction.
  - **35 sample job postings and 35 mock company IDs**, plus 3 reference job postings using the default 40% / 30% / 15% / 15% weights.
- **Live Testing Waiver Note (Dec 15, 2026):** The project owner waived rerunning authenticated live end-to-end tests, the 3-pass live website demo, and live AWS 50-resume load testing in the final hardening pass to avoid unnecessary AI and OCR charges. Waived items are **not** counted as passed; the latest live AWS execution results are from Nov 10, Nov 27, and Dec 02, 2026 (including **22.6s** full scoring, **0.44s** duplicate blocking, **12.5s** low-text manual review routing with an 80/100 manual score, **13.3s** cached re-score, DLQ redrive back to 0, and full DSR anonymization).

### Key Engineering Lessons

1. **EventBridge Pipes Array Payload:** Messages forwarded from SQS through EventBridge Pipes arrive wrapped as a list, requiring careful error-path handling on the first workflow step to avoid reference conflicts.
2. **Vietnamese AI Output Length:** Accented Vietnamese text consumes more tokens than English and initially caused truncated responses. Raising the output cap to 4,096 tokens and adding concise length guidance solved the issue.
3. **Claude 4.5 Parameter Constraint:** This model version rejects setting both creativity parameters at once; keeping a single low temperature (0.1) yields stable, objective scoring.
4. **CloudFormation Stack Resource Limit:** Each stack is capped at 500 resources. Moving log-retention rules to the observability stack and consolidating grouped API paths kept the main API stack safely under the limit (487 resources).
5. **Email Sandbox Safety:** In **Amazon SES** sandbox mode, emails only deliver to verified addresses. Skipping unverified recipients cleanly with a warning log keeps scoring pipelines healthy.
6. **Separate Talent Pool Consent:** Providing a dedicated optional consent checkbox prevents permission errors when recruiters save consenting applicants into the Talent Pool.

### Key Risks and Mitigations

| Risk | Impact | Likelihood | Prevention | Contingency |
| :--- | :---: | :---: | :--- | :--- |
| AI model access unavailable in target region | High | Medium | Verify and request access early in Northern Virginia (`us-east-1`). | Keep prompts adaptable to alternate models if needed. |
| Email sandbox delivery limits on AWS SES | Medium | High | Pre-verify test and demo email addresses. | Skip unverified email delivery with logging so scoring never fails. |
| Corrupted, blurry, or low-text PDFs | Medium | Medium | Accept PDFs up to 5 MB only; check OCR confidence and minimum length. | Route to manual HR review or isolate failures in the error queue. |
| Hidden instructions embedded in CV text | Medium | Low | Separate resume text from evaluator instructions; validate structure; run 27 security tests. | Ignore injected directives, zero out presentation score, and flag HR. |
| Unexpected cloud spending | Medium | Low | $10/month budget alert, 3 re-scores/hour/application cap, reuse cleaned text, 14-day log retention, 90-day CV expiry, firewall off by default in testing. | Tear down all deployed resources after testing to return spend to $0.00. |

---

## AWS Service Responsibilities

| AWS Service | Category | Role in Cloud Job |
| :--- | :--- | :--- |
| **Amazon Cognito** | Identity & Permissions | Handles sign-up and sign-in for 3 main roles (Candidate, Recruiter, Admin with internal sub-levels), storing company association and account status. |
| **AWS WAF v2** | Firewall | Protects the API against common web attacks, malicious IPs, and traffic spikes (up to 2,000 requests/5 min); toggleable and off by default in testing. |
| **AWS KMS** | Encryption | Manages a customer-owned rotating encryption key protecting S3 files, DynamoDB data, SQS queues, and stored secrets. |
| **Amazon S3** | File Storage | Holds quarantined PDF resumes (public access blocked, encrypted, versioned, auto-expiring errors after 1 day and processed resumes after 90 days) and 90-day audit logs. |
| **Amazon GuardDuty** | Malware Scanning | Automatically scans every uploaded CV in quarantine before allowing downstream AI processing. |
| **Amazon DynamoDB** | Database | Stores companies, jobs, user profiles, applications, AI scores, duplicate locks, live sessions, audit logs, and notifications; scales on demand and cleans expired temporary items. |
| **Amazon SQS (with DLQs)** | Message Queues | Three separate main/error queue pairs (14-day error retention after 3 retries): resume screening, AI CV assistant, and centralized notifications. |
| **AWS Secrets Manager** | Secret Storage | Stores encrypted sensitive application configuration securely. |
| **Amazon EventBridge** | Event Routing | Filters clean-scan notifications from GuardDuty and forwards them to the screening queue. |
| **EventBridge Pipes** | Queue-to-Workflow Bridge | Pulls clean resumes sequentially from SQS and starts Step Functions executions automatically. |
| **AWS Step Functions** | AI Orchestrator | Coordinates duplicate check, PDF extraction, privacy masking, quality gating, AI scoring, saving, real-time push, and email with retries and manual-review fallback. |
| **Amazon Textract** | Document Text Extraction | Reads text automatically from multi-page PDF resumes without manual retyping. |
| **Amazon Bedrock** | Generative AI | Runs Anthropic Claude Haiku 4.5 for 100-point scoring, interview question suggestions, Talent Pool matching, and candidate CV improvements. |
| **Amazon API Gateway** | API & Live Push | Serves authenticated, rate-limited business APIs and maintains two-way live connections to push updates straight to browsers. |
| **Amazon CloudFront** | Content Delivery Network | Fronts the API with HTTPS and 30-second caching on public listings for faster responses. |
| **AWS Lambda** | Serverless Compute | Executes all backend logic without managing servers: auth hooks, jobs, companies, applications, AI pipeline, CV assistant, notifications, data deletion, admin, and monitoring (25 app functions; 31 including deployment helpers). |
| **Amazon SES** | Email Delivery | Sends screening updates, Talent Pool invites, verification codes, and system notifications. |
| **Amazon CloudWatch** | Monitoring & Logs | Collects logs (14-day retention), displays traffic/latency/error dashboards, and triggers alerts on failures or queue backlogs. |
| **Amazon SNS** | Alert Forwarding | Delivers CloudWatch alarm notifications by email and feeds them into the Admin dashboard. |
| **AWS CloudTrail** | Audit Trail | Records management actions across the AWS account for security review (90-day retention). |
| **AWS X-Ray** | Execution Tracing | Traces timing and failures across steps in the Step Functions AI pipeline. |
| **AWS Amplify Hosting** | Web Hosting | Automatically builds and hosts the web frontend on updates with standard browser security headers. |
| **AWS Budgets & Cost Explorer** | Cost Management | Tracks monthly spend ($10/month budget alert at 50% and 80%) and supplies cost metrics inside the Admin portal. |
| **Amazon A2I (Proposal)** | Manual Review | Listed in the initial Proposal as the fallback option; implemented natively as a Step Functions manual-review branch paired with the 3-column HR screen to avoid extra managed workforce fees. |

---

## Cost

### 1. AWS Pricing Calculator Estimates (Oct 30, 2026)

Two official **AWS Pricing Calculator** scenarios were produced (**$0.00** upfront cost in both):

- **Demo / Workshop Scenario:** 5 job postings, **100 resumes/month** (avg. 2 pages each = 200 OCR pages), 2,500 API calls, 5 live sessions/day, 150 emails, 1 GB malware scan, 0.5 GB storage, firewall off.
- **Production SMB Scenario:** 50 job postings, **2,000 resumes/month** (4,000 OCR pages), 50,000 API calls, 55 live sessions/day (10,000 messages), 3,000 emails, 4 GB malware scan, 5 GB storage, firewall on.
- *Region & AI assumption note:* Both exported estimates use Ohio (`us-east-2`) pricing while the testing environment is deployed in Northern Virginia (`us-east-1`). Both share the same Bedrock throughput assumption (1 req/min, 1 hr/day, 2,500 input and 800 output tokens per resume), producing $11.70/month in each file.

| AWS Service | Demo (100 CVs/mo) | SMB (2,000 CVs/mo) | Plain Explanation |
| :--- | :---: | :---: | :--- |
| Amazon Bedrock (Claude Haiku 4.5) | $11.70 | $11.70 | AI evaluation inference (shared throughput assumption). |
| Amazon Textract | $0.30 | $6.00 | Reading text from 200 pages (Demo) vs. 4,000 pages (SMB). |
| AWS Amplify Hosting | $1.27 | $2.87 | Web app builds, storage, and page delivery bandwidth. |
| Amazon CloudWatch | $1.31 | $2.82 | System logs (2 GB Demo / 5 GB SMB) and alarms. |
| AWS Step Functions | $1.90 | $0.30 | Directly from the two AWS Pricing Calculator exports. |
| Amazon DynamoDB | $0.50 | $1.25 | On-demand database reads/writes and storage. |
| AWS KMS | $1.06 | $1.15 | 1 dedicated encryption key ($1.00 fixed/mo) plus usage. |
| Amazon GuardDuty | $0.11 | $0.79 | Malware scanning for 1 GB (Demo) vs. 4 GB (SMB). |
| AWS Secrets Manager | $0.40 | $0.40 | 1 stored secret configuration. |
| Amazon SES | $0.01 | $0.30 | Sending 150 emails (Demo) vs. 3,000 emails (SMB). |
| Amazon S3 | $0.04 | $0.23 | 0.5 GB (Demo) vs. 5 GB (SMB); processed CVs expire after 90 days. |
| Amazon API Gateway | $0.01 | $0.19 | Business API calls and live push messages. |
| AWS WAF | $0.00 | $0.03 | Off in Demo; on in SMB for 50,000 requests. |
| Amazon SQS | $0.00 | $0.02 | Largely covered by 1M free requests/month. |
| Amazon EventBridge | $0.00 | $0.02 | Clean-scan routing and queue-to-workflow bridge. |
| Amazon Cognito | $0.01 | $0.01 | Nearly free below 50,000 monthly active users. |
| AWS Lambda | $0.00 | $0.00 | Fully within AWS monthly Free Tier. |
| Amazon CloudFront | $0.00 | $0.00 | Fully within AWS monthly Free Tier transfer limits. |
| Internal transfer, CloudTrail, IAM, A2I | $0.00 | $0.00 | Free under standard AWS terms; no paid A2I workforce used. |
| **Total Monthly Cost** | **$18.63 / mo** | **$28.08 / mo** | **Upfront: $0.00; Annual: $223.56 (Demo) / $336.96 (SMB)** |

*(Note: Individual rounded 2-decimal rows in Demo sum to $18.62, a $0.01 internal rounding difference in AWS Pricing Calculator; SMB sums exactly to $28.08.)*

### 2. Cost per Resume and Comparison with Traditional Setup

- **Average Cost per Resume (2,000 CVs/month):** $28.08 / 2,000 = **~$0.014 USD/CV** (roughly **350 VND/resume** at 25,400 VND/USD).
  - Share breakdown: AI scoring ~42%, PDF text reading ~21%, monitoring & web hosting ~20%, database & encryption ~10%, security/API/email ~7%.
  - Compared with manual HR reading (5–10 minutes/CV, ~15,000 – 30,000 VND in staff time), this cuts initial screening cost by **over 98%**.
- **Comparison Against Traditional Private-Network (VPC) Setup** *(published AWS pricing in `us-east-1` / `us-east-2`, 730 hours/month, excluding public IPv4 at $0.005/hr and per-GB data fees)*:
  - **1 NAT Gateway:** $0.045/hr × 730 hrs = **$32.85/month** (plus $0.045/GB data processing).
  - **8 Interface VPC Endpoints (AWS PrivateLink):** $0.01/hr/AZ × 730 hrs = **$7.30/endpoint/AZ/month** (plus $0.01/GB data processing) for SQS, Textract, Bedrock Runtime, Step Functions, Secrets Manager, CloudWatch Logs, SES, and KMS (S3 and DynamoDB offer free Gateway Endpoints) — totaling **$58.40/month** (1 AZ) or **$116.80/month** (2 AZs).
  - **Total Fixed Network Overhead Avoided:** **$91.25/month** ($1,095.00/year, 1 AZ) to **$149.65/month** ($1,795.80/year, 2 AZs) even at zero resumes, compared to **$0.00/month** fixed networking cost here.
  - Official pricing sources: [Amazon VPC Pricing](https://aws.amazon.com/vpc/pricing/) and [AWS PrivateLink Pricing](https://aws.amazon.com/privatelink/pricing/).
