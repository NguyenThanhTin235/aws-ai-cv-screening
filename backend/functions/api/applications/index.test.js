const test = require('node:test');
const assert = require('node:assert');
const { handleApplications } = require('../../../dist/functions/api/applications/index.js');

const emptyDdb = { async send() { return {}; } };

test('POST /api/v1/applications/upload-url rejects non-PDF file type', async () => {
  const event = {
    httpMethod: 'POST',
    path: '/api/v1/applications/upload-url',
    headers: {
      'x-mock-user-id': 'cdd_123',
      'x-mock-role': 'candidate'
    },
    body: JSON.stringify({
      jobId: 'job_001',
      fileName: 'resume.docx',
      fileType: 'DOCX',
      fileSize: 102400
    })
  };

  const response = await handleApplications(event, { docClient: emptyDdb, tableName: 'test-table' });
  assert.strictEqual(response.statusCode, 400);
  const body = JSON.parse(response.body);
  assert.strictEqual(body.error.code, 'BAD_REQUEST');
  assert.ok(body.error.message.includes('PDF'));
});

test('POST /api/v1/applications/upload-url rejects files exceeding 5MB', async () => {
  const event = {
    httpMethod: 'POST',
    path: '/api/v1/applications/upload-url',
    headers: {
      'x-mock-user-id': 'cdd_123',
      'x-mock-role': 'candidate'
    },
    body: JSON.stringify({
      jobId: 'job_001',
      fileName: 'huge_resume.pdf',
      fileType: 'PDF',
      fileSize: 6 * 1024 * 1024 // 6MB > 5MB
    })
  };

  const response = await handleApplications(event, { docClient: emptyDdb, tableName: 'test-table' });
  assert.strictEqual(response.statusCode, 400);
  const body = JSON.parse(response.body);
  assert.strictEqual(body.error.code, 'BAD_REQUEST');
  assert.ok(body.error.message.includes('5MB'));
});

test('POST /api/v1/applications rejects submissions without user AI consent', async () => {
  const event = {
    httpMethod: 'POST',
    path: '/api/v1/applications',
    headers: {
      'x-mock-user-id': 'cdd_123',
      'x-mock-role': 'candidate'
    },
    body: JSON.stringify({
      jobId: 'job_001',
      documentId: 'doc_123',
      s3Key: 'quarantine/comp_01/job_001/doc_123.pdf',
      consentAi: false // Consent missing!
    })
  };

  const response = await handleApplications(event, { docClient: emptyDdb, tableName: 'test-table' });
  assert.strictEqual(response.statusCode, 400);
  const body = JSON.parse(response.body);
  assert.strictEqual(body.error.code, 'BAD_REQUEST');
  assert.ok(body.error.message.includes('đồng thuận'));
});

test('POST /api/v1/applications/{id}/cv-access-url rejects candidate role (requires recruiter)', async () => {
  const event = {
    httpMethod: 'POST',
    path: '/api/v1/applications/app_001/cv-access-url',
    pathParameters: { id: 'app_001' },
    headers: {
      'x-mock-user-id': 'cdd_123',
      'x-mock-role': 'candidate'
    }
  };

  const response = await handleApplications(event, { docClient: emptyDdb, tableName: 'test-table' });
  assert.strictEqual(response.statusCode, 403);
  const body = JSON.parse(response.body);
  assert.strictEqual(body.error.code, 'FORBIDDEN');
});

function makeCandidateEvent(overrides = {}) {
  return {
    httpMethod: 'POST',
    path: '/api/v1/applications/upload-url',
    pathParameters: {},
    headers: {
      'x-mock-user-id': 'usr_cdd_1',
      'x-mock-email': 'candidate@example.test',
      'x-mock-role': 'candidate'
    },
    requestContext: { identity: { sourceIp: '203.0.113.10' } },
    body: null,
    ...overrides
  };
}

test('TC-UPL-01 creates a server-generated quarantine key and 5-minute presigned URL', async () => {
  const mockDdb = {
    async send(command) {
      assert.equal(command.constructor.name, 'GetCommand');
      if (command.input.Key.PK.startsWith('USER#') || command.input.Key.PK === 'RBAC#ROLE') return {};
      return { Item: { companyId: 'comp_01' } };
    }
  };
  let signedExpiresIn;
  const res = await handleApplications(
    makeCandidateEvent({
      body: JSON.stringify({ jobId: 'job_001', fileName: 'resume.pdf', fileType: 'PDF', fileSize: 1024 })
    }),
    {
      docClient: mockDdb,
      s3Client: { async send() { return {}; } },
      tableName: 'test-table',
      bucketName: 'test-bucket',
      getSignedUrl: async (_client, command, options) => {
        assert.equal(command.input.Key.startsWith('quarantine/comp_01/job_001/doc_'), true);
        signedExpiresIn = options.expiresIn;
        return 'https://signed.example.test/upload';
      }
    }
  );

  assert.equal(res.statusCode, 200);
  const body = JSON.parse(res.body);
  assert.equal(body.data.s3Key.startsWith('quarantine/comp_01/job_001/doc_'), true);
  assert.equal(body.data.documentId.startsWith('doc_'), true);
  assert.equal(body.data.uploadUrl, 'https://signed.example.test/upload');
  assert.equal(body.data.expiresInSeconds, 300);
  assert.equal(signedExpiresIn, 300);
});

