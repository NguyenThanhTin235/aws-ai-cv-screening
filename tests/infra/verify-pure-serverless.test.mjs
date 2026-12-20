import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const cdkOutDir = path.resolve(currentDir, '../../infra/cdk.out');
const templateFiles = fs.readdirSync(cdkOutDir).filter((file) => file.endsWith('.template.json'));
const templates = templateFiles.map((file) => ({
  file,
  template: JSON.parse(fs.readFileSync(path.join(cdkOutDir, file), 'utf8'))
}));
const resources = templates.flatMap(({ file, template }) =>
  Object.entries(template.Resources || {}).map(([logicalId, resource]) => ({ file, logicalId, ...resource }))
);

function flattenStrings(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(flattenStrings).join('');
  if (value && typeof value === 'object') return Object.values(value).map(flattenStrings).join('');
  return '';
}

function includesWildcard(value) {
  return value === '*' || (Array.isArray(value) && value.includes('*'));
}

test('synthesized templates include all five stacks', () => {
  assert.equal(templateFiles.length, 5, `Expected 5 templates, found: ${templateFiles.join(', ')}`);
});

test('Pure Serverless stacks contain no VPC or NAT Gateway resources', () => {
  assert.equal(resources.filter((resource) => resource.Type === 'AWS::EC2::VPC').length, 0);
  assert.equal(resources.filter((resource) => resource.Type === 'AWS::EC2::NatGateway').length, 0);
});

test('every synthesized S3 bucket blocks all public access', () => {
  const buckets = resources.filter((resource) => resource.Type === 'AWS::S3::Bucket');
  assert.ok(buckets.length > 0, 'Expected synthesized S3 buckets');
  for (const bucket of buckets) {
    assert.deepEqual(
      bucket.Properties?.PublicAccessBlockConfiguration,
      {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true
      },
      `${bucket.file}:${bucket.logicalId} must block public access`
    );
  }
});

test('CV quarantine storage bucket has 1-day and 90-day lifecycle expiration rules', () => {
  const bucket = resources.find((resource) =>
    resource.file.includes('storage-and-queue') &&
    resource.Type === 'AWS::S3::Bucket' &&
    resource.Properties?.BucketName?.['Fn::Join']?.[1]?.some?.((part) =>
      typeof part === 'string' && part.includes('quarantine-')
    )
  );
  assert.ok(bucket, 'Could not find the quarantine CV bucket in StorageAndQueueStack');
  const rules = bucket.Properties?.LifecycleConfiguration?.Rules || [];
  assert.ok(rules.some((rule) => rule.ExpirationInDays === 1), 'Expected a 1-day expiration rule');
  assert.ok(rules.some((rule) => rule.ExpirationInDays === 90), 'Expected a 90-day expiration rule');
});

test('main DynamoDB table enables expire_at TTL', () => {
  const table = resources.find((resource) =>
    resource.file.includes('storage-and-queue') &&
    resource.Type === 'AWS::DynamoDB::Table' &&
    resource.Properties?.TableName === 'cv-portal-dev-main-table'
  );
  assert.ok(table, 'Could not find the main DynamoDB table');
  assert.deepEqual(table.Properties.TimeToLiveSpecification, {
    AttributeName: 'expire_at',
    Enabled: true
  });
});

test('no inline IAM policy grants wildcard action on wildcard resource', () => {
  const statements = [];
  for (const resource of resources) {
    if (resource.Type === 'AWS::IAM::Policy') {
      statements.push(...(resource.Properties?.PolicyDocument?.Statement || []));
    }
    if (resource.Type === 'AWS::IAM::Role') {
      for (const policy of resource.Properties?.Policies || []) {
        statements.push(...(policy.PolicyDocument?.Statement || []));
      }
    }
  }
  const violations = statements.filter((statement) =>
    (!statement.Effect || statement.Effect === 'Allow') &&
    includesWildcard(statement.Action) &&
    includesWildcard(statement.Resource)
  );
  assert.deepEqual(violations, [], 'Found an Allow statement with Action * and Resource *');
});

test('AI pipeline state machine uses exponential backoff retry', () => {
  const stateMachine = resources.find((resource) =>
    resource.file.includes('ai-pipeline') && resource.Type === 'AWS::StepFunctions::StateMachine'
  );
  assert.ok(stateMachine, 'Could not find the AI pipeline state machine');
  const definition = flattenStrings(stateMachine.Properties?.DefinitionString);
  assert.match(
    definition,
    /"IntervalSeconds":2,"MaxAttempts":3,"BackoffRate":2/,
    'Expected Retry with IntervalSeconds 2, MaxAttempts 3, and BackoffRate 2'
  );
});

