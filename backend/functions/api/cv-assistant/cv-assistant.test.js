import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CandidateJobMatchSchema,
  GeneralCvAnalysisSchema,
  JobSpecificOptimizationSchema,
  REFERENCE_ONLY_DISCLAIMER
} from '../../../dist/shared/ai/cv-assistant-schema.js';
import {
  hasUnfilledPlaceholders,
  validateAndSanitizeRecommendations
} from '../../../dist/shared/ai/grounding-validator.js';
import { renderStructuredCvToPdfBuffer } from '../../../dist/shared/cv/pdf-renderer.js';
import { compareStructuredCvs } from '../../../dist/shared/cv/version-diff.js';
import { extractUserFromEvent } from '../../../dist/shared/tenant-guard.js';
import { handleCvAnalysisWorker, handleCvAssistant } from '../../../dist/functions/api/cv-assistant/index.js';
import { handleApplications } from '../../../dist/functions/api/applications/index.js';

function makeSampleCvDoc() {
  return {
    schemaVersion: '1.0',
    language: 'vi',
    personalInfo: {
      fullName: '[CANDIDATE_NAME]',
      headline: 'Backend Node.js Engineer',
      email: '[EMAIL_REDACTED]',
      phone: '[PHONE_REDACTED]',
      location: 'TP. Hồ Chí Minh',
      links: []
    },
    summary: {
      blockId: 'sum_01',
      content: 'Kỹ sư Backend với 3 năm kinh nghiệm phát triển API bằng Node.js và TypeScript.'
    },
    workExperience: [
      {
        itemId: 'exp_01',
        company: 'Công ty ABC',
        role: 'Backend Developer',
        startDate: '2023-01',
        endDate: 'PRESENT',
        bullets: [
          {
            blockId: 'exp_01_b01',
            text: 'Xây dựng dịch vụ quản lý đơn hàng bằng Node.js và DynamoDB.'
          }
        ]
      }
    ],
    projects: [
      {
        itemId: 'proj_01',
        name: 'Hệ thống Đặt lịch',
        role: 'Backend',
        techStack: ['Node.js', 'DynamoDB'],
        bullets: [
          {
            blockId: 'proj_01_b01',
            text: 'Thiết kế REST API xử lý đặt lịch cho khách hàng.'
          }
        ]
      }
    ],
    skills: [
      {
        groupId: 'sk_01',
        category: 'Backend',
        items: ['Node.js', 'TypeScript', 'DynamoDB']
      }
    ],
    education: [
      {
        itemId: 'edu_01',
        institution: 'Đại học Bách Khoa',
        degree: 'Kỹ sư CNTT'
      }
    ],
    certifications: [],
    achievements: []
  };
}

function makeCandidateEvent(overrides = {}) {
  return {
    httpMethod: 'GET',
    path: '/api/v1/cvs/cv_1',
    pathParameters: { cvId: 'cv_1' },
    queryStringParameters: {},
    headers: {
      'x-mock-user-id': 'usr_cdd_1',
      'x-mock-role': 'candidate',
      'x-mock-email': 'ungvien@example.com'
    },
    requestContext: {},
    body: null,
    ...overrides
  };
}

