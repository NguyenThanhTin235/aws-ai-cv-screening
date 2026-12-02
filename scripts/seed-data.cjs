/**
 * Database Seeder for AI CV Screening Portal (DynamoDB Single-Table)
 * Conforms to DOC-SW-03-DB (03-database-design.md)
 *
 * Usage:
 *   node scripts/seed-data.cjs           (Generates scripts/seed-payload.json and performs dry-run)
 *   node scripts/seed-data.cjs --write   (Attempts direct write to DynamoDB table cv-portal-dev-main-table)
 */

const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');

// Load .env.local if present
const envLocalPath = path.join(rootDir, '.env.local');
if (fs.existsSync(envLocalPath)) {
  const content = fs.readFileSync(envLocalPath, 'utf8');
  content.split('\n').forEach((line) => {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith('#')) {
      const idx = trimmed.indexOf('=');
      if (idx > 0) {
        const key = trimmed.substring(0, idx).trim();
        const val = trimmed.substring(idx + 1).trim();
        if (!process.env[key]) {
          process.env[key] = val;
        }
      }
    }
  });
}

const rawDataPath = path.join(rootDir, 'data.json');
const rawJobs = JSON.parse(fs.readFileSync(rawDataPath, 'utf8'));

const TABLE_NAME = process.env.TABLE_NAME || 'cv-portal-dev-main-table';
const REGION = process.env.AWS_REGION || 'us-east-1';

console.log(`[SEEDER] Reading ${rawJobs.length} jobs from ${rawDataPath}...`);

// 1. Extract Unique Companies
const companiesMap = new Map();
rawJobs.forEach((job) => {
  const c = job.company;
  if (!companiesMap.has(c.companyId)) {
    companiesMap.set(c.companyId, {
      companyId: c.companyId,
      companyName: c.companyName,
      companyScale: c.companyScale || '100+ nhân sự',
      website: c.website || '',
      logoUrl: c.logoUrl || '',
      status: 'ACTIVE',
      createdAt: '2026-10-25T08:00:00.000Z',
      updatedAt: '2026-11-01T08:00:00.000Z'
    });
  }
});

console.log(`[SEEDER] Extracted ${companiesMap.size} unique companies.`);

const ddbItems = [];

// 2. Build Company Entities (COMPANY#<id> / METADATA)
for (const comp of companiesMap.values()) {
  ddbItems.push({
    PK: `COMPANY#${comp.companyId}`,
    SK: 'METADATA',
    GSI1PK: 'COMPANIES',
    GSI1SK: `NAME#${comp.companyName}`,
    GSI2PK: `STATUS#${comp.status}`,
    GSI2SK: `CREATED#${comp.createdAt}`,
    entityType: 'COMPANY',
    companyId: comp.companyId,
    companyName: comp.companyName,
    companyScale: comp.companyScale,
    website: comp.website,
    logoUrl: comp.logoUrl,
    status: comp.status,
    isVerified: true,
    createdAt: comp.createdAt,
    updatedAt: comp.updatedAt
  });
}

// 3. Build Job Entities (JOB#<jobId> / METADATA)
const KMS_RECRUITER_SUB = 'b438e428-a061-707f-2af4-086c905160ab';
const AN_CANDIDATE_SUB = '24b8a488-d0e1-7086-895f-11002f64ce3b';
const ADMIN_SUB = '24480418-2051-7020-843c-74c2686e4f62';

rawJobs.forEach((job, idx) => {
  const createdAt = job.source && job.source.crawledAt 
    ? job.source.crawledAt 
    : `2026-11-01T${String(10 + (idx % 12)).padStart(2, '0')}:00:00.000Z`;

  const jobItem = {
    PK: `JOB#${job.jobId}`,
    SK: 'METADATA',
    GSI1PK: `COMPANY#${job.company.companyId}`,
    GSI1SK: `JOB#${job.status || 'OPEN'}#${createdAt}`,
    GSI2PK: `JOBS#STATUS#${job.status || 'OPEN'}`,
    GSI2SK: `CREATED#${createdAt}`,
    entityType: 'JOB',
    jobId: job.jobId,
    title: job.title,
    companyId: job.company.companyId,
    companyName: job.company.companyName,
    level: job.level,
    workplaceType: job.workplaceType,
    employmentType: job.employmentType,
    location: job.location,
    salary: job.salary,
    experience: job.experience,
    skills: job.skills,
    description: job.description,
    requirements: job.requirements || [],
    benefits: job.benefits || [],
    rubricWeights: job.rubricWeights || { skills: 35, experience: 35, education: 15, culture: 15 },
    status: job.status || 'OPEN',
    moderationStatus: 'APPROVED',
    source: job.source || null,
    sourceUrl: job.sourceUrl || '',
    deadline: job.deadline || '2026-12-31T23:59:59.000Z',
    createdAt,
    updatedAt: createdAt
  };

  if (job.company.companyId === 'comp_CA1BA627275B437A') {
    jobItem.createdBy = KMS_RECRUITER_SUB;
    jobItem.createdByEmail = 'recruiter.kms@kms-technology.com';
  }

  ddbItems.push(jobItem);
});

