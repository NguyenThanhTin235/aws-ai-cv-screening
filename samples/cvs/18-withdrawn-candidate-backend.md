# CURRICULUM VITAE - EMILY CARTER

**Target Role:** Backend Engineer  
**Contact:** emily.carter@example.com | Madison, Wisconsin, USA  
**Portfolio:** https://example.com/emily-carter-backend

---

## PROFESSIONAL SUMMARY
Backend Engineer with 4 years of experience building TypeScript services and internal workflow APIs. Skilled in Node.js, DynamoDB, SQS, validation, and automated testing. This CV represents a lifecycle test fixture for verifying that application withdrawal state is kept separate from AI scoring results.

## TECHNICAL SKILLS
- **Languages:** TypeScript, JavaScript, SQL.
- **Backend:** Node.js, REST APIs, request validation, OpenAPI.
- **AWS:** Lambda, DynamoDB, S3, SQS, CloudWatch.
- **Quality:** Jest, integration tests, GitHub Actions, structured logs.
- **Security:** JWT authorization, least-privilege roles, data minimization.

## PROFESSIONAL EXPERIENCE

### Backend Engineer - Birchwood Scheduling
*May 2022 - Present | Madison, Wisconsin*
- Built TypeScript Lambda handlers for appointment and notification workflows.
- Used DynamoDB conditional updates to prevent duplicate reservation actions.
- Added SQS retry and dead-letter handling for email delivery tasks.
- Developed Jest tests for role checks, state transitions, and invalid payloads.
- Added trace IDs and CloudWatch metrics to reduce debugging time.

### Software Engineer - Capitol Systems
*July 2020 - April 2022 | Madison, Wisconsin*
- Maintained Node.js APIs for account profiles and document metadata.
- Implemented schema validation and paginated database reads.
- Assisted in a migration from scheduled jobs to event-driven workers.

## EDUCATION
- Bachelor of Science in Computer Science - University of Wisconsin-Madison, 2020.

## SELECTED PROJECT
Implemented a notification worker with SQS, Lambda, and DynamoDB records. The worker used a stable event identifier to make retries safe.

## TEST FIXTURE NOTES
Synthetic CV for an application whose application state is configured separately as `WITHDRAWN` under `BR-STATE-02`. Withdrawal is application lifecycle metadata, not a reason to alter or expose this CV. Expected technical rubric range: 78-88/100.