test('POST /cvs/{cvId}/analyze queues one task and returns 202 without invoking Bedrock inline', async () => {
  let queueInput;
  let queueSends = 0;
  let storedTask;
  let bedrockCalls = 0;
  const structuredDoc = makeSampleCvDoc();
  const mockDdb = {
    async send(command) {
      if (command.constructor.name === 'PutCommand' && command.input.Item?.entityType === 'CV_ANALYSIS_TASK') {
        storedTask = command.input.Item;
        return {};
      }
      if (command.constructor.name !== 'GetCommand') return {};
      const { PK, SK } = command.input.Key || {};
      if (PK === 'USER#usr_cdd_1' && SK === 'CV#cv_1') {
        return { Item: { cvId: 'cv_1', userId: 'usr_cdd_1' } };
      }
      if (PK === 'CV#cv_1' && SK === 'VER#v0001') {
        return {
          Item: {
            cvId: 'cv_1',
            userId: 'usr_cdd_1',
            versionId: 'v0001',
            structuredJsonS3Key: 'cv-artifacts/structured.json'
          }
        };
      }
      if (PK === 'CV#cv_1' && SK === 'ANALYSIS_TASK#v0001') return { Item: storedTask };
      return {};
    }
  };
  const mockS3 = {
    async send(command) {
      if (command.constructor.name === 'GetObjectCommand') {
        return { Body: { async transformToString() { return JSON.stringify(structuredDoc); } } };
      }
      return {};
    }
  };
  const mockSqs = {
    async send(command) {
      queueSends += 1;
      queueInput = command.input;
      return {};
    }
  };
  const mockBedrock = {
    async send() {
      bedrockCalls += 1;
      throw new Error('Bedrock must not run inside the API request');
    }
  };

  const response = await handleCvAssistant(
    makeCandidateEvent({
      httpMethod: 'POST',
      path: '/api/v1/cvs/cv_1/analyze',
      pathParameters: { cvId: 'cv_1' },
      body: JSON.stringify({ versionId: 'v0001' })
    }),
    {
      docClient: mockDdb,
      s3Client: mockS3,
      bedrockClient: mockBedrock,
      sqsClient: mockSqs,
      analysisQueueUrl: 'https://sqs.us-east-1.amazonaws.com/123456789012/cv-analysis'
    }
  );

  assert.equal(response.statusCode, 202);
  const responseData = JSON.parse(response.body).data;
  assert.equal(responseData.status, 'PROCESSING');
  assert.equal(bedrockCalls, 0);
  assert.equal(queueInput.QueueUrl, 'https://sqs.us-east-1.amazonaws.com/123456789012/cv-analysis');
  assert.deepEqual(JSON.parse(queueInput.MessageBody), {
    taskId: responseData.analysisId,
    cvId: 'cv_1',
    versionId: 'v0001',
    userId: 'usr_cdd_1'
  });

  const duplicateResponse = await handleCvAssistant(
    makeCandidateEvent({
      httpMethod: 'POST',
      path: '/api/v1/cvs/cv_1/analyze',
      pathParameters: { cvId: 'cv_1' },
      body: JSON.stringify({ versionId: 'v0001' })
    }),
    {
      docClient: mockDdb,
      s3Client: mockS3,
      bedrockClient: mockBedrock,
      sqsClient: mockSqs,
      analysisQueueUrl: 'https://sqs.us-east-1.amazonaws.com/123456789012/cv-analysis'
    }
  );
  assert.equal(duplicateResponse.statusCode, 202);
  assert.equal(JSON.parse(duplicateResponse.body).data.analysisId, responseData.analysisId);
  assert.equal(queueSends, 1);
});

test('CV analysis worker marks the task failed and reports a batch failure after retry limit', async () => {
  let failureUpdate;
  const task = { taskId: 'ana_task_1', cvId: 'cv_1', versionId: 'v0001', userId: 'usr_cdd_1' };
  const mockDdb = {
    async send(command) {
      if (command.constructor.name === 'GetCommand') {
        const { PK, SK } = command.input.Key || {};
        if (PK === 'CV#cv_1' && SK === 'ANALYSIS_TASK#v0001') {
          return { Item: { ...task, analysisId: task.taskId, status: 'PROCESSING' } };
        }
        return {};
      }
      if (command.constructor.name === 'UpdateCommand') {
        failureUpdate = command.input;
        return {};
      }
      return {};
    }
  };

  const result = await handleCvAnalysisWorker({
    Records: [{
      messageId: 'message-1',
      body: JSON.stringify(task),
      attributes: { ApproximateReceiveCount: '3' }
    }]
  }, { docClient: mockDdb, tableName: 'table' });

  assert.deepEqual(result.batchItemFailures, [{ itemIdentifier: 'message-1' }]);
  assert.equal(failureUpdate.ExpressionAttributeValues[':failed'], 'FAILED');
  assert.equal(failureUpdate.ExpressionAttributeValues[':taskId'], task.taskId);
});

