import test from 'node:test';
import assert from 'node:assert/strict';

import {
  resolveAndLock,
  InvalidPdfError,
  ApplicationNotReadyError
} from '../../dist/functions/pipeline/resolve/index.js';
import {
  collectAndRedact,
  TextractJobFailedError
} from '../../dist/functions/pipeline/extract/index.js';
import { persistPipelineResult } from '../../dist/functions/pipeline/persist/index.js';

test('resolveAndLock normalizes Pipes array payload and locks INITIAL PDF', async () => {
  const sentDdb = [];
  const mockDdb = {
    async send(cmd) {
      sentDdb.push(cmd);
      if (cmd.input?.Key?.PK === 'DOC#doc_123') {
        return { Item: { applicationId: 'app_123' } };
      }
      if (cmd.input?.Key?.PK === 'APP#app_123') {
        return { Item: { applicationId: 'app_123', jobId: 'job_1', candidateId: 'usr_1', companyId: 'comp_1' } };
      }
      return {};
    }
  };
  const mockS3 = {
    async send() {
      return {
        Body: {
          async transformToByteArray() {
            return Buffer.from('%PDF-1.7\n...');
          }
        }
      };
    }
  };

  const pipesEvent = [
    {
      body: JSON.stringify({
        detail: {
          s3ObjectDetails: {
            bucketName: 'my-bucket',
            objectKey: 'quarantine/comp_1/job_1/doc_123.pdf',
            versionId: 'ver_abc'
          }
        }
      })
    }
  ];

  const res = await resolveAndLock(pipesEvent, { docClient: mockDdb, s3Client: mockS3 });
  assert.equal(res.skip, false);
  assert.equal(res.mode, 'INITIAL');
  assert.equal(res.applicationId, 'app_123');
  assert.equal(res.versionId, 'ver_abc');
  assert.equal(sentDdb.length, 3);
});

test('resolveAndLock returns skip=true when idempotency ConditionExpression fails', async () => {
  const mockDdb = {
    async send(cmd) {
      if (cmd.constructor.name === 'UpdateCommand') {
        const err = new Error('Conditional check failed');
        err.name = 'ConditionalCheckFailedException';
        throw err;
      }
      if (cmd.input?.Key?.PK === 'DOC#doc_123') return { Item: { applicationId: 'app_123' } };
      if (cmd.input?.Key?.PK === 'APP#app_123') return { Item: { applicationId: 'app_123' } };
      return {};
    }
  };
  const mockS3 = {
    async send() {
      return { Body: { async transformToByteArray() { return Buffer.from('%PDF-1.4'); } } };
    }
  };

  const res = await resolveAndLock(
    { detail: { s3ObjectDetails: { bucketName: 'b', objectKey: 'quarantine/c/j/doc_123.pdf', versionId: 'v1' } } },
    { docClient: mockDdb, s3Client: mockS3 }
  );
  assert.equal(res.skip, true);
  assert.equal(res.reason, 'ALREADY_PROCESSED');
});

test('resolveAndLock throws InvalidPdfError when magic bytes are not %PDF-', async () => {
  const mockDdb = {
    async send(cmd) {
      if (cmd.input?.Key?.PK === 'DOC#doc_bad') return { Item: { applicationId: 'app_bad' } };
      return { Item: { applicationId: 'app_bad' } };
    }
  };
  const mockS3 = {
    async send() {
      return { Body: { async transformToByteArray() { return Buffer.from('MZ\x90\x00FAKE_EXE'); } } };
    }
  };

  await assert.rejects(
    () =>
      resolveAndLock(
        { detail: { s3ObjectDetails: { bucketName: 'b', objectKey: 'quarantine/c/j/doc_bad.pdf' } } },
        { docClient: mockDdb, s3Client: mockS3 }
      ),
    (err) => err instanceof InvalidPdfError && err.name === 'InvalidPdfError'
  );
});

