# CURRICULUM VITAE - JAMIE ALEXANDER

**Target Role:** Principal Cloud Architect  
**Contact:** jamie.alexander@example.com | Atlanta, Georgia, USA  
**Portfolio:** https://example.com/jamie-alexander-cloud

---

## PROFESSIONAL SUMMARY
Cloud Architect with 11 years of experience designing secure, resilient AWS platforms for data and SaaS products. Deep expertise in serverless architecture, event-driven integration, IAM, cost controls, migration planning, and architecture review. Interested in reusable platform patterns and mentoring engineering teams.

## TECHNICAL SKILLS
- **AWS:** Lambda, API Gateway, DynamoDB, S3, SQS, EventBridge, Step Functions, Bedrock, KMS.
- **Architecture:** serverless, event-driven systems, multi-account governance, disaster recovery.
- **Infrastructure:** AWS CDK, Terraform, CloudFormation, policy-as-code.
- **Security:** IAM least privilege, threat modeling, encryption, audit evidence, identity federation.
- **Operations:** SLO design, CloudWatch, incident management, FinOps, cost allocation.

## PROFESSIONAL EXPERIENCE

### Principal Cloud Architect - Blue Summit Platforms
*January 2020 - Present | Atlanta, Georgia*
- Defined serverless reference architectures used by 14 product teams and reviewed production readiness.
- Migrated document workflows from scheduled compute to S3 events, SQS, Step Functions, and Lambda.
- Designed DynamoDB access patterns and recovery plans for multi-tenant customer workloads.
- Standardized CDK constructs for encryption, retention, alarms, DLQs, and least-privilege permissions.
- Led threat modeling and remediation for cross-tenant authorization and sensitive-data handling.
- Built cost dashboards with workload tags and per-transaction usage metrics.
- Facilitated game days for regional service disruption, queue backlogs, and downstream throttling.
- Mentored 20 engineers in observability, infrastructure review, and safe rollout practices.

### Senior Cloud Engineer - Oakline Digital
*May 2015 - December 2019 | Charlotte, North Carolina*
- Designed event-driven AWS services for order processing, customer messaging, and analytics.
- Introduced asynchronous workflows with SQS and Step Functions, including bounded retries and dead-letter handling.
- Replaced long-lived credentials with federated deployment roles and scoped permissions.
- Authored migration plans from legacy VMs to managed serverless services with staged cutover and rollback.
- Improved API availability by adding idempotency controls and dependency-specific circuit limits.

### Systems Engineer - Pine River Technology
*June 2012 - April 2015 | Raleigh, North Carolina*
- Supported Linux services, backup processes, network monitoring, and deployment automation.
- Wrote Python and Bash tools to standardize host configuration and collect operational evidence.
- Participated in incident response and documented post-incident improvements.

## EDUCATION AND CERTIFICATIONS
- Master of Science in Computer Science - Georgia Institute of Technology, 2015.
- Bachelor of Science in Computer Engineering - University of North Carolina at Charlotte, 2012.
- AWS Certified Solutions Architect - Professional.
- AWS Certified Security - Specialty.
- FinOps Certified Practitioner.

## SELECTED ARCHITECTURE PROJECT
Designed a document intelligence platform that accepts uploads to an encrypted S3 quarantine bucket, validates object metadata, dispatches work through SQS, and coordinates OCR and scoring with Step Functions. The design includes an idempotency ledger, bounded retries, DLQ redrive controls, per-stage metrics, and retention policies. A read-only security review confirmed that each function had only the permissions required by its task.

## TALENT POOL TEST FIXTURE
This synthetic profile is intended for the Talent Pool and AI Talent Rediscovery scenario. Test metadata should set `consent_pool=true` only after explicit user consent and use a new job description for rediscovery. Expected rubric range: 90-96/100 for a principal AWS cloud architecture role.