test('no synthesized Lambda function enables ALLOW_MOCK_AUTH', () => {
  const lambdas = resources.filter((resource) => resource.Type === 'AWS::Lambda::Function');
  const violations = lambdas.filter((fn) =>
    fn.Properties?.Environment?.Variables?.ALLOW_MOCK_AUTH === 'true'
  );
  assert.deepEqual(violations, [], 'Found a synthesized Lambda with ALLOW_MOCK_AUTH=true');
});

test('compute Lambda log groups are retained for 14 days from the observability stack', () => {
  const expectedLogGroups = [
    'health-check', 'jobs', 'companies', 'applications', 'users', 'ai-review',
    'dsr-anonymize', 'privacy', 'admin', 'accounts-rbac', 'monitoring', 'notification-dispatcher',
    'notifications-api'
  ].map((name) => `/aws/lambda/cv-portal-dev-${name}`);
  const cvAssistantLogGroup = resources.find((resource) =>
    resource.file.includes('compute-and-api') &&
    resource.Type === 'AWS::Logs::LogGroup' &&
    resource.logicalId.startsWith('CvAssistantLogGroup')
  );
  assert.ok(cvAssistantLogGroup, 'Expected the existing CV assistant log group to remain managed');
  assert.equal(cvAssistantLogGroup.Properties?.RetentionInDays, 14);

  const retentionResources = resources.filter((resource) =>
    resource.file.includes('observability') && resource.Type === 'Custom::LogRetention'
  );
  const computeRetention = retentionResources.filter((resource) =>
    expectedLogGroups.includes(flattenStrings(resource.Properties?.LogGroupName))
  );
  const actualLogGroups = computeRetention.map((resource) => flattenStrings(resource.Properties?.LogGroupName)).sort();
  assert.deepEqual(actualLogGroups, [...expectedLogGroups].sort(), 'Expected retention for every compute Lambda log group');
  const violations = computeRetention.filter((resource) => resource.Properties?.RetentionInDays !== 14);
  assert.deepEqual(
    violations.map((resource) => ({ logicalId: resource.logicalId, retention: resource.Properties?.RetentionInDays })),
    [],
    'Every compute Lambda log group must have 14-day retention'
  );
});

test('SEC-03: DSR anonymization role covers all S3 CV prefixes and QuarantineBucket expires noncurrent versions', () => {
  const bucket = resources.find((resource) =>
    resource.file.includes('storage-and-queue') &&
    resource.Type === 'AWS::S3::Bucket' &&
    resource.Properties?.BucketName?.['Fn::Join']?.[1]?.some?.((part) =>
      typeof part === 'string' && part.includes('quarantine-')
    )
  );
  assert.ok(bucket, 'Could not find the quarantine CV bucket');
  const rules = bucket.Properties?.LifecycleConfiguration?.Rules || [];
  assert.ok(
    rules.some((rule) => rule.NoncurrentVersionExpiration?.NoncurrentDays === 30),
    'QuarantineBucket must expire noncurrent object versions after 30 days'
  );

  const dsrPolicy = resources.find((resource) =>
    resource.file.includes('compute-and-api') &&
    resource.Type === 'AWS::IAM::Policy' &&
    resource.logicalId.startsWith('DsrAnonymizeFunctionServiceRoleDefaultPolicy')
  );
  assert.ok(dsrPolicy, 'Could not find DsrAnonymizeFunction IAM policy');
  const policyText = flattenStrings(dsrPolicy.Properties?.PolicyDocument);
  for (const prefix of ['quarantine/*', 'verified/*', 'submitted-snapshots/*', 'cv-vault/*', 'cv-artifacts/vault/*']) {
    assert.ok(policyText.includes(prefix), `DSR policy must cover prefix ${prefix}`);
  }
  assert.ok(policyText.includes('s3:DeleteObjectVersion'), 'DSR policy must allow s3:DeleteObjectVersion');
  assert.ok(policyText.includes('cognito-idp:AdminUserGlobalSignOut'), 'DSR policy must allow AdminUserGlobalSignOut');
});