test('GET /cvs/{cvId}/analysis reports processing and failed task states', async () => {
  for (const status of ['PROCESSING', 'FAILED']) {
    const task = {
      analysisId: 'ana_task_1',
      cvId: 'cv_1',
      versionId: 'v0001',
      userId: 'usr_cdd_1',
      status,
      errorMessage: status === 'FAILED' ? 'Analysis failed' : undefined,
      decisionMap: {}
    };
    const mockDdb = {
      async send(command) {
        if (command.constructor.name !== 'GetCommand') return {};
        const { PK, SK } = command.input.Key || {};
        if (PK === 'CV#cv_1' && SK === 'ANALYSIS_TASK#v0001') return { Item: task };
        return {};
      }
    };

    const response = await handleCvAssistant(
      makeCandidateEvent({
        httpMethod: 'GET',
        path: '/api/v1/cvs/cv_1/analysis',
        pathParameters: { cvId: 'cv_1' },
        queryStringParameters: { versionId: 'v0001' }
      }),
      { docClient: mockDdb, tableName: 'table' }
    );

    assert.equal(response.statusCode, 200);
    const data = JSON.parse(response.body).data;
    assert.equal(data.status, status);
    assert.equal(data.analysisId, task.analysisId);
    assert.equal(data.errorMessage, task.errorMessage || null);
    assert.equal(data.analysis, null);
  }
});

test('CandidateJobMatchSchema enforces exact scoreBreakdown sum and reference disclaimer', () => {
  const valid = {
    matchingScore: 76,
    matchBand: 'POTENTIAL_MATCH',
    disclaimer: REFERENCE_ONLY_DISCLAIMER,
    scoreBreakdown: {
      technicalSkills: { score: 30, maxScore: 40, weight: 40 },
      workExperienceAndProjects: { score: 24, maxScore: 30, weight: 30 },
      educationAndCertifications: { score: 12, maxScore: 15, weight: 15 },
      softSkillsAndPresentation: { score: 10, maxScore: 15, weight: 15 }
    },
    matchedSkills: [],
    missingOrUnstatedSkills: [],
    relevantExperiences: [],
    unmetRequirements: [],
    strengthsToHighlight: ['Node.js'],
    improvementAreas: ['Thêm thông tin dự án'],
    overallExplanation: 'Ứng viên có nền tảng Node.js phù hợp mức tiềm năng cho vị trí Backend.'
  };
  assert.equal(CandidateJobMatchSchema.safeParse(valid).success, true);

  const mismatched = { ...valid, matchingScore: 95 };
  assert.equal(CandidateJobMatchSchema.safeParse(mismatched).success, false);
});

test('validateAndSanitizeRecommendations flags fabricated metrics and unverified skills (Kubernetes)', () => {
  const sourceDoc = makeSampleCvDoc();
  const rawRecs = [
    {
      recommendationId: 'rec_1',
      section: 'WORK_EXPERIENCE',
      targetBlockId: 'exp_01_b01',
      changeType: 'REWRITE',
      priority: 'HIGH',
      currentContent: 'Xây dựng dịch vụ quản lý đơn hàng bằng Node.js và DynamoDB.',
      proposedContent: 'Triển khai cụm Kubernetes giảm 45% độ trễ hệ thống.',
      rationale: 'Tăng mức độ phù hợp với JD.',
      requiresCandidateConfirmation: false,
      groundingEvidenceBlockIds: ['exp_01_b01']
    }
  ];

  const sanitized = validateAndSanitizeRecommendations(sourceDoc, rawRecs);
  assert.equal(sanitized[0].changeType, 'CLARIFY_MISSING_FACT');
  assert.equal(sanitized[0].requiresCandidateConfirmation, true);
  assert.ok(sanitized[0].groundingWarning.includes('45%'));
  assert.ok(sanitized[0].groundingWarning.includes('Kubernetes'));
});

test('hasUnfilledPlaceholders detects [Điền ...] placeholders', () => {
  assert.equal(hasUnfilledPlaceholders('Giảm [Điền số liệu thực tế, ví dụ: X%] độ trễ.'), true);
  assert.equal(hasUnfilledPlaceholders('Giảm 20% độ trễ truy vấn API.'), false);
});