// Additional KMS Technology jobs owned by recruiter.kms@kms-technology.com for rich Recruiter Portal testing
const extraKmsJobs = [
  {
    jobId: 'job_KMS_BACKEND_01',
    title: 'Senior AWS Backend Engineer (Node.js / TypeScript)',
    companyId: 'comp_CA1BA627275B437A',
    companyName: 'KMS Technology Vietnam',
    level: 'SENIOR',
    workplaceType: 'HYBRID',
    employmentType: 'Toàn thời gian',
    location: 'TP. Hồ Chí Minh',
    provinceId: 'hcm',
    salary: '35 - 55 triệu / tháng',
    experience: '4+ năm kinh nghiệm',
    skills: ['AWS Lambda', 'DynamoDB', 'TypeScript', 'Node.js', 'CDK'],
    description: 'Thiết kế và vận hành hệ thống microservices serverless trên AWS cho khách hàng tài chính Bắc Mỹ.',
    requirements: [
      'Tối thiểu 4 năm kinh nghiệm với Node.js / TypeScript.',
      'Thành thạo AWS Lambda, API Gateway, DynamoDB và Infrastructure as Code (CDK/Terraform).'
    ],
    benefits: [
      'Lương tháng 13, thưởng hiệu suất hàng năm.',
      'Bảo hiểm sức khỏe cao cấp cho bản thân và gia đình.'
    ],
    rubricWeights: { skills: 40, experience: 30, education: 15, culture: 15 },
    status: 'OPEN',
    createdAt: '2026-11-15T09:00:00.000Z'
  },
  {
    jobId: 'job_KMS_DEVSECOPS_02',
    title: 'Cloud DevSecOps & Platform Engineer',
    companyId: 'comp_CA1BA627275B437A',
    companyName: 'KMS Technology Vietnam',
    level: 'MIDDLE',
    workplaceType: 'ONSITE',
    employmentType: 'Toàn thời gian',
    location: 'TP. Hồ Chí Minh',
    provinceId: 'hcm',
    salary: '28 - 42 triệu / tháng',
    experience: '2-4 năm kinh nghiệm',
    skills: ['AWS', 'Kubernetes', 'Terraform', 'CI/CD', 'GuardDuty'],
    description: 'Xây dựng pipeline CI/CD an toàn, tự động hóa kiểm thử bảo mật và giám sát hạ tầng đa môi trường.',
    requirements: [
      'Kinh nghiệm vận hành EKS / Kubernetes và Terraform.',
      'Am hiểu bảo mật đám mây (IAM least-privilege, KMS, WAF).'
    ],
    benefits: [
      'Hỗ trợ thi chứng chỉ AWS Solutions Architect / Security.',
      'Làm việc Hybrid linh hoạt.'
    ],
    rubricWeights: { skills: 40, experience: 30, education: 15, culture: 15 },
    status: 'OPEN',
    createdAt: '2026-11-18T10:30:00.000Z'
  }
];

extraKmsJobs.forEach((ej) => {
  ddbItems.push({
    PK: `JOB#${ej.jobId}`,
    SK: 'METADATA',
    GSI1PK: `COMPANY#${ej.companyId}`,
    GSI1SK: `JOB#${ej.status}#${ej.createdAt}`,
    GSI2PK: `JOBS#STATUS#${ej.status}`,
    GSI2SK: `CREATED#${ej.createdAt}`,
    entityType: 'JOB',
    ...ej,
    moderationStatus: 'APPROVED',
    createdBy: KMS_RECRUITER_SUB,
    createdByEmail: 'recruiter.kms@kms-technology.com',
    deadline: '2026-12-31T23:59:59.000Z',
    updatedAt: ej.createdAt
  });
});

