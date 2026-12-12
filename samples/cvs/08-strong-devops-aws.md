# CURRICULUM VITAE - JAMIE PARK

**Target Role:** Senior DevOps and Cloud Engineer  
**Contact:** jamie.park@example.com | Seattle, Washington, USA  
**Portfolio:** https://example.com/jamie-park-cloud

---

## PROFESSIONAL SUMMARY
Cloud and DevOps Engineer with 7 years of experience building secure, observable AWS platforms. Strong background in AWS CDK, Terraform, GitHub Actions, Docker, IAM, CloudWatch, and incident management. Balances developer productivity with reliable change controls and measurable operating costs.

## TECHNICAL SKILLS
- **Infrastructure as code:** AWS CDK with TypeScript, Terraform, CloudFormation.
- **Containers and delivery:** Docker, ECS, GitHub Actions, CodeBuild, artifact promotion.
- **AWS:** IAM, Lambda, API Gateway, S3, DynamoDB, CloudWatch, KMS, SQS, Route 53.
- **Security:** least privilege, OIDC federation, secrets rotation, image scanning, audit trails.
- **Operations:** SLOs, dashboards, runbooks, incident response, cost allocation tags.

## PROFESSIONAL EXPERIENCE

### Senior DevOps Engineer - Ridgeway Software
*January 2021 - Present | Seattle, Washington*
- Built reusable CDK constructs for Lambda, API Gateway, event queues, alarms, and log retention across 22 services.
- Replaced long-lived CI credentials with GitHub Actions OIDC roles and scoped deployment permissions by environment.
- Standardized Terraform modules for network, identity, and data resources; required plan review before production apply.
- Implemented staged delivery with automated tests, artifact signing, canary alarms, and rollback runbooks.
- Built CloudWatch service dashboards for latency, throttling, queue depth, and Step Functions execution outcomes.
- Reduced alert noise by 40 percent by adding ownership metadata and actionable alarm descriptions.
- Led incident reviews and completed follow-up actions for IAM over-permission, failed deploys, and capacity limits.
- Added budget notifications and project tags to improve monthly service cost attribution.

### Cloud Engineer - Cedar Labs
*July 2018 - December 2020 | Portland, Oregon*
- Containerized internal tools with Docker and delivered them through ECS and automated GitHub Actions workflows.
- Created Terraform modules for S3 encryption, DynamoDB backup policies, and CloudWatch retention.
- Wrote Python and Bash utilities to validate deployments and inventory resources without modifying production.
- Documented disaster recovery procedures and verified restore exercises with service owners.

## EDUCATION AND CERTIFICATIONS
- Bachelor of Science in Information Systems - University of Washington, 2018.
- AWS Certified Solutions Architect - Professional.
- HashiCorp Certified Terraform Associate.

## SELECTED ACHIEVEMENT
Moved 16 repositories to a common delivery platform with reproducible builds and deployment approvals. Median recovery time after a failed release fell from 52 minutes to 18 minutes.

## TEST FIXTURE NOTES
Synthetic Strong Match cloud profile. Expected rubric range: 88-95/100 for a DevOps or Cloud Engineer job.