test('renderStructuredCvToPdfBuffer outputs valid %PDF- with Vietnamese diacritics and redacts plain text', async () => {
  const doc = makeSampleCvDoc();
  const res = await renderStructuredCvToPdfBuffer(doc, {
    fullName: 'Nguyễn Văn An',
    email: 'an.nguyen@example.com',
    phone: '0912345678',
    location: 'TP. Hồ Chí Minh'
  });
  assert.equal(res.buffer.subarray(0, 5).toString('ascii'), '%PDF-');
  assert.equal(res.sha256Hash.length, 64);
  assert.equal(res.sanitizedPlainText.includes('Nguyễn Văn An'), false);
  assert.equal(res.sanitizedPlainText.includes('an.nguyen@example.com'), false);
});

test('compareStructuredCvs accurately detects MODIFIED and UNCHANGED blocks', () => {
  const fromDoc = makeSampleCvDoc();
  const toDoc = makeSampleCvDoc();
  toDoc.summary.content = 'Kỹ sư Backend Node.js, TypeScript và AWS DynamoDB với 3 năm kinh nghiệm.';
  const diff = compareStructuredCvs(fromDoc, toDoc);
  assert.equal(diff.summary.modifiedCount, 1);
  assert.ok(diff.summary.unchangedCount >= 4);
});

test('TenantGuard blocks x-mock-user-id when AWS_LAMBDA_FUNCTION_NAME is set in deployed environment', () => {
  const prevFn = process.env.AWS_LAMBDA_FUNCTION_NAME;
  const prevAllow = process.env.ALLOW_MOCK_AUTH;
  process.env.AWS_LAMBDA_FUNCTION_NAME = 'cv-portal-prod-cv-assistant';
  delete process.env.ALLOW_MOCK_AUTH;
  try {
    const user = extractUserFromEvent(makeCandidateEvent());
    assert.equal(user, null);
  } finally {
    if (prevFn !== undefined) process.env.AWS_LAMBDA_FUNCTION_NAME = prevFn;
    else delete process.env.AWS_LAMBDA_FUNCTION_NAME;
    if (prevAllow !== undefined) process.env.ALLOW_MOCK_AUTH = prevAllow;
  }
});

test('CV Assistant enforces Anti-IDOR (403) when accessing another candidate CV', async () => {
  const mockDdb = {
    async send(cmd) {
      if (cmd.input?.Key?.PK === 'USER#usr_cdd_1') return {};
      if (cmd.input?.Key?.PK === 'CV#cv_other') {
        return { Item: { cvId: 'cv_other', versionId: 'v0001', userId: 'usr_cdd_OTHER' } };
      }
      return {};
    }
  };

  const res = await handleCvAssistant(
    makeCandidateEvent({
      httpMethod: 'POST',
      path: '/api/v1/cvs/cv_other/parse',
      pathParameters: { cvId: 'cv_other' }
    }),
    { docClient: mockDdb }
  );
  assert.equal(res.statusCode, 403);
});

test('POST /recommendations/{recId}/action blocks ACCEPT without candidateFactConfirmed and enforces 5-rewrite cap (429)', async () => {
  const artifact = {
    recommendations: [
      {
        recommendationId: 'rec_1',
        section: 'SKILLS',
        targetBlockId: 'sk_01',
        changeType: 'CLARIFY_MISSING_FACT',
        priority: 'HIGH',
        currentContent: 'Node.js, TypeScript',
        proposedContent: 'Node.js, TypeScript, Kubernetes',
        rationale: 'JD yêu cầu Kubernetes.',
        requiresCandidateConfirmation: true,
        groundingEvidenceBlockIds: ['sk_01']
      }
    ]
  };

  let currentDecisionMap = { rec_1: { status: 'PENDING', rewriteCount: 0 } };

  const mockDdb = {
    async send(cmd) {
      if (cmd.constructor.name === 'GetCommand') {
        return {
          Item: {
            PK: 'CV#cv_1',
            SK: 'ANALYSIS#v0001',
            userId: 'usr_cdd_1',
            analysisS3Key: 'cv-artifacts/analysis.json',
            decisionMap: currentDecisionMap
          }
        };
      }
      return {};
    }
  };
  const mockS3 = {
    async send() {
      return {
        Body: { async transformToString() { return JSON.stringify(artifact); } }
      };
    }
  };

  const unconfirmedRes = await handleCvAssistant(
    makeCandidateEvent({
      httpMethod: 'POST',
      path: '/api/v1/cvs/cv_1/recommendations/rec_1/action',
      pathParameters: { cvId: 'cv_1', recId: 'rec_1' },
      body: JSON.stringify({
        sessionType: 'GENERAL_ANALYSIS',
        versionId: 'v0001',
        action: 'ACCEPT',
        candidateFactConfirmed: false
      })
    }),
    { docClient: mockDdb, s3Client: mockS3 }
  );
  assert.equal(unconfirmedRes.statusCode, 400);

  currentDecisionMap = { rec_1: { status: 'PENDING', rewriteCount: 5 } };
  const capRes = await handleCvAssistant(
    makeCandidateEvent({
      httpMethod: 'POST',
      path: '/api/v1/cvs/cv_1/recommendations/rec_1/action',
      pathParameters: { cvId: 'cv_1', recId: 'rec_1' },
      body: JSON.stringify({
        sessionType: 'GENERAL_ANALYSIS',
        versionId: 'v0001',
        action: 'REQUEST_REWRITE'
      })
    }),
    { docClient: mockDdb, s3Client: mockS3 }
  );
  assert.equal(capRes.statusCode, 429);
});

