# CURRICULUM VITAE - ROBIN FOSTER

**Target Role:** Staff Backend Engineer  
**Contact:** robin.foster@example.com | Portland, Oregon, USA  
**Portfolio:** https://example.com/robin-foster-systems

---

## PROFESSIONAL SUMMARY
Staff Backend Engineer with 12 years of experience designing, building, and operating APIs, data services, and event-driven systems. Combines deep TypeScript and Node.js expertise with production experience in AWS Lambda, DynamoDB, SQS, Step Functions, and observability. Leads architecture reviews, supports incident response, mentors engineers, and translates reliability goals into tested service behavior.

## TECHNICAL SKILLS
- **Languages:** TypeScript, JavaScript, Python, SQL, Bash.
- **Backend:** Node.js, REST API design, schema validation, asynchronous processing, event contracts.
- **AWS:** Lambda, API Gateway, DynamoDB, S3, SQS, Step Functions, EventBridge, KMS, CloudWatch.
- **Data:** PostgreSQL, DynamoDB single-table design, Redis, data migrations, retention policies.
- **Reliability:** idempotency, retries, dead-letter queues, runbooks, SLOs, incident reviews.
- **Security:** JWT authorization, IAM least privilege, encryption, audit logs, threat modeling.
- **Delivery:** AWS CDK, Terraform, GitHub Actions, Docker, Jest, Playwright.

## PROFESSIONAL EXPERIENCE

### Staff Backend Engineer - Redwood Commerce
*February 2020 - Present | Portland, Oregon*
- Led the design of TypeScript services for order lifecycle, catalog search, account management, and customer notifications.
- Built Lambda APIs with explicit Zod schemas, consistent error responses, pagination, correlation IDs, and tenant-aware authorization.
- Designed DynamoDB single-table access patterns for order metadata, audit events, customer preferences, and workflow locks.
- Introduced conditional writes and idempotency keys for payment callbacks and order state transitions.
- Implemented SQS-based processing with bounded exponential backoff, DLQs, and documented redrive procedures.
- Coordinated long-running workflows with Step Functions, using explicit timeouts, retry classifiers, and failure recovery branches.
- Added dashboards for API p95 latency, function errors, queue age, throttles, and workflow execution failures.
- Reduced duplicate notification events by 91 percent after adding a durable idempotency record and replay tests.
- Led migration of 24 endpoints from a monolithic service to smaller Lambda handlers without breaking API contracts.
- Reviewed security boundaries with application and infrastructure teams; removed wildcard permissions from three roles.
- Established a production readiness checklist that covered alarms, retention, rollback plans, and ownership.
- Mentored six engineers and facilitated weekly design reviews for data model changes.

### Senior Software Engineer - Harborline Logistics
*May 2016 - January 2020 | Vancouver, Washington*
- Developed Node.js services for shipment tracking, warehouse event ingestion, and partner API integrations.
- Built REST endpoints and background workers that handled bursts of carrier events and occasional duplicate deliveries.
- Added request validation and replay-safe processing for webhook events from external carriers.
- Optimized PostgreSQL queries and added indexes for shipment status history and customer-facing search.
- Built a queue-based document processor for manifests and customs forms, with retry and quarantine workflows.
- Introduced structured JSON logs and request IDs across API and worker services.
- Partnered with operations to define a 30-minute recovery target for the most important shipment workflow.
- Documented service dependencies, operational ownership, and escalation procedures.

### Software Engineer - Cascade Media Systems
*June 2012 - April 2016 | Eugene, Oregon*
- Built internal APIs and data import jobs using JavaScript, Python, and PostgreSQL.
- Maintained user-facing account features and administrative tools for content teams.
- Wrote automated tests for authorization, validation, and data migration behavior.
- Participated in on-call rotations and resolved production issues with support from senior engineers.
- Worked with designers and analysts to translate reporting requirements into stable API responses.

## EDUCATION AND CERTIFICATIONS
- Bachelor of Science in Computer Science - Oregon State University, 2012.
- AWS Certified Developer - Associate.
- AWS Certified Solutions Architect - Associate.
- Completed professional coursework in distributed systems, secure API design, and technical leadership.

## SELECTED PROJECTS

### Replay-Safe Order Processing
Designed an event-driven order workflow using API Gateway, Lambda, DynamoDB, SQS, and Step Functions. Each event carries a stable business key. Conditional writes prevent duplicate state changes, and replay tools require an explicit operator reason that is written to the audit log.

### Document Ingestion and Review
Built an upload pipeline that accepts PDF files into a restricted S3 quarantine prefix. The service validates file size and PDF magic bytes before starting extraction. OCR output is stored separately from the original document, sensitive fields are redacted before scoring, and temporary artifacts use lifecycle expiration.

### Operational Readiness Program
Worked with service owners to define SLOs, dashboard requirements, alarm thresholds, and escalation guides. For high-impact services, teams run a game day covering queue backlog, provider throttling, permission errors, and recovery from a failed deployment.

## ADDITIONAL EXPERIENCE
- Presented internal workshops on idempotency, asynchronous API design, and effective CloudWatch dashboards.
- Participated in hiring interviews and wrote role-relevant technical exercises with clear scoring rubrics.
- Contributed small fixes to open-source TypeScript validation and testing utilities.
- Comfortable documenting trade-offs for cost, latency, availability, data retention, and operator effort.

## TEST FIXTURE NOTES
Synthetic multi-page Staff Engineer profile for PDF parsing and asynchronous Textract coverage. The content intentionally spans multiple sections and pages; use `StartDocumentTextDetection` for the multi-page test path. Expected rubric range: 88-95/100 for a senior or staff backend role.