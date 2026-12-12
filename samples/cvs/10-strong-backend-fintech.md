# CURRICULUM VITAE - CASEY BENNETT

**Target Role:** Senior Backend Engineer, Financial Services  
**Contact:** casey.bennett@example.com | Chicago, Illinois, USA  
**Portfolio:** https://example.com/casey-bennett-backend

---

## PROFESSIONAL SUMMARY
Backend Engineer with 7 years of experience building high-integrity financial APIs and event-driven services. Expert in Node.js, TypeScript, SQS, Step Functions, DynamoDB transactions, idempotency, and operational controls. Focuses on correctness, auditability, and safe recovery from partial failures.

## TECHNICAL SKILLS
- **Languages:** TypeScript, JavaScript, SQL, Python.
- **Backend:** Node.js, REST APIs, schema validation, event-driven architecture.
- **AWS:** Lambda, SQS, Step Functions, DynamoDB, EventBridge, KMS, CloudWatch.
- **Reliability:** idempotency keys, transactional outbox, bounded retries, DLQs, replay tools.
- **Security:** OAuth, JWT, IAM least privilege, encryption, immutable audit records.

## PROFESSIONAL EXPERIENCE

### Staff Backend Engineer - LedgerNorth
*February 2021 - Present | Chicago, Illinois*
- Designed payment orchestration services processing 2.4 million monthly transactions with a 99.97 percent successful completion rate.
- Implemented idempotency keys and conditional DynamoDB writes to prevent duplicate transfers during client retries.
- Used SQS FIFO queues and Step Functions to coordinate authorization, settlement, reconciliation, and notification steps.
- Added exponential backoff for transient provider errors and DLQs with controlled, auditable replay procedures.
- Created append-only event records and reconciled ledger totals daily against settlement files.
- Built TypeScript service libraries for request validation, trace IDs, error taxonomy, and structured CloudWatch logging.
- Reduced incident investigation time by 32 percent with execution history links and transaction-level dashboards.
- Led threat modeling and improved IAM policies by replacing wildcard actions with resource-scoped permissions.

### Backend Engineer - Summit Payments
*July 2017 - January 2021 | Minneapolis, Minnesota*
- Built Node.js APIs for account onboarding, payment status, and merchant configuration.
- Migrated batch reconciliation from cron hosts to SQS-triggered Lambda workers.
- Added integration tests for duplicate callbacks, delayed events, and malformed provider responses.
- Collaborated with compliance teams on retention windows and audit evidence.

## EDUCATION AND CERTIFICATIONS
- Bachelor of Science in Software Engineering - University of Minnesota, 2017.
- AWS Certified Developer - Associate.

## SELECTED PROJECT
Built a replay-safe settlement pipeline with SQS, Step Functions, and DynamoDB. Every state transition records a stable idempotency key, a correlation ID, and an auditable result.

## TEST FIXTURE NOTES
Synthetic Strong Match financial backend profile. Expected rubric range: 88-95/100 for a Node.js backend role.