test('POST /cvs/{cvId}/versions enforces OCC (409 CONFLICT) and preserves v0001 ORIGINAL', async () => {
  const mockDdb = {
    async send(cmd) {
      if (cmd.input?.Key?.SK === 'CV#cv_1') {
        return {
          Item: {
            cvId: 'cv_1',
            userId: 'usr_cdd_1',
            latestVersionNumber: 2,
            latestVersionId: 'v0002',
            versionCount: 2
          }
        };
      }
      return {};
    }
  };

  const res = await handleCvAssistant(
    makeCandidateEvent({
      httpMethod: 'POST',
      path: '/api/v1/cvs/cv_1/versions',
      pathParameters: { cvId: 'cv_1' },
      body: JSON.stringify({
        baseVersionId: 'v0001',
        versionType: 'GENERAL_IMPROVED',
        expectedLatestVersion: 1, // stale!
        changeSummary: 'Concurrent edit test',
        structuredDocument: makeSampleCvDoc()
      })
    }),
    { docClient: mockDdb }
  );
  assert.equal(res.statusCode, 409);
});

test('POST /cvs/{cvId}/versions/{versionId}/restore creates RESTORED vN+1 non-destructively', async () => {
  const doc = makeSampleCvDoc();
  const txCalls = [];
  const mockDdb = {
    async send(cmd) {
      if (cmd.input?.Key?.PK === 'USER#usr_cdd_1' && cmd.input?.Key?.SK === 'CV#cv_1') {
        return {
          Item: {
            cvId: 'cv_1',
            userId: 'usr_cdd_1',
            latestVersionNumber: 2,
            latestVersionId: 'v0002',
            versionCount: 2
          }
        };
      }
      if (cmd.input?.Key?.PK === 'CV#cv_1' && cmd.input?.Key?.SK === 'VER#v0001') {
        return {
          Item: {
            cvId: 'cv_1',
            versionId: 'v0001',
            versionNumber: 1,
            userId: 'usr_cdd_1',
            versionType: 'ORIGINAL',
            structuredJsonS3Key: 'cv-artifacts/v0001.json'
          }
        };
      }
      if (cmd.input?.Key?.SK === 'PROFILE') {
        return { Item: { fullName: 'Nguyễn Văn An', email: 'an@example.com', phone: '0912345678' } };
      }
      if (cmd.constructor.name === 'TransactWriteCommand') {
        txCalls.push(cmd);
        return {};
      }
      return {};
    }
  };
  const mockS3 = {
    async send(cmd) {
      if (cmd.constructor.name === 'GetObjectCommand') {
        return { Body: { async transformToString() { return JSON.stringify(doc); } } };
      }
      return {};
    }
  };

  const res = await handleCvAssistant(
    makeCandidateEvent({
      httpMethod: 'POST',
      path: '/api/v1/cvs/cv_1/versions/v0001/restore',
      pathParameters: { cvId: 'cv_1', versionId: 'v0001' }
    }),
    { docClient: mockDdb, s3Client: mockS3 }
  );
  assert.equal(res.statusCode, 201);
  const body = JSON.parse(res.body);
  assert.equal(body.data.versionId, 'v0003');
  assert.equal(body.data.versionType, 'RESTORED');
  assert.equal(body.data.restoredFromVersionId, 'v0001');
  assert.equal(txCalls.length, 1);
});