test('BR-DOC-03 returns 409 CONFLICT when duplicate submission transaction is cancelled', async () => {
  const mockDdb = {
    async send(command) {
      if (command.constructor.name === 'GetCommand') {
        if (command.input.Key.PK.startsWith('USER#') || command.input.Key.PK === 'RBAC#ROLE') return {};
        return { Item: { companyId: 'comp_01', title: 'Engineer' } };
      }
      if (command.constructor.name === 'TransactWriteCommand') {
        const error = new Error('Active application lock already exists');
        error.name = 'TransactionCanceledException';
        throw error;
      }
      return {};
    }
  };
  const res = await handleApplications(
    makeCandidateEvent({
      path: '/api/v1/applications',
      body: JSON.stringify({
        jobId: 'job_001',
        documentId: 'doc_001',
        s3Key: 'quarantine/comp_01/job_001/doc_001.pdf',
        consentAi: true
      })
    }),
    {
      docClient: mockDdb,
      s3Client: { async send(command) {
        assert.equal(command.constructor.name, 'HeadObjectCommand');
        return { VersionId: 'version_1' };
      } },
      tableName: 'test-table',
      bucketName: 'test-bucket'
    }
  );

  assert.equal(res.statusCode, 409);
  assert.equal(JSON.parse(res.body).error.code, 'CONFLICT');
});

test('BR-STATE-02 allows withdrawal from UNDER_REVIEW and releases the active application lock', async () => {
  const commands = [];
  const mockDdb = {
    async send(command) {
      commands.push(command);
      if (command.constructor.name === 'GetCommand') {
        return { Item: { candidateId: 'usr_cdd_1', status: 'UNDER_REVIEW', jobId: 'job_001', companyId: 'comp_01' } };
      }
      return {};
    }
  };
  const res = await handleApplications(
    makeCandidateEvent({ path: '/api/v1/applications/app_001/withdraw', pathParameters: { id: 'app_001' } }),
    { docClient: mockDdb, tableName: 'test-table' }
  );

  assert.equal(res.statusCode, 200);
  assert.equal(JSON.parse(res.body).data.status, 'WITHDRAWN');
  const update = commands.find((command) => command.constructor.name === 'UpdateCommand');
  const removeLock = commands.find((command) => command.constructor.name === 'DeleteCommand');
  assert.ok(update);
  assert.equal(update.input.ExpressionAttributeValues[':withdrawn'], 'WITHDRAWN');
  assert.equal(removeLock.input.Key.SK, 'ACTIVE_APP#job_001');
});

for (const status of ['INVITED', 'ACCEPTED']) {
  test(`BR-STATE-02 rejects withdrawal from ${status} without mutating DynamoDB`, async () => {
    const commands = [];
    const mockDdb = {
      async send(command) {
        commands.push(command);
        if (command.input?.Key?.PK?.startsWith('USER#') || command.input?.Key?.PK === 'RBAC#ROLE') return {};
        return { Item: { candidateId: 'usr_cdd_1', status, jobId: 'job_001', companyId: 'comp_01' } };
      }
    };
    const res = await handleApplications(
      makeCandidateEvent({ path: '/api/v1/applications/app_001/withdraw', pathParameters: { id: 'app_001' } }),
      { docClient: mockDdb, tableName: 'test-table' }
    );

    assert.equal(res.statusCode, 409);
    assert.equal(JSON.parse(res.body).error.code, 'CONFLICT');
    assert.ok(commands.every((command) => command.constructor.name === 'GetCommand'));
    const appGets = commands.filter((command) => command.input?.Key?.PK === 'APP#app_001');
    assert.equal(appGets.length, 1);
  });
}