test('resolveAndLock throws ApplicationNotReadyError when DOC# pointer is missing', async () => {
  const mockDdb = { async send() { return {}; } };
  await assert.rejects(
    () =>
      resolveAndLock(
        { detail: { s3ObjectDetails: { bucketName: 'b', objectKey: 'quarantine/c/j/doc_wait.pdf' } } },
        { docClient: mockDdb }
      ),
    (err) => err instanceof ApplicationNotReadyError
  );
});

test('resolveAndLock RESCORE reuses sanitized.txt when present, or falls back to INITIAL when missing', async () => {
  const mockDdb = {
    async send(cmd) {
      if (cmd.input?.Key?.PK === 'APP#app_1') {
        return { Item: { applicationId: 'app_1', jobId: 'job_1', candidateId: 'u1', companyId: 'c1', s3Key: 'quarantine/c1/job_1/d1.pdf' } };
      }
      return {};
    }
  };
  const mockS3WithSanitized = {
    async send() { return {}; } // HeadObject succeeds
  };

  const resCached = await resolveAndLock(
    { mode: 'RESCORE', applicationId: 'app_1' },
    { docClient: mockDdb, s3Client: mockS3WithSanitized, bucketName: 'b' }
  );
  assert.equal(resCached.mode, 'RESCORE');
  assert.equal(resCached.sanitizedS3Key, 'verified/app_1/sanitized.txt');

  const mockS3NoSanitized = {
    async send(cmd) {
      if (cmd.constructor.name === 'HeadObjectCommand') {
        throw new Error('NotFound');
      }
      return { Body: { async transformToByteArray() { return Buffer.from('%PDF-1.5'); } } };
    }
  };

  const resFallback = await resolveAndLock(
    { mode: 'RESCORE', applicationId: 'app_1' },
    { docClient: mockDdb, s3Client: mockS3NoSanitized, bucketName: 'b' }
  );
  assert.equal(resFallback.mode, 'INITIAL');
});

test('collectAndRedact increments pollCount and returns without persisting while Textract is in progress', async () => {
  let ddbCalls = 0;
  let s3Calls = 0;
  const result = await collectAndRedact(
    { applicationId: 'app_1', jobId: 'j1', candidateId: 'u1', companyId: 'c1', textractJobId: 'tj_1', pollCount: 2 },
    {
      textractClient: { async send() { return { JobStatus: 'IN_PROGRESS' }; } },
      docClient: { async send() { ddbCalls += 1; return {}; } },
      s3Client: { async send() { s3Calls += 1; return {}; } }
    }
  );

  assert.equal(result.textractStatus, 'IN_PROGRESS');
  assert.equal(result.pollCount, 3);
  assert.equal(ddbCalls, 0);
  assert.equal(s3Calls, 0);
});

test('collectAndRedact throws TextractJobFailedError on FAILED status', async () => {
  const mockTextract = {
    async send() {
      return { JobStatus: 'FAILED', StatusMessage: 'Unsupported document' };
    }
  };

  await assert.rejects(
    () =>
      collectAndRedact(
        { applicationId: 'app_1', jobId: 'j1', candidateId: 'u1', companyId: 'c1', textractJobId: 'tj_1' },
        { textractClient: mockTextract }
      ),
    (err) => err instanceof TextractJobFailedError && err.name === 'TextractJobFailedError'
  );
});

test('persistPipelineResult records manual-review status and reason', async () => {
  const updates = [];
  const mockDdb = {
    async send(cmd) {
      updates.push(cmd);
      return {};
    }
  };

  const result = await persistPipelineResult(
    {
      persistMode: 'MANUAL_REVIEW',
      applicationId: 'app_1',
      jobId: 'job_1',
      manualReviewReason: 'LOW_OCR_CONFIDENCE'
    },
    { docClient: mockDdb }
  );

  assert.equal(result.aiStatus, 'NEEDS_MANUAL_REVIEW');
  assert.equal(result.manualReviewReason, 'LOW_OCR_CONFIDENCE');
  assert.equal(updates.length, 1);
  assert.equal(updates[0].input.Key.PK, 'APP#app_1');
  assert.equal(updates[0].input.ExpressionAttributeValues[':manual'], 'NEEDS_MANUAL_REVIEW');
  assert.equal(updates[0].input.ExpressionAttributeValues[':reason'], 'LOW_OCR_CONFIDENCE');
});