test('POST /applications with VAULT_VERSION freezes immutable submittedCvSnapshot', async () => {
  const txCalls = [];
  const copyCalls = [];
  const mockDdb = {
    async send(cmd) {
      if (cmd.input?.Key?.PK === 'JOB#job_1') {
        return { Item: { jobId: 'job_1', title: 'Backend Engineer', companyId: 'comp_1', companyName: 'TechCorp' } };
      }
      if (cmd.input?.Key?.PK === 'USER#usr_cdd_1' && cmd.input?.Key?.SK === 'CV#cv_1') {
        return { Item: { cvId: 'cv_1', userId: 'usr_cdd_1', title: 'MyCV' } };
      }
      if (cmd.input?.Key?.PK === 'CV#cv_1' && cmd.input?.Key?.SK === 'VER#v0002') {
        return {
          Item: {
            cvId: 'cv_1',
            versionId: 'v0002',
            userId: 'usr_cdd_1',
            versionType: 'JOB_OPTIMIZED',
            pdfS3Key: 'cv-vault/usr_cdd_1/cv_1/v0002.pdf',
            sanitizedTextS3Key: 'cv-artifacts/vault/usr_cdd_1/cv_1/v0002.txt',
            sha256Hash: 'abc123'
          }
        };
      }
      if (cmd.constructor.name === 'TransactWriteCommand') {
        txCalls.push(cmd);
        return {};
      }
      return {};
    }
  };
  const mockS3 = {
    async send(cmd) {
      if (cmd.constructor.name === 'CopyObjectCommand') {
        copyCalls.push(cmd);
        return { VersionId: 's3_ver_frozen_1' };
      }
      return {};
    }
  };

  const res = await handleApplications(
    makeCandidateEvent({
      httpMethod: 'POST',
      path: '/api/v1/applications',
      pathParameters: {},
      body: JSON.stringify({
        jobId: 'job_1',
        cvSource: 'VAULT_VERSION',
        cvId: 'cv_1',
        versionId: 'v0002',
        consentAi: true,
        consentTalentPool: true
      })
    }),
    { docClient: mockDdb, s3Client: mockS3, bucketName: 'test-bucket' }
  );

  assert.equal(res.statusCode, 201);
  assert.equal(copyCalls.length, 2); // PDF snapshot + sanitized.txt
  assert.ok(copyCalls[0].input.Key.startsWith('submitted-snapshots/comp_1/job_1/'));
  const appPut = txCalls[0].input.TransactItems[0].Put.Item;
  assert.equal(appPut.submittedCvSnapshot.sourceCvId, 'cv_1');
  assert.equal(appPut.submittedCvSnapshot.sourceVersionId, 'v0002');
  assert.equal(appPut.submittedCvSnapshot.immutablePdfS3VersionId, 's3_ver_frozen_1');
});

test('CV Assistant supports API Gateway {proxy+} pathParameters without explicit cvId/versionId keys', async () => {
  const mockDdb = {
    async send(cmd) {
      if (cmd.input?.Key?.PK === 'USER#usr_cdd_1' && cmd.input?.Key?.SK === 'CV#cv_1') {
        return { Item: { cvId: 'cv_1', userId: 'usr_cdd_1', title: 'Proxy Test CV', latestVersionId: 'v0001' } };
      }
      if (cmd.input?.Key?.PK === 'JOB#job_1' && cmd.input?.Key?.SK === 'METADATA') {
        return {
          Item: {
            jobId: 'job_1',
            title: 'Backend Engineer',
            description: 'Build scalable APIs',
            updatedAt: '2026-01-01T00:00:00Z'
          }
        };
      }
      if (cmd.constructor.name === 'QueryCommand') {
        if (cmd.input?.KeyConditionExpression?.includes('PK = :pk')) {
          return { Items: [{ cvId: 'cv_1', versionId: 'v0001', versionType: 'ORIGINAL' }] };
        }
        return { Items: [] };
      }
      return {};
    }
  };

  const cvRes = await handleCvAssistant(
    makeCandidateEvent({
      httpMethod: 'GET',
      path: '/api/v1/cvs/cv_1',
      pathParameters: { proxy: 'cv_1' }
    }),
    { docClient: mockDdb }
  );
  assert.equal(cvRes.statusCode, 200);
  const cvBody = JSON.parse(cvRes.body);
  assert.equal(cvBody.data.cv.cvId, 'cv_1');

  const matchRes = await handleCvAssistant(
    makeCandidateEvent({
      httpMethod: 'GET',
      path: '/api/v1/jobs/job_1/cv-match',
      pathParameters: { id: 'job_1' }
    }),
    { docClient: mockDdb }
  );
  assert.equal(matchRes.statusCode, 200);
  const matchBody = JSON.parse(matchRes.body);
  assert.equal(matchBody.data.match, null);
});