test('Phase 1 infra: NotificationQueue KMS/visibility/concurrency & StateMachine Fail states and snapshot S3 read', () => {
  const notifQueue = resources.find((resource) =>
    resource.file.includes('compute-and-api') &&
    resource.Type === 'AWS::SQS::Queue' &&
    resource.Properties?.QueueName === 'cv-portal-dev-notification-queue'
  );
  assert.ok(notifQueue, 'Could not find NotificationQueue');
  assert.ok(notifQueue.Properties?.KmsMasterKeyId, 'NotificationQueue must enable KMS encryption');
  assert.equal(notifQueue.Properties?.VisibilityTimeout, 180);

  const notifMapping = resources.find((resource) =>
    resource.file.includes('compute-and-api') &&
    resource.Type === 'AWS::Lambda::EventSourceMapping' &&
    resource.logicalId.includes('NotificationDispatcherFunction')
  );
  assert.ok(notifMapping, 'Could not find NotificationDispatcher EventSourceMapping');
  assert.equal(notifMapping.Properties?.ScalingConfig?.MaximumConcurrency, 5);

  const stateMachine = resources.find((resource) =>
    resource.file.includes('ai-pipeline') && resource.Type === 'AWS::StepFunctions::StateMachine'
  );
  assert.ok(stateMachine, 'Could not find AiScreeningStateMachine');
  const definition = flattenStrings(stateMachine.Properties?.DefinitionString);
  assert.ok(
    definition.includes('"NoApplicationFound":{"Type":"Fail"'),
    'NoApplicationFound must be a Fail state'
  );
  assert.ok(
    definition.includes('"FailedBeforeAppResolved":{"Type":"Fail"'),
    'FailedBeforeAppResolved must be a Fail state'
  );

  const sfnRolePolicy = resources.find((resource) =>
    resource.file.includes('ai-pipeline') &&
    resource.Type === 'AWS::IAM::Policy' &&
    resource.logicalId.startsWith('AiScreeningStateMachineRoleDefaultPolicy')
  );
  assert.ok(sfnRolePolicy, 'Could not find StateMachine IAM policy');
  assert.ok(
    flattenStrings(sfnRolePolicy.Properties?.PolicyDocument).includes('submitted-snapshots/*'),
    'StateMachine must grant read access to submitted-snapshots/*'
  );
});

test('Phase 3 infra: ARM64 Lambdas, API GW throttling, CloudFront public cache, and zero Custom::LogRetention in ai-pipeline/auth-and-edge', () => {
  const computeLambdas = resources.filter((resource) =>
    resource.file.includes('compute-and-api') && resource.Type === 'AWS::Lambda::Function'
  );
  assert.ok(computeLambdas.length >= 14, 'Expected at least 14 Lambda functions in compute-and-api');
  const nonArmLambdas = computeLambdas.filter(
    (fn) => !Array.isArray(fn.Properties?.Architectures) || !fn.Properties.Architectures.includes('arm64')
  );
  assert.deepEqual(
    nonArmLambdas.map((fn) => fn.logicalId),
    [],
    'Every Lambda in compute-and-api must run on ARM64'
  );

  const stage = resources.find((resource) =>
    resource.file.includes('compute-and-api') && resource.Type === 'AWS::ApiGateway::Stage'
  );
  assert.ok(stage, 'Could not find RestApi Stage');
  const settings = stage.Properties?.MethodSettings || [];
  assert.ok(
    settings.some((s) => s.ThrottlingRateLimit === 100 && s.ThrottlingBurstLimit === 200),
    'RestApi Stage must configure ThrottlingRateLimit 100 and ThrottlingBurstLimit 200'
  );

  const dist = resources.find((resource) =>
    resource.file.includes('compute-and-api') && resource.Type === 'AWS::CloudFront::Distribution'
  );
  assert.ok(dist, 'Could not find CloudFront ApiDistribution');
  const behaviors = dist.Properties?.DistributionConfig?.CacheBehaviors || [];
  const patterns = behaviors.map((b) => b.PathPattern);
  assert.ok(patterns.includes('api/v1/jobs'), 'CloudFront must cache api/v1/jobs');
  assert.ok(patterns.includes('api/v1/public/*'), 'CloudFront must cache api/v1/public/*');

  const unwantedLogRetentions = resources.filter((resource) =>
    (resource.file.includes('ai-pipeline') || resource.file.includes('auth-and-edge')) &&
    resource.Type === 'Custom::LogRetention'
  );
  assert.deepEqual(
    unwantedLogRetentions.map((r) => `${r.file}:${r.logicalId}`),
    [],
    'ai-pipeline and auth-and-edge must use explicit LogGroups instead of Custom::LogRetention'
  );
});