test('persistPipelineResult writes EVAL#v001 and GSI1SK on COMPLETED, and skips FAILED with no applicationId', async () => {
  const txCmds = [];
  const mockDdb = {
    async send(cmd) {
      if (cmd.input?.Key?.PK === 'APP#app_1') {
        return { Item: { applicationId: 'app_1', evalVersion: 0, jobId: 'job_1', candidateId: 'u1', companyId: 'c1' } };
      }
      txCmds.push(cmd);
      return {};
    }
  };

  const evalPayload = {
    totalScore: 82,
    matchLevel: 'STRONG_MATCH',
    criteriaScores: {
      technicalSkills: { score: 32, maxScore: 40, analysis: 'Strong AWS skills.' },
      workExperience: { score: 26, maxScore: 30, analysis: '3+ years distributed systems.' },
      educationCertifications: { score: 12, maxScore: 15, analysis: 'BS CS degree.' },
      softSkillsPresentation: { score: 12, maxScore: 15, analysis: 'Well structured CV.' }
    },
    keyStrengths: ['AWS'],
    areasForImprovement: ['TypeScript'],
    executiveSummary: 'Good candidate for senior backend engineer role.',
    suggestedInterviewQuestions: ['Q1', 'Q2']
  };

  const completed = await persistPipelineResult(
    { persistMode: 'COMPLETED', applicationId: 'app_1', evaluation: evalPayload },
    { docClient: mockDdb }
  );
  assert.equal(completed.aiStatus, 'COMPLETED');
  assert.equal(completed.evalVersion, 1);
  assert.equal(txCmds[0].input.TransactItems[0].Put.Item.SK, 'EVAL#v001');
  assert.equal(txCmds[0].input.TransactItems[1].Update.ExpressionAttributeValues[':gsi1sk'], 'SCORE#082#app_1');

  const skipped = await persistPipelineResult({ persistMode: 'FAILED', failureReason: 'bad' }, { docClient: mockDdb });
  assert.equal(skipped.skipped, true);
});

test('resolveAndLock rejects malformed input and GuardDuty events without an object key', async () => {
  await assert.rejects(() => resolveAndLock(null, { docClient: { async send() { return {}; } } }), InvalidPdfError);
  await assert.rejects(
    () => resolveAndLock({ detail: { s3ObjectDetails: {} } }, { docClient: { async send() { return {}; } } }),
    InvalidPdfError
  );
});

test('resolveAndLock rejects RESCORE when the application is missing and skips a concurrent cached rescore', async () => {
  await assert.rejects(
    () => resolveAndLock(
      { mode: 'RESCORE', applicationId: 'missing-app' },
      { docClient: { async send() { return {}; } }, s3Client: { async send() { return {}; } }, bucketName: 'b' }
    ),
    ApplicationNotReadyError
  );

  const mockDdb = {
    async send(cmd) {
      if (cmd.constructor.name === 'GetCommand') {
        return { Item: { applicationId: 'app_1', jobId: 'job_1', candidateId: 'u1', companyId: 'c1', s3Key: 'quarantine/c1/job_1/d1.pdf' } };
      }
      const error = new Error('Concurrent update');
      error.name = 'ConditionalCheckFailedException';
      throw error;
    }
  };
  const result = await resolveAndLock(
    { mode: 'RESCORE', applicationId: 'app_1' },
    { docClient: mockDdb, s3Client: { async send() { return {}; } }, bucketName: 'b' }
  );
  assert.equal(result.skip, true);
  assert.equal(result.reason, 'RESCORE_ALREADY_RUNNING');
});