test('POST /jobs/{id}/cv-optimize queues async task (202), worker completes it, and GET returns COMPLETED', async () => {
  const doc = makeSampleCvDoc();
  const matchResult = {
    matchingScore: 78,
    matchBand: 'POTENTIAL_MATCH',
    scoreBreakdown: {
      technicalSkills: { score: 32, maxScore: 40, reason: 'Khớp Node.js, TypeScript' },
      workExperienceAndProjects: { score: 24, maxScore: 30, reason: 'Đủ kinh nghiệm' },
      educationAndCertifications: { score: 12, maxScore: 15, reason: 'Đáp ứng tốt' },
      softSkillsAndPresentation: { score: 10, maxScore: 15, reason: 'Trình bày rõ ràng' }
    },
    matchedSkills: [
      { skill: 'Node.js', requirementType: 'REQUIRED', evidenceBlockIds: ['sk_01'], evidenceNote: 'Có kinh nghiệm thực tế' }
    ],
    missingOrUnstatedSkills: [],
    relevantExperiences: [],
    unmetRequirements: [],
    strengthsToHighlight: ['Node.js', 'TypeScript'],
    improvementAreas: ['Làm rõ kết quả dự án'],
    overallExplanation: 'Ứng viên phù hợp tốt với yêu cầu Backend Engineer của vị trí này.'
  };
  const optOutput = {
    targetJobId: 'job_1',
    optimizationSummary: 'Nhấn mạnh kinh nghiệm Node.js và TypeScript cho vị trí Backend.',
    recommendations: [
      {
        recommendationId: 'rec_opt_1',
        section: 'SUMMARY',
        targetBlockId: 'summary_01',
        changeType: 'REWRITE',
        priority: 'HIGH',
        currentContent: doc.summary.content,
        proposedContent: 'Kỹ sư Backend Node.js và TypeScript với 3 năm kinh nghiệm xây dựng API.',
        rationale: 'Tập trung đúng từ khóa của vị trí tuyển dụng.',
        requiresCandidateConfirmation: false,
        groundingEvidenceBlockIds: ['summary_01']
      }
    ]
  };

  const store = new Map();
  const s3Store = new Map([
    ['cv-artifacts/vault/usr_cdd_1/cv_1/structured_v0001.json', JSON.stringify(doc)],
    ['cv-artifacts/vault/usr_cdd_1/cv_1/match_job_1.json', JSON.stringify(matchResult)]
  ]);
  const queuedMessages = [];

  store.set('JOB#job_1|METADATA', {
    jobId: 'job_1',
    title: 'Backend Engineer',
    description: 'Build APIs with Node.js and TypeScript',
    requirements: ['Node.js', 'TypeScript'],
    updatedAt: '2026-01-01T00:00:00Z'
  });
  store.set('USER#usr_cdd_1|CV#cv_1', {
    cvId: 'cv_1',
    userId: 'usr_cdd_1',
    title: 'CV Backend',
    latestVersionId: 'v0001'
  });
  store.set('CV#cv_1|VER#v0001', {
    cvId: 'cv_1',
    versionId: 'v0001',
    userId: 'usr_cdd_1',
    versionType: 'ORIGINAL',
    structuredJsonS3Key: 'cv-artifacts/vault/usr_cdd_1/cv_1/structured_v0001.json'
  });
  store.set('USER#usr_cdd_1|CV_MATCH#job_1#cv_1#v0001', {
    resultS3Key: 'cv-artifacts/vault/usr_cdd_1/cv_1/match_job_1.json'
  });

  const mockDdb = {
    async send(cmd) {
      const name = cmd.constructor.name;
      if (name === 'GetCommand') {
        const key = `${cmd.input.Key.PK}|${cmd.input.Key.SK}`;
        return { Item: store.get(key) };
      }
      if (name === 'PutCommand') {
        const key = `${cmd.input.Item.PK}|${cmd.input.Item.SK}`;
        store.set(key, { ...cmd.input.Item });
        return {};
      }
      if (name === 'UpdateCommand') {
        const key = `${cmd.input.Key.PK}|${cmd.input.Key.SK}`;
        const existing = store.get(key) || {};
        if (cmd.input.ExpressionAttributeValues?.[':completed']) {
          store.set(key, {
            ...existing,
            status: 'COMPLETED',
            proposalS3Key: cmd.input.ExpressionAttributeValues[':proposalS3Key'],
            decisionMap: cmd.input.ExpressionAttributeValues[':decisionMap']
          });
        }
        return {};
      }
      if (name === 'QueryCommand') {
        return { Items: [] };
      }
      return {};
    }
  };
  const mockS3 = {
    async send(cmd) {
      if (cmd.constructor.name === 'PutObjectCommand') {
        s3Store.set(cmd.input.Key, cmd.input.Body);
        return {};
      }
      return {
        Body: { async transformToString() { return s3Store.get(cmd.input.Key); } }
      };
    }
  };
  const mockSqs = {
    async send(cmd) {
      queuedMessages.push(JSON.parse(cmd.input.MessageBody));
      return { MessageId: 'msg_opt_1' };
    }
  };
  const mockBedrock = {
    async send() {
      return {
        output: { message: { content: [{ text: JSON.stringify(optOutput) }] } },
        usage: { inputTokens: 100, outputTokens: 200, totalTokens: 300 }
      };
    }
  };

  const deps = {
    docClient: mockDdb,
    s3Client: mockS3,
    sqsClient: mockSqs,
    bedrockClient: mockBedrock,
    analysisQueueUrl: 'https://sqs.us-east-1.amazonaws.com/123456789012/cv-analysis-queue',
    tableName: 'test-table',
    bucketName: 'test-bucket'
  };

  const postRes = await handleCvAssistant(
    makeCandidateEvent({
      httpMethod: 'POST',
      path: '/api/v1/jobs/job_1/cv-optimize',
      pathParameters: { id: 'job_1' },
      body: JSON.stringify({ cvId: 'cv_1', versionId: 'v0001' })
    }),
    deps
  );
  assert.equal(postRes.statusCode, 202);
  const postData = JSON.parse(postRes.body).data;
  assert.equal(postData.status, 'PROCESSING');
  assert.equal(queuedMessages.length, 1);
  assert.equal(queuedMessages[0].taskType, 'JOB_OPTIMIZE');
  assert.equal(queuedMessages[0].optId, postData.optId);

  const workerRes = await handleCvAnalysisWorker(
    {
      Records: [
        {
          messageId: 'msg_opt_1',
          body: JSON.stringify(queuedMessages[0]),
          attributes: { ApproximateReceiveCount: '1' }
        }
      ]
    },
    deps
  );
  assert.deepEqual(workerRes.batchItemFailures, []);

  const getRes = await handleCvAssistant(
    makeCandidateEvent({
      httpMethod: 'GET',
      path: '/api/v1/jobs/job_1/cv-optimize',
      pathParameters: { id: 'job_1' },
      queryStringParameters: { cvId: 'cv_1', optId: postData.optId }
    }),
    deps
  );
  assert.equal(getRes.statusCode, 200);
  const getData = JSON.parse(getRes.body).data;
  assert.equal(getData.status, 'COMPLETED');
  assert.equal(getData.optId, postData.optId);
  assert.equal(getData.optimization.recommendations.length, 1);
  assert.ok(getData.structuredDocument);
});