// 4. Build Test Users & Email Lookups (matching real Cognito subs)
const testUsers = [
  {
    userId: KMS_RECRUITER_SUB,
    email: 'recruiter.kms@kms-technology.com',
    fullName: 'Lê Minh HR Lead',
    role: 'RECRUITER',
    companyId: 'comp_CA1BA627275B437A',
    companyName: 'KMS Technology Vietnam'
  },
  {
    userId: AN_CANDIDATE_SUB,
    email: 'nguyen.van.an@cloudjob.vn',
    fullName: 'Nguyễn Văn An',
    role: 'CANDIDATE',
    phone: '0912 345 678',
    title: 'Senior AWS Cloud & DevOps Engineer',
    skills: ['AWS', 'TypeScript', 'Node.js', 'Terraform', 'Kubernetes', 'DynamoDB']
  },
  {
    userId: 'usr_cdd_mai_02',
    email: 'tran.thi.mai@cloudjob.vn',
    fullName: 'Trần Thị Mai',
    role: 'CANDIDATE',
    phone: '0987 654 321',
    title: 'DevOps & Cloud Intern',
    skills: ['Linux', 'Docker', 'GitLab CI', 'Python']
  },
  {
    userId: ADMIN_SUB,
    email: 'admin@cloudjob.vn',
    fullName: 'System Super Administrator',
    role: 'ADMIN'
  }
];

testUsers.forEach((u) => {
  const createdAt = '2026-10-20T08:00:00.000Z';
  const item = {
    PK: `USER#${u.userId}`,
    SK: 'PROFILE',
    GSI1PK: `ROLE#${u.role}`,
    GSI1SK: `CREATED#${createdAt}`,
    entityType: 'USER',
    userId: u.userId,
    email: u.email,
    fullName: u.fullName,
    phone: u.phone || '',
    title: u.title || '',
    skills: u.skills || [],
    role: u.role,
    status: 'ACTIVE',
    createdAt,
    updatedAt: createdAt
  };
  if (u.companyId) {
    item.companyId = u.companyId;
    item.companyName = u.companyName;
    item.GSI2PK = `COMPANY#${u.companyId}`;
    item.GSI2SK = `MEMBER#${u.userId}`;
  }
  ddbItems.push(item);

  // Privacy Metadata item (for /api/v1/privacy/consents)
  ddbItems.push({
    PK: `USER#${u.userId}`,
    SK: 'METADATA',
    entityType: 'USER_PRIVACY',
    userId: u.userId,
    email: u.email,
    consentAi: true,
    consentTalentPool: u.role === 'CANDIDATE',
    consentMarketing: false,
    updatedAt: createdAt
  });

  // Email Lookup item
  ddbItems.push({
    PK: `EMAIL#${u.email.toLowerCase()}`,
    SK: `USER#${u.userId}`,
    entityType: 'EMAIL_LOOKUP',
    email: u.email.toLowerCase(),
    userId: u.userId,
    role: u.role,
    createdAt
  });
});

// 4.1 Candidate CV Vault & Consent Logs for Nguyễn Văn An
ddbItems.push(
  {
    PK: `USER#${AN_CANDIDATE_SUB}`,
    SK: 'CV#cv_an_aws_2026',
    entityType: 'CANDIDATE_CV',
    cvId: 'cv_an_aws_2026',
    userId: AN_CANDIDATE_SUB,
    fileName: 'Nguyen_Van_An_AWS_Backend_2026.pdf',
    fileSize: 245760,
    s3Key: `vault/${AN_CANDIDATE_SUB}/Nguyen_Van_An_AWS_Backend_2026.pdf`,
    isDefault: true,
    uploadedAt: '2026-11-10T08:30:00.000Z'
  },
  {
    PK: `USER#${AN_CANDIDATE_SUB}`,
    SK: 'CV#cv_an_devops_2026',
    entityType: 'CANDIDATE_CV',
    cvId: 'cv_an_devops_2026',
    userId: AN_CANDIDATE_SUB,
    fileName: 'Nguyen_Van_An_DevOps_Lead.pdf',
    fileSize: 198400,
    s3Key: `vault/${AN_CANDIDATE_SUB}/Nguyen_Van_An_DevOps_Lead.pdf`,
    isDefault: false,
    uploadedAt: '2026-11-12T09:15:00.000Z'
  },
  {
    PK: `USER#${AN_CANDIDATE_SUB}`,
    SK: 'CONSENT#2026-11-01T08:00:00.000Z#AI_SCORING',
    entityType: 'CONSENT_LOG',
    userId: AN_CANDIDATE_SUB,
    purpose: 'AI_SCORING',
    granted: true,
    recordedAt: '2026-11-01T08:00:00.000Z'
  },
  {
    PK: `USER#${AN_CANDIDATE_SUB}`,
    SK: 'CONSENT#2026-11-01T08:00:01.000Z#TALENT_POOL',
    entityType: 'CONSENT_LOG',
    userId: AN_CANDIDATE_SUB,
    purpose: 'TALENT_POOL',
    granted: true,
    recordedAt: '2026-11-01T08:00:01.000Z'
  }
);