test('RCT12 records recruiter identity and client IP when issuing a CV access URL', async () => {
  const commands = [];
  const mockDdb = {
    async send(command) {
      commands.push(command);
      if (command.constructor.name === 'GetCommand') {
        return { Item: { companyId: 'comp_01', candidateId: 'usr_cdd_1', s3Key: 'verified/cv.pdf', status: 'UNDER_REVIEW' } };
      }
      return {};
    }
  };
  const res = await handleApplications(
    makeCandidateEvent({
      path: '/api/v1/applications/app_001/cv-access-url',
      pathParameters: { id: 'app_001' },
      headers: {
        'x-mock-user-id': 'usr_rct_1',
        'x-mock-email': 'recruiter@example.test',
        'x-mock-role': 'recruiter',
        'x-mock-company-id': 'comp_01'
      }
    }),
    {
      docClient: mockDdb,
      s3Client: { async send() { return {}; } },
      tableName: 'test-table',
      bucketName: 'test-bucket',
      getSignedUrl: async () => 'https://signed.example.test/cv'
    }
  );

  assert.equal(res.statusCode, 200);
  const auditCommand = commands.find((command) => command.constructor.name === 'PutCommand');
  assert.ok(auditCommand);
  assert.equal(auditCommand.input.Item.entityType, 'CV_ACCESS_LOG');
  assert.equal(auditCommand.input.Item.recruiterId, 'usr_rct_1');
  assert.equal(auditCommand.input.Item.sourceIp, '203.0.113.10');
});

test('CV access URL enforces cross-company Anti-IDOR for recruiters', async () => {
  const mockDdb = {
    async send(command) {
      assert.equal(command.constructor.name, 'GetCommand');
      if (command.input?.Key?.PK?.startsWith('USER#') || command.input?.Key?.PK === 'RBAC#ROLE') return {};
      return { Item: { companyId: 'comp_02', candidateId: 'usr_cdd_1', s3Key: 'verified/cv.pdf' } };
    }
  };
  const res = await handleApplications(
    makeCandidateEvent({
      path: '/api/v1/applications/app_001/cv-access-url',
      pathParameters: { id: 'app_001' },
      headers: {
        'x-mock-user-id': 'usr_rct_1',
        'x-mock-role': 'recruiter',
        'x-mock-company-id': 'comp_01'
      }
    }),
    { docClient: mockDdb, tableName: 'test-table' }
  );
  assert.equal(res.statusCode, 403);
});

function makeCompanyMemberEvent(overrides = {}) {
  return makeCandidateEvent({
    headers: {
      'x-mock-user-id': 'usr_team_1',
      'x-mock-user-email': 'team@example.test',
      'x-mock-platform-role': 'recruiter',
      'x-mock-company-role': 'interviewer',
      'x-mock-company-id': 'comp_01'
    },
    ...overrides
  });
}

test('Interviewer can read applications for an accessible company job', async () => {
  const mockDdb = {
    async send(command) {
      if (command.constructor.name === 'GetCommand') {
        return { Item: { companyId: 'comp_01', createdBy: 'usr_other' } };
      }
      return { Items: [] };
    }
  };
  const response = await handleApplications(
    makeCompanyMemberEvent({
      httpMethod: 'GET',
      path: '/api/v1/jobs/job_001/applications',
      pathParameters: { id: 'job_001' }
    }),
    { docClient: mockDdb, tableName: 'test-table' }
  );
  assert.equal(response.statusCode, 200);
});

test('Interviewer cannot change application status', async () => {
  const response = await handleApplications(
    makeCompanyMemberEvent({
      httpMethod: 'PATCH',
      path: '/api/v1/applications/app_001/status',
      pathParameters: { id: 'app_001' },
      body: JSON.stringify({ status: 'SHORTLISTED' })
    }),
    {
      docClient: { async send() {
        return { Item: { candidateId: 'usr_cdd_1', jobId: 'job_001', companyId: 'comp_01' } };
      } },
      tableName: 'test-table'
    }
  );
  assert.equal(response.statusCode, 403);
  assert.equal(JSON.parse(response.body).error.code, 'FORBIDDEN');
});

test('Recruiter member cannot read applications from another member job', async () => {
  const response = await handleApplications(
    makeCompanyMemberEvent({
      headers: {
        'x-mock-user-id': 'usr_team_1',
        'x-mock-user-email': 'team@example.test',
        'x-mock-platform-role': 'recruiter',
        'x-mock-company-role': 'recruiter_member',
        'x-mock-company-id': 'comp_01'
      },
      httpMethod: 'GET',
      path: '/api/v1/jobs/job_001/applications',
      pathParameters: { id: 'job_001' }
    }),
    {
      docClient: { async send() {
        return { Item: { companyId: 'comp_01', createdBy: 'usr_someone_else' } };
      } },
      tableName: 'test-table'
    }
  );
  assert.equal(response.statusCode, 403);
  assert.equal(JSON.parse(response.body).error.code, 'FORBIDDEN');
});
