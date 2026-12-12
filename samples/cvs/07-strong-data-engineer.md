# CURRICULUM VITAE - ALEX MORGAN

**Target Role:** Senior Data Engineer  
**Contact:** alex.morgan@example.com | Austin, Texas, USA  
**Portfolio:** https://example.com/alex-morgan-data

---

## PROFESSIONAL SUMMARY
Data Engineer with 6+ years of experience designing reliable cloud data platforms and analytics products. Builds batch and streaming pipelines with Python, Spark, SQL, AWS Glue, Redshift, and Airflow. Experienced in data quality, privacy controls, cost-aware partitioning, and production incident response.

## TECHNICAL SKILLS
- **Languages:** Python, SQL, Scala, Bash.
- **Data processing:** Apache Spark, PySpark, AWS Glue, Apache Airflow, Kafka.
- **AWS:** S3, Glue, Redshift, Lambda, Step Functions, CloudWatch, IAM, KMS.
- **Analytics:** dimensional modeling, dbt, incremental loads, data contracts, dashboard datasets.
- **Operations:** Terraform, CI/CD, data lineage, alerting, cost optimization.

## PROFESSIONAL EXPERIENCE

### Senior Data Engineer - Northstar Analytics
*March 2022 - Present | Austin, Texas*
- Designed a governed lakehouse on S3 using Glue Catalog, partitioned Parquet, and Spark ETL for 12 business domains.
- Built reusable PySpark jobs processing 1.8 TB daily with idempotent checkpoints and late-arriving data handling.
- Orchestrated 70+ workflows through Airflow and Step Functions, adding bounded retries, dead-letter handling, and CloudWatch alarms.
- Modeled Redshift star schemas for finance and customer analytics, reducing median dashboard query time from 41 seconds to 9 seconds.
- Introduced data contracts and automated quality checks for freshness, uniqueness, referential integrity, and null thresholds.
- Reduced monthly compute cost by 28 percent through right-sized workers, incremental processing, and storage lifecycle policies.
- Partnered with security to enforce least-privilege IAM roles, KMS encryption, and audited access to sensitive datasets.

### Data Engineer - Harbor Metrics
*June 2019 - February 2022 | Denver, Colorado*
- Developed Python and SQL ingestion pipelines for transactional, CRM, and product event data.
- Migrated 45 scheduled jobs from self-managed servers to AWS Glue and Airflow with documented recovery procedures.
- Implemented schema evolution checks and quarantine handling, reducing recurring data incidents by 35 percent.
- Built curated datasets used by analysts and product teams; documented owners, lineage, and service-level expectations.

## EDUCATION
- Master of Science in Data Engineering - University of Colorado, 2019.
- Bachelor of Science in Computer Science - Oregon State University, 2017.
- AWS Certified Data Engineer - Associate.

## SELECTED PROJECT
- Created a reusable streaming-to-lake pipeline with Kafka, S3, Spark, and Redshift. Replay controls made backfills safe and reduced duplicate records below 0.1 percent.

## TEST FIXTURE NOTES
Synthetic candidate for a Strong Match data engineering scenario. Expected rubric range: 88-95/100 when evaluated against the Data Engineer sample job description.