// 5. Build Rich Candidate Applications, AI Evaluations, Reviews & Audit Trails
const firstJob = rawJobs[0];
const kmsInternJob = rawJobs.find((j) => j.jobId === 'job_AF895C84469E4783') || rawJobs[1];

const sampleApps = [
  {
    appId: 'app_01J9XAK4M6P8Q0R2T4V6W8Y0Z1',
    jobId: 'job_KMS_BACKEND_01',
    jobTitle: 'Senior AWS Backend Engineer (Node.js / TypeScript)',
    companyId: 'comp_CA1BA627275B437A',
    companyName: 'KMS Technology Vietnam',
    candidateId: AN_CANDIDATE_SUB,
    candidateName: 'Nguyễn Văn An',
    candidateEmail: 'nguyen.van.an@cloudjob.vn',
    status: 'SHORTLISTED',
    statusMessage: 'Hồ sơ đã vượt qua vòng sơ loại AI. Bộ phận Tuyển dụng KMS sẽ liên hệ phỏng vấn.',
    score: 94,
    matchLevel: 'STRONG_MATCH',
    submittedAt: '2026-11-20T10:15:30.000Z',
    criteriaScores: {
      technicalSkills: { score: 38, maxScore: 40, analysis: 'Thành thạo AWS Lambda, DynamoDB, TypeScript, Node.js và CDK.' },
      workExperience: { score: 28, maxScore: 30, analysis: 'Hơn 5 năm xây dựng hệ thống serverless quy mô lớn.' },
      educationCertifications: { score: 14, maxScore: 15, analysis: 'Có chứng chỉ AWS Solutions Architect Professional.' },
      softSkillsPresentation: { score: 14, maxScore: 15, analysis: 'CV trình bày mạch lạc, số liệu dự án rõ ràng.' }
    },
    keyStrengths: [
      'Kinh nghiệm thực chiến với AWS Serverless (Lambda, API Gateway, DynamoDB Single-Table)',
      'Làm chủ TypeScript và AWS CDK cho hạ tầng Production'
    ],
    areasForImprovement: [
      'Bổ sung thêm kinh nghiệm tối ưu FinOps trên hệ thống high-throughput'
    ],
    summary: 'Ứng viên xuất sắc, đạt 94/100 điểm cho vị trí Senior AWS Backend Engineer tại KMS.'
  },
  {
    appId: 'app_01J9XAK4M6P8Q0R2T4V6W8Y0Z2',
    jobId: kmsInternJob.jobId,
    jobTitle: kmsInternJob.title,
    companyId: 'comp_CA1BA627275B437A',
    companyName: 'KMS Technology Vietnam',
    candidateId: 'usr_cdd_mai_02',
    candidateName: 'Trần Thị Mai',
    candidateEmail: 'tran.thi.mai@cloudjob.vn',
    status: 'SUBMITTED',
    statusMessage: 'Hồ sơ đã được tiếp nhận và hoàn tất chấm điểm AI.',
    score: 88,
    matchLevel: 'STRONG_MATCH',
    submittedAt: '2026-11-21T14:30:00.000Z',
    criteriaScores: {
      technicalSkills: { score: 34, maxScore: 40, analysis: 'Nắm vững Linux, Git, Docker cơ bản và Python scripting.' },
      workExperience: { score: 26, maxScore: 30, analysis: 'Đã hoàn thành đồ án triển khai CI/CD trên GitLab.' },
      educationCertifications: { score: 15, maxScore: 15, analysis: 'Sinh viên năm cuối Đại học Bách Khoa GPA 3.6/4.0.' },
      softSkillsPresentation: { score: 13, maxScore: 15, analysis: 'Thái độ cầu thị, đọc hiểu tài liệu tiếng Anh tốt.' }
    },
    keyStrengths: [
      'Nền tảng khoa học máy tính vững chắc',
      'Đã tự cấu hình CI/CD và containerize ứng dụng Node.js'
    ],
    areasForImprovement: [
      'Cần tích lũy thêm kinh nghiệm thực chiến với Kubernetes và Terraform'
    ],
    summary: 'Ứng viên thực tập sinh tiềm năng cao, đạt 88/100 điểm.'
  },
  {
    appId: 'app_01J9XAK4M6P8Q0R2T4V6W8Y0Z3',
    jobId: 'job_KMS_BACKEND_01',
    jobTitle: 'Senior AWS Backend Engineer (Node.js / TypeScript)',
    companyId: 'comp_CA1BA627275B437A',
    companyName: 'KMS Technology Vietnam',
    candidateId: 'usr_cdd_hung_03',
    candidateName: 'Phạm Quốc Hùng',
    candidateEmail: 'pham.quoc.hung@example.com',
    status: 'IN_REVIEW',
    statusMessage: 'Hồ sơ đang được Nhà tuyển dụng xem xét.',
    score: 79,
    matchLevel: 'GOOD_MATCH',
    submittedAt: '2026-11-22T09:20:00.000Z',
    criteriaScores: {
      technicalSkills: { score: 31, maxScore: 40, analysis: 'Thành thạo Node.js, PostgreSQL; mới làm quen DynamoDB.' },
      workExperience: { score: 24, maxScore: 30, analysis: '3.5 năm làm Backend Engineer.' },
      educationCertifications: { score: 12, maxScore: 15, analysis: 'Cử nhân CNTT Đại học KHTN.' },
      softSkillsPresentation: { score: 12, maxScore: 15, analysis: 'CV rõ ràng, cần bổ sung chi tiết kết quả đo lường.' }
    },
    keyStrengths: ['Tư duy thiết kế API RESTful chuẩn mực', 'Kinh nghiệm làm việc nhóm Agile/Scrum'],
    areasForImprovement: ['Thiếu kinh nghiệm thực tế với DynamoDB Single-Table', 'Chưa có kinh nghiệm AWS CDK'],
    summary: 'Ứng viên phù hợp ở mức khá (79/100), cần đánh giá thêm kỹ năng AWS Serverless.'
  },
  {
    appId: 'app_01J9XAK4M6P8Q0R2T4V6W8Y0Z4',
    jobId: 'job_KMS_BACKEND_01',
    jobTitle: 'Senior AWS Backend Engineer (Node.js / TypeScript)',
    companyId: 'comp_CA1BA627275B437A',
    companyName: 'KMS Technology Vietnam',
    candidateId: 'usr_cdd_linh_04',
    candidateName: 'Vũ Thị Mỹ Linh',
    candidateEmail: 'vu.my.linh@example.com',
    status: 'SUBMITTED',
    statusMessage: 'Hồ sơ đã hoàn tất chấm điểm AI.',
    score: 64,
    matchLevel: 'PARTIAL_MATCH',
    submittedAt: '2026-11-23T11:10:00.000Z',
    criteriaScores: {
      technicalSkills: { score: 24, maxScore: 40, analysis: 'Chủ yếu làm Frontend React/Next.js, có biết Node.js cơ bản.' },
      workExperience: { score: 18, maxScore: 30, analysis: '2 năm kinh nghiệm Fullstack.' },
      educationCertifications: { score: 11, maxScore: 15, analysis: 'Tốt nghiệp chuyên ngành Kỹ thuật Phần mềm.' },
      softSkillsPresentation: { score: 11, maxScore: 15, analysis: 'Trình bày gọn gàng.' }
    },
    keyStrengths: ['TypeScript tốt', 'Khả năng học hỏi nhanh'],
    areasForImprovement: ['Thiếu kinh nghiệm AWS Lambda & DynamoDB', 'Chưa đủ số năm kinh nghiệm Senior'],
    summary: 'Ứng viên phù hợp một phần (64/100), phù hợp hơn cho vị trí Middle Fullstack.'
  },
  {
    appId: 'app_01J9XAK4M6P8Q0R2T4V6W8Y0Z5',
    jobId: 'job_KMS_DEVSECOPS_02',
    jobTitle: 'Cloud DevSecOps & Platform Engineer',
    companyId: 'comp_CA1BA627275B437A',
    companyName: 'KMS Technology Vietnam',
    candidateId: AN_CANDIDATE_SUB,
    candidateName: 'Nguyễn Văn An',
    candidateEmail: 'nguyen.van.an@cloudjob.vn',
    status: 'VIEWED',
    statusMessage: 'Nhà tuyển dụng đã xem CV của bạn.',
    score: 91,
    matchLevel: 'STRONG_MATCH',
    submittedAt: '2026-11-24T15:00:00.000Z',
    criteriaScores: {
      technicalSkills: { score: 37, maxScore: 40, analysis: 'Thành thạo AWS, Kubernetes EKS, Terraform và GuardDuty.' },
      workExperience: { score: 27, maxScore: 30, analysis: 'Có kinh nghiệm triển khai DevSecOps pipeline thực tế.' },
      educationCertifications: { score: 14, maxScore: 15, analysis: 'AWS Security Specialty & SAA.' },
      softSkillsPresentation: { score: 13, maxScore: 15, analysis: 'CV chi tiết, định lượng rõ mức độ giảm sự cố.' }
    },
    keyStrengths: ['Kinh nghiệm Kubernetes & Terraform sâu', 'Hiểu rõ bảo mật IAM, KMS và GuardDuty'],
    areasForImprovement: ['Bổ sung thêm kinh nghiệm về OPA / Kyverno policy-as-code'],
    summary: 'Ứng viên rất phù hợp cho vị trí Cloud DevSecOps & Platform Engineer (91/100).'
  },
  {
    appId: 'app_01J9XAK4M6P8Q0R2T4V6W8Y0Z6',
    jobId: firstJob.jobId,
    jobTitle: firstJob.title,
    companyId: firstJob.company.companyId,
    companyName: firstJob.company.companyName,
    candidateId: AN_CANDIDATE_SUB,
    candidateName: 'Nguyễn Văn An',
    candidateEmail: 'nguyen.van.an@cloudjob.vn',
    status: 'SUBMITTED',
    statusMessage: 'Hồ sơ đã được tiếp nhận và chuyển tới Bộ phận Tuyển dụng.',
    score: 90,
    matchLevel: 'STRONG_MATCH',
    submittedAt: '2026-11-25T08:45:00.000Z',
    criteriaScores: {
      technicalSkills: { score: 36, maxScore: 40, analysis: 'Thành thạo AWS & Azure Hybrid, Terraform, Kubernetes.' },
      workExperience: { score: 27, maxScore: 30, analysis: '5 năm kinh nghiệm hạ tầng đám mây.' },
      educationCertifications: { score: 14, maxScore: 15, analysis: 'AWS Solutions Architect.' },
      softSkillsPresentation: { score: 13, maxScore: 15, analysis: 'Trình bày khoa học.' }
    },
    keyStrengths: ['Quản trị multi-cloud vững', 'Tự động hóa hạ tầng tốt'],
    areasForImprovement: ['Cập nhật thêm chứng chỉ Azure Administrator'],
    summary: 'Hồ sơ chất lượng cao, đáp ứng 90/100 điểm.'
  }
];

