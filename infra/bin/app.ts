#!/usr/bin/env node
import 'source-map-support/register';
import * as cdk from 'aws-cdk-lib';
import { getEnvironmentConfig } from '../config/environment';
import { AuthAndEdgeStack } from '../lib/stacks/auth-and-edge-stack';
import { StorageAndQueueStack } from '../lib/stacks/storage-and-queue-stack';
import { AiPipelineStack } from '../lib/stacks/ai-pipeline-stack';
import { ComputeAndApiStack } from '../lib/stacks/compute-and-api-stack';
import { ObservabilityStack } from '../lib/stacks/observability-stack';

const app = new cdk.App();
const config = getEnvironmentConfig();

const env: cdk.Environment = {
  account: process.env.CDK_DEFAULT_ACCOUNT || process.env.AWS_ACCOUNT_ID || '145443242997',
  region: config.region
};

// 1. Storage & Queue Stack (S3 Quarantine, DynamoDB Main Table, SQS, DLQ, KMS)
const storageAndQueueStack = new StorageAndQueueStack(
  app,
  `${config.projectName}-${config.stage}-storage-and-queue`,
  {
    env,
    config,
    description: `Storage & Queue Stack for ${config.projectName} (${config.stage})`
  }
);

// 2. Auth & Edge Stack (Cognito User Pool, App Client, RBAC Groups, WAF)
const authAndEdgeStack = new AuthAndEdgeStack(
  app,
  `${config.projectName}-${config.stage}-auth-and-edge`,
  {
    env,
    config,
    mainTable: storageAndQueueStack.mainTable,
    encryptionKey: storageAndQueueStack.encryptionKey,
    description: `Auth & Edge Stack for ${config.projectName} (${config.stage})`
  }
);
authAndEdgeStack.addStackDependency(storageAndQueueStack);

// 3. AI Pipeline & WebSocket Stack (Step Functions, Textract, Bedrock, Pipes, WebSocket)
const aiPipelineStack = new AiPipelineStack(
  app,
  `${config.projectName}-${config.stage}-ai-pipeline`,
  {
    env,
    config,
    userPool: authAndEdgeStack.userPool,
    userPoolClient: authAndEdgeStack.userPoolClient,
    mainTable: storageAndQueueStack.mainTable,
    quarantineBucket: storageAndQueueStack.quarantineBucket,
    cvQueue: storageAndQueueStack.cvQueue,
    encryptionKey: storageAndQueueStack.encryptionKey,
    description: `AI Pipeline & WebSocket Stack for ${config.projectName} (${config.stage})`
  }
);
aiPipelineStack.addStackDependency(authAndEdgeStack);
aiPipelineStack.addStackDependency(storageAndQueueStack);

// 4. Compute & API Stack (API Gateway REST, Cognito Authorizer, Lambdas, CloudFront, WAF)
const computeAndApiStack = new ComputeAndApiStack(
  app,
  `${config.projectName}-${config.stage}-compute-and-api`,
  {
    env,
    config,
    userPool: authAndEdgeStack.userPool,
    mainTable: storageAndQueueStack.mainTable,
    quarantineBucket: storageAndQueueStack.quarantineBucket,
    cvQueue: storageAndQueueStack.cvQueue,
    cvDlq: storageAndQueueStack.cvDlq,
    encryptionKey: storageAndQueueStack.encryptionKey,
    stateMachine: aiPipelineStack.stateMachine,
    webSocketCallbackUrl: aiPipelineStack.webSocketStage.callbackUrl,
    webSocketManagementApiArn: aiPipelineStack.webSocketApi.arnForExecuteApiV2(
      'POST/@connections/*',
      config.stage
    ),
    webAclArn: authAndEdgeStack.webAclArn,
    monitoredPipelineFunctions: aiPipelineStack.pipelineFunctions,
    description: `Compute & API Stack for ${config.projectName} (${config.stage})`
  }
);
computeAndApiStack.addStackDependency(authAndEdgeStack);
computeAndApiStack.addStackDependency(storageAndQueueStack);
computeAndApiStack.addStackDependency(aiPipelineStack);

// 5. Observability Stack (CloudWatch Dashboard, Alarms)
const observabilityStack = new ObservabilityStack(
  app,
  `${config.projectName}-${config.stage}-observability`,
  {
    env,
    config,
    restApi: computeAndApiStack.restApi,
    healthFunction: computeAndApiStack.healthFunction,
    cvQueue: storageAndQueueStack.cvQueue,
    cvDlq: storageAndQueueStack.cvDlq,
    stateMachine: aiPipelineStack.stateMachine,
    mainTable: storageAndQueueStack.mainTable,
    encryptionKey: storageAndQueueStack.encryptionKey,
    notificationQueue: computeAndApiStack.notificationQueue,
    notificationDlq: computeAndApiStack.notificationDlq,
    monitoredFunctions: [
      computeAndApiStack.healthFunction, computeAndApiStack.jobsFunction, computeAndApiStack.companiesFunction,
      computeAndApiStack.applicationsFunction, computeAndApiStack.usersFunction, computeAndApiStack.aiReviewFunction,
      computeAndApiStack.cvAssistantFunction, computeAndApiStack.privacyFunction, computeAndApiStack.dsrAnonymizeFunction,
      computeAndApiStack.adminFunction, computeAndApiStack.accountsFunction, computeAndApiStack.monitoringFunction,
      ...aiPipelineStack.pipelineFunctions
    ],
    description: `Observability & Monitoring Stack for ${config.projectName} (${config.stage})`
  }
);
observabilityStack.addStackDependency(computeAndApiStack);
observabilityStack.addStackDependency(storageAndQueueStack);
observabilityStack.addStackDependency(aiPipelineStack);

// Global Tagging
const tags = {
  Project: config.projectName,
  Environment: config.stage,
  ManagedBy: 'AWS-CDK',
  ArchitectureVersion: 'v12.0-Pure-Serverless'
};

Object.entries(tags).forEach(([key, value]) => {
  cdk.Tags.of(app).add(key, value);
});

app.synth();