test('resolveAndLock skips a concurrent fallback RESCORE after confirming the cached text is absent', async () => {
  const mockDdb = {
    async send(cmd) {
      if (cmd.constructor.name === 'GetCommand') {
        return { Item: { applicationId: 'app_1', jobId: 'job_1', candidateId: 'u1', companyId: 'c1', s3Key: 'quarantine/c1/job_1/d1.pdf' } };
      }
      const error = new Error('Concurrent update');
      error.name = 'ConditionalCheckFailedException';
      throw error;
    }
  };
  const mockS3 = {
    async send(cmd) {
      if (cmd.constructor.name === 'HeadObjectCommand') throw new Error('NotFound');
      return { Body: { async transformToByteArray() { return Buffer.from('%PDF-1.7'); } } };
    }
  };

  const result = await resolveAndLock(
    { mode: 'RESCORE', applicationId: 'app_1' },
    { docClient: mockDdb, s3Client: mockS3, bucketName: 'b' }
  );
  assert.equal(result.skip, true);
  assert.equal(result.reason, 'ALREADY_PROCESSING');
});

test('resolveAndLock marks a verified Candidate CV Vault document as clean', async () => {
  const updates = [];
  const mockDdb = {
    async send(cmd) {
      if (cmd.constructor.name === 'GetCommand') {
        return { Item: { targetType: 'VAULT_CV', userId: 'user_1', cvId: 'cv_1' } };
      }
      updates.push(cmd);
      return {};
    }
  };
  const mockS3 = {
    async send() {
      return { Body: { async transformToByteArray() { return Buffer.from('%PDF-1.7'); } } };
    }
  };

  const result = await resolveAndLock(
    { detail: { s3ObjectDetails: { bucketName: 'b', objectKey: 'cv-vault/user_1/cv_1.pdf', versionId: 'null' } } },
    { docClient: mockDdb, s3Client: mockS3 }
  );
  assert.equal(result.skip, true);
  assert.equal(result.reason, 'VAULT_CV_VERIFIED');
  assert.equal(result.documentId, 'cv_1');
  assert.equal(updates.length, 1);
});

test('resolveAndLock rejects document pointers without an application and missing application records', async () => {
  await assert.rejects(
    () => resolveAndLock(
      { detail: { s3ObjectDetails: { objectKey: 'quarantine/c/j/doc_1.pdf' } } },
      { docClient: { async send() { return { Item: { documentId: 'doc_1' } }; } } }
    ),
    ApplicationNotReadyError
  );

  const mockDdb = {
    async send(cmd) {
      if (cmd.input?.Key?.PK === 'DOC#doc_2') return { Item: { applicationId: 'app_2' } };
      return {};
    }
  };
  await assert.rejects(
    () => resolveAndLock(
      { detail: { s3ObjectDetails: { objectKey: 'quarantine/c/j/doc_2.pdf' } } },
      { docClient: mockDdb }
    ),
    ApplicationNotReadyError
  );
});

test('collectAndRedact processes PARTIAL_SUCCESS blocks instead of failing the pipeline', async () => {
  const s3Puts = [];
  const res = await collectAndRedact(
    { applicationId: 'app_partial', jobId: 'j1', candidateId: 'u1', companyId: 'c1', textractJobId: 'tj_partial' },
    {
      textractClient: {
        async send() {
          return {
            JobStatus: 'PARTIAL_SUCCESS',
            StatusMessage: 'Page 2 unreadable',
            Blocks: [{ BlockType: 'LINE', Text: 'Node.js TypeScript Backend Engineer', Confidence: 94, Page: 1 }]
          };
        }
      },
      docClient: { async send() { return { Item: { candidateName: 'Nguyen Van A' } }; } },
      s3Client: { async send(cmd) { s3Puts.push(cmd.input); return {}; } },
      bucketName: 'test-bucket'
    }
  );
  assert.equal(res.textractStatus, 'SUCCEEDED');
  assert.equal(res.pageCount, 1);
  assert.equal(s3Puts.length, 1);
  assert.equal(s3Puts[0].Key, 'verified/app_partial/sanitized.txt');
});