sampleApps.forEach((app) => {
  const padScore = String(app.score).padStart(3, '0');
  ddbItems.push({
    PK: `APP#${app.appId}`,
    SK: 'METADATA',
    GSI1PK: `JOB#${app.jobId}`,
    GSI1SK: `SCORE#${padScore}#${app.appId}`,
    GSI2PK: `USER#${app.candidateId}`,
    GSI2SK: `APP#${app.submittedAt}`,
    entityType: 'APPLICATION',
    applicationId: app.appId,
    jobId: app.jobId,
    jobTitle: app.jobTitle,
    companyId: app.companyId,
    companyName: app.companyName,
    candidateId: app.candidateId,
    candidateName: app.candidateName,
    candidateEmail: app.candidateEmail,
    status: app.status,
    statusMessage: app.statusMessage,
    statusDate: app.submittedAt.split('T')[0],
    aiStatus: 'COMPLETED',
    aiScore: app.score,
    matchLevel: app.matchLevel,
    consentAi: true,
    consentTalentPool: true,
    evalVersion: 1,
    aiEvaluation: {
      totalScore: app.score,
      matchLevel: app.matchLevel,
      criteriaScores: app.criteriaScores,
      keyStrengths: app.keyStrengths,
      areasForImprovement: app.areasForImprovement,
      executiveSummary: app.summary,
      evaluatedAt: app.submittedAt,
      modelUsed: 'anthropic.claude-haiku-4-5-20251001-v1:0'
    },
    s3Key: 'seed/sample-cv.pdf',
    cv: {
      fileName: `${app.candidateName.replace(/\s+/g, '_')}_CV.pdf`,
      fileSize: 150000,
      fileType: 'PDF',
      s3Key: 'seed/sample-cv.pdf'
    },
    submittedAt: app.submittedAt,
    updatedAt: app.submittedAt,
    version: 1
  });

  // AI Evaluation version v001
  ddbItems.push({
    PK: `APP#${app.appId}`,
    SK: 'EVAL#v001',
    entityType: 'EVAL_VERSION',
    applicationId: app.appId,
    version: 1,
    totalScore: app.score,
    matchLevel: app.matchLevel,
    criteriaScores: app.criteriaScores,
    keyStrengths: app.keyStrengths,
    areasForImprovement: app.areasForImprovement,
    executiveSummary: app.summary,
    evaluatedAt: app.submittedAt,
    evaluatedBy: 'AI_BEDROCK_CLAUDE'
  });

  // Initial Audit Trail entry
  ddbItems.push({
    PK: `APP#${app.appId}`,
    SK: `AUDIT#${app.submittedAt}#ai_scored`,
    GSI1PK: `ACTOR#${app.candidateId}`,
    GSI1SK: `AUDIT#${app.submittedAt}`,
    entityType: 'AUDIT_TRAIL',
    applicationId: app.appId,
    action: 'AI_SCREENING_COMPLETED',
    detail: `Hệ thống AI hoàn tất chấm điểm Rubric: ${app.score}/100 (${app.matchLevel})`,
    actorId: 'SYSTEM_AI_PIPELINE',
    actorRole: 'system',
    timestamp: app.submittedAt
  });
});

// Recruiter Manual Review sample on app_01J9XAK4M6P8Q0R2T4V6W8Y0Z1
ddbItems.push({
  PK: 'APP#app_01J9XAK4M6P8Q0R2T4V6W8Y0Z1',
  SK: `REVIEW#${KMS_RECRUITER_SUB}`,
  entityType: 'APPLICATION_REVIEW',
  applicationId: 'app_01J9XAK4M6P8Q0R2T4V6W8Y0Z1',
  reviewerId: KMS_RECRUITER_SUB,
  reviewerName: 'Lê Minh HR Lead',
  decision: 'SHORTLIST',
  manualScore: 95,
  comment: 'Ứng viên có kinh nghiệm thực chiến AWS Serverless rất tốt, mời phỏng vấn vòng kỹ thuật.',
  reviewedAt: '2026-11-21T09:00:00.000Z'
});

// 6. Seed Talent Pool for KMS Technology Vietnam (comp_CA1BA627275B437A)
const talentPoolSeeds = [
  {
    candidateId: AN_CANDIDATE_SUB,
    candidateName: 'Nguyễn Văn An',
    candidateEmail: 'nguyen.van.an@cloudjob.vn',
    aiScore: 94,
    matchLevel: 'STRONG_MATCH',
    pastRole: 'Senior AWS Backend Engineer',
    skills: ['AWS Lambda', 'DynamoDB', 'TypeScript', 'Node.js', 'Terraform'],
    sourceApplicationId: 'app_01J9XAK4M6P8Q0R2T4V6W8Y0Z1',
    savedAt: '2026-11-21T09:05:00.000Z'
  },
  {
    candidateId: 'usr_cdd_mai_02',
    candidateName: 'Trần Thị Mai',
    candidateEmail: 'tran.thi.mai@cloudjob.vn',
    aiScore: 88,
    matchLevel: 'STRONG_MATCH',
    pastRole: 'DevOps & Cloud Intern',
    skills: ['Linux', 'Docker', 'GitLab CI', 'Python'],
    sourceApplicationId: 'app_01J9XAK4M6P8Q0R2T4V6W8Y0Z2',
    savedAt: '2026-11-22T10:00:00.000Z'
  },
  {
    candidateId: 'usr_cdd_hung_03',
    candidateName: 'Phạm Quốc Hùng',
    candidateEmail: 'pham.quoc.hung@example.com',
    aiScore: 79,
    matchLevel: 'GOOD_MATCH',
    pastRole: 'Backend Node.js Engineer',
    skills: ['Node.js', 'PostgreSQL', 'Docker', 'AWS EC2'],
    sourceApplicationId: 'app_01J9XAK4M6P8Q0R2T4V6W8Y0Z3',
    savedAt: '2026-11-23T11:00:00.000Z'
  }
];

talentPoolSeeds.forEach((tp) => {
  const padScore = String(tp.aiScore).padStart(3, '0');
  ddbItems.push({
    PK: 'COMPANY#comp_CA1BA627275B437A',
    SK: `POOL#${tp.candidateId}`,
    GSI1PK: 'POOL#comp_CA1BA627275B437A',
    GSI1SK: `SCORE#${padScore}#${tp.candidateId}`,
    GSI2PK: `USER#${tp.candidateId}`,
    GSI2SK: 'COMPANY#comp_CA1BA627275B437A',
    entityType: 'TALENT_POOL',
    companyId: 'comp_CA1BA627275B437A',
    ...tp
  });
});

// 7. Seed DSR Requests for Admin Compliance Manager (/admin/dsr)
const dsrSeeds = [
  {
    requestId: 'dsr_sample_pending_01',
    userId: 'usr_cdd_linh_04',
    email: 'vu.my.linh@example.com',
    fullName: 'Vũ Thị Mỹ Linh',
    requestType: 'DELETE_ACCOUNT',
    reason: 'Đã tìm được công việc phù hợp, đề nghị xóa dữ liệu cá nhân theo Nghị định 13/2023/NĐ-CP.',
    status: 'PENDING_APPROVAL',
    requestedAt: '2026-11-28T09:00:00.000Z'
  },
  {
    requestId: 'dsr_sample_approved_02',
    userId: 'usr_cdd_demo_old',
    email: 'old.candidate@example.com',
    fullName: 'Lê Hoàng Nam',
    requestType: 'DELETE_ACCOUNT',
    reason: 'Yêu cầu xóa toàn bộ hồ sơ và lịch sử ứng tuyển.',
    status: 'APPROVED',
    requestedAt: '2026-11-20T08:00:00.000Z',
    resolvedAt: '2026-11-21T10:00:00.000Z',
    resolvedBy: ADMIN_SUB
  }
];

dsrSeeds.forEach((dsr) => {
  ddbItems.push({
    PK: `DSR#${dsr.requestId}`,
    SK: 'METADATA',
    GSI1PK: 'DSR#ALL',
    GSI1SK: `STATUS#${dsr.status}#${dsr.requestedAt}`,
    entityType: 'DSR_REQUEST',
    ...dsr
  });
});

console.log(`[SEEDER] Total DynamoDB items generated: ${ddbItems.length}`);
console.log(`  - Company items: ${companiesMap.size}`);
console.log(`  - Job items: ${rawJobs.length}`);
console.log(`  - User & Lookup items: ${testUsers.length * 2}`);
console.log(`  - Sample Application items: ${sampleApps.length}`);

// Write JSON export payload
const payloadPath = path.join(rootDir, 'scripts', 'seed-payload.json');
fs.writeFileSync(payloadPath, JSON.stringify(ddbItems, null, 2), 'utf8');
console.log(`[SEEDER] Successfully exported ${ddbItems.length} items to ${payloadPath}`);

// If --write flag is supplied, attempt write to DynamoDB
async function writeToDynamoDB() {
  const shouldWrite = process.argv.includes('--write');
  if (!shouldWrite) {
    console.log('[SEEDER] Dry-run completed. To write to AWS DynamoDB, run: node scripts/seed-data.cjs --write');
    return;
  }

  console.log(`[SEEDER] Connecting to DynamoDB table: ${TABLE_NAME} (Region: ${REGION})...`);
  try {
    const { DynamoDBClient } = require(path.join(rootDir, 'backend', 'node_modules', '@aws-sdk', 'client-dynamodb'));
    const { DynamoDBDocumentClient, BatchWriteCommand } = require(path.join(rootDir, 'backend', 'node_modules', '@aws-sdk', 'lib-dynamodb'));

    const client = new DynamoDBClient({ region: REGION });
    const docClient = DynamoDBDocumentClient.from(client);

    // DynamoDB BatchWriteItem accepts up to 25 items per call
    const BATCH_SIZE = 25;
    for (let i = 0; i < ddbItems.length; i += BATCH_SIZE) {
      const chunk = ddbItems.slice(i, i + BATCH_SIZE);
      const putRequests = chunk.map((item) => ({
        PutRequest: { Item: item }
      }));

      const params = {
        RequestItems: {
          [TABLE_NAME]: putRequests
        }
      };

      console.log(`[SEEDER] Writing batch ${Math.floor(i / BATCH_SIZE) + 1}/${Math.ceil(ddbItems.length / BATCH_SIZE)} (${chunk.length} items)...`);
      await docClient.send(new BatchWriteCommand(params));
    }
    console.log('[SEEDER] All items written successfully to DynamoDB!');
  } catch (err) {
    console.warn('[SEEDER] Direct DynamoDB write could not complete in this local environment:', err.message);
    console.log('[SEEDER] The full seed payload is safely preserved in scripts/seed-payload.json for cloud/CI deployment.');
  }
}

writeToDynamoDB();

