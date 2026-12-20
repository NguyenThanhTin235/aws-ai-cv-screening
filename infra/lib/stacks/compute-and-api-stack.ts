import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as apigateway from 'aws-cdk-lib/aws-apigateway';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as nodejs from 'aws-cdk-lib/aws-lambda-nodejs';
import { SqsEventSource } from 'aws-cdk-lib/aws-lambda-event-sources';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as sfn from 'aws-cdk-lib/aws-stepfunctions';
import * as kms from 'aws-cdk-lib/aws-kms';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as wafv2 from 'aws-cdk-lib/aws-wafv2';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import { EnvironmentConfig } from '../../config/environment';

export interface ComputeAndApiStackProps extends cdk.StackProps {
  config: EnvironmentConfig;
  userPool: cognito.IUserPool;
  mainTable: dynamodb.ITable;
  quarantineBucket: s3.IBucket;
  cvQueue?: sqs.IQueue;
  cvDlq?: sqs.IQueue;
  encryptionKey?: kms.IKey;
  stateMachine?: sfn.IStateMachine;
  webSocketCallbackUrl?: string;
  webSocketManagementApiArn: string;
  webAclArn?: string;
  monitoredPipelineFunctions?: lambda.IFunction[];
}

export class ComputeAndApiStack extends cdk.Stack {
  public readonly restApi: apigateway.RestApi;
  public readonly authorizer: apigateway.CognitoUserPoolsAuthorizer;
  public readonly healthFunction: nodejs.NodejsFunction;
  public readonly jobsFunction: lambda.Function;
  public readonly companiesFunction: lambda.Function;
  public readonly applicationsFunction: lambda.Function;
  public readonly usersFunction: lambda.Function;
  public readonly aiReviewFunction: nodejs.NodejsFunction;
  public readonly cvAssistantFunction: nodejs.NodejsFunction;
  public readonly cvAnalysisWorkerFunction: nodejs.NodejsFunction;
  public readonly cvAnalysisQueue: sqs.Queue;
  public readonly cvAnalysisDlq: sqs.Queue;
  public readonly privacyFunction: nodejs.NodejsFunction;
  public readonly dsrAnonymizeFunction: nodejs.NodejsFunction;
  public readonly adminFunction: nodejs.NodejsFunction;
  public readonly accountsFunction: nodejs.NodejsFunction;
  public readonly monitoringFunction: nodejs.NodejsFunction;
  public readonly notificationQueue: sqs.Queue;
  public readonly notificationDlq: sqs.Queue;
  public readonly webAclAssociation?: wafv2.CfnWebACLAssociation;
  public readonly distribution: cloudfront.Distribution;

  constructor(scope: Construct, id: string, props: ComputeAndApiStackProps) {
    super(scope, id, props);

    const { config, userPool, mainTable, quarantineBucket } = props;
    const backendDir = path.join(__dirname, '../../../backend');
    const responseCorsEnvironment: Record<string, string> = config.stage === 'prod'
      ? {
          CORS_ALLOW_ORIGIN: config.corsAllowedOrigins[0] || '',
          CORS_ALLOWED_ORIGINS: config.corsAllowedOrigins.join(',')
        }
      : {};

    // 1. Amazon API Gateway REST API (Pure Serverless - Zero VPC)
    this.restApi = new apigateway.RestApi(this, 'RestApi', {
      restApiName: `${config.projectName}-${config.stage}-rest-api`,
      description: `AI CV Screening Portal REST API (${config.stage}) - Pure Serverless v12.0`,
      cloudWatchRole: false,
      deployOptions: {
        stageName: config.stage,
        metricsEnabled: true,
        throttlingRateLimit: 100,
        throttlingBurstLimit: 200
      },
      defaultCorsPreflightOptions: {
        allowOrigins: config.corsAllowedOrigins,
        allowMethods: apigateway.Cors.ALL_METHODS,
        allowHeaders: [
          'Content-Type',
          'Authorization',
          'X-Amz-Date',
          'X-Api-Key',
          'X-Amz-Security-Token',
          'X-Trace-Id',
          ...(config.stage === 'prod' ? [] : [
            'X-Mock-User-Email',
            'X-Mock-User-Role',
            'X-Mock-User-Id',
            'X-Mock-Company-Id'
          ])
        ]
      }
    });

    const corsGatewayResponseHeaders = {
      'Access-Control-Allow-Origin': `'${config.corsAllowedOrigins[0] || "*"}'`,
      'Access-Control-Allow-Headers':
        `'Content-Type,Authorization,X-Amz-Date,X-Api-Key,X-Amz-Security-Token,X-Trace-Id${config.stage === 'prod' ? '' : ',X-Mock-User-Email,X-Mock-User-Role,X-Mock-User-Id,X-Mock-Company-Id'}'`,
      'Access-Control-Allow-Methods': "'OPTIONS,GET,PUT,POST,DELETE,PATCH,HEAD'"
    };

    this.restApi.addGatewayResponse('Default4xxGatewayResponse', {
      type: apigateway.ResponseType.DEFAULT_4XX,
      responseHeaders: corsGatewayResponseHeaders
    });

    this.restApi.addGatewayResponse('Default5xxGatewayResponse', {
      type: apigateway.ResponseType.DEFAULT_5XX,
      responseHeaders: corsGatewayResponseHeaders
    });

    // 2. Cognito User Pools Authorizer
    this.authorizer = new apigateway.CognitoUserPoolsAuthorizer(this, 'CognitoAuthorizer', {
      cognitoUserPools: [userPool],
      authorizerName: `${config.projectName}-${config.stage}-cognito-authorizer`,
      identitySource: 'method.request.header.Authorization'
    });

    // 3. Health Check Lambda Function
    this.healthFunction = new nodejs.NodejsFunction(this, 'HealthCheckFunction', {
      functionName: `${config.projectName}-${config.stage}-health-check`,
      runtime: lambda.Runtime.NODEJS_20_X,
      architecture: lambda.Architecture.ARM_64,
      projectRoot: backendDir,
      depsLockFilePath: path.join(backendDir, 'package-lock.json'),
      entry: path.join(backendDir, 'functions/api/health/index.ts'),
      timeout: cdk.Duration.seconds(10),
      memorySize: 256,
      bundling: {
        minify: true,
        sourceMap: false,
        target: 'node20',
        externalModules: ['@aws-sdk/*']
      },
      environment: {
        ...responseCorsEnvironment,
        STAGE: config.stage,
        PROJECT_NAME: config.projectName,
        TABLE_NAME: mainTable.tableName
      }
    });

    // Grant least privilege read to DynamoDB table if needed for health probing
    mainTable.grantReadData(this.healthFunction);

    // 4. API Endpoints
    const apiResource = this.restApi.root.addResource('api');
    const v1Resource = apiResource.addResource('v1');
    const healthResource = v1Resource.addResource('health');

    // GET /api/v1/health (Public endpoint for uptime/health checks)
    healthResource.addMethod(
      'GET',
      new apigateway.LambdaIntegration(this.healthFunction)
    );

    // GET /api/v1/auth/me (Protected endpoint requiring Cognito JWT token)
    const authResource = v1Resource.addResource('auth');
    const meResource = authResource.addResource('me');
    meResource.addMethod(
      'GET',
      new apigateway.LambdaIntegration(this.healthFunction),
      {
        authorizer: this.authorizer,
        authorizationType: apigateway.AuthorizationType.COGNITO
      }
    );

    const commonApiNodeProps = {
      runtime: lambda.Runtime.NODEJS_20_X,
      architecture: lambda.Architecture.ARM_64,
      projectRoot: backendDir,
      depsLockFilePath: path.join(backendDir, 'package-lock.json'),
      bundling: {
        minify: true,
        sourceMap: false,
        target: 'node20',
        externalModules: ['@aws-sdk/*']
      }
    };

    // 4.1 Jobs Lambda Function
    this.jobsFunction = new nodejs.NodejsFunction(this, 'JobsFunction', {
      ...commonApiNodeProps,
      functionName: `${config.projectName}-${config.stage}-jobs`,
      entry: path.join(backendDir, 'functions/api/jobs/index.ts'),
      timeout: cdk.Duration.seconds(15),
      memorySize: 512,
      environment: {
        ...responseCorsEnvironment,
        STAGE: config.stage,
        PROJECT_NAME: config.projectName,
        TABLE_NAME: mainTable.tableName
      }
    });
    mainTable.grantReadWriteData(this.jobsFunction);

    // 4.2 Companies Lambda Function
    this.companiesFunction = new nodejs.NodejsFunction(this, 'CompaniesFunction', {
      ...commonApiNodeProps,
      functionName: `${config.projectName}-${config.stage}-companies`,
      entry: path.join(backendDir, 'functions/api/companies/index.ts'),
      timeout: cdk.Duration.seconds(15),
      memorySize: 256,
      environment: {
        ...responseCorsEnvironment,
        STAGE: config.stage,
        PROJECT_NAME: config.projectName,
        TABLE_NAME: mainTable.tableName
      }
    });
    mainTable.grantReadWriteData(this.companiesFunction);

    // 4.3 Applications Lambda Function (Step 1-2-3 Upload Quarantine & Submit)
    this.applicationsFunction = new nodejs.NodejsFunction(this, 'ApplicationsFunction', {
      ...commonApiNodeProps,
      functionName: `${config.projectName}-${config.stage}-applications`,
      entry: path.join(backendDir, 'functions/api/applications/index.ts'),
      timeout: cdk.Duration.seconds(15),
      memorySize: 512,
      environment: {
        ...responseCorsEnvironment,
        STAGE: config.stage,
        PROJECT_NAME: config.projectName,
        TABLE_NAME: mainTable.tableName,
        QUARANTINE_BUCKET: quarantineBucket.bucketName,
        CV_QUEUE_URL: props.cvQueue?.queueUrl || '',
        STATE_MACHINE_ARN: props.stateMachine?.stateMachineArn || '',
        SES_SENDER_EMAIL: config.notificationSenderEmail || 'tinthanhn81@gmail.com'
      }
    });
    mainTable.grantReadWriteData(this.applicationsFunction);
    quarantineBucket.grantPut(this.applicationsFunction, 'quarantine/*');
    quarantineBucket.grantPut(this.applicationsFunction, 'submitted-snapshots/*');
    quarantineBucket.grantPut(this.applicationsFunction, 'verified/*');
    quarantineBucket.grantRead(this.applicationsFunction, 'quarantine/*');
    quarantineBucket.grantRead(this.applicationsFunction, 'submitted-snapshots/*');
    quarantineBucket.grantRead(this.applicationsFunction, 'verified/*');
    quarantineBucket.grantRead(this.applicationsFunction, 'cv-vault/*');
    quarantineBucket.grantRead(this.applicationsFunction, 'cv-artifacts/vault/*');
    if (props.encryptionKey) {
      props.encryptionKey.grantEncryptDecrypt(this.applicationsFunction);
    }
    if (props.stateMachine) {
      props.stateMachine.grantStartExecution(this.applicationsFunction);
    }
    if (props.cvQueue) {
      props.cvQueue.grantSendMessages(this.applicationsFunction);
    }
    this.applicationsFunction.addToRolePolicy(
      new iam.PolicyStatement({
        sid: 'AllowSesSendEmailApplications',
        actions: ['ses:SendEmail', 'ses:SendRawEmail'],
        resources: [`arn:aws:ses:${this.region}:${this.account}:identity/*`]
      })
    );

    // 4.4 Users & Profiles Lambda Function
    this.usersFunction = new nodejs.NodejsFunction(this, 'UsersFunction', {
      ...commonApiNodeProps,
      functionName: `${config.projectName}-${config.stage}-users`,
      entry: path.join(backendDir, 'functions/api/users/index.ts'),
      timeout: cdk.Duration.seconds(15),
      memorySize: 256,
      environment: {
        ...responseCorsEnvironment,
        STAGE: config.stage,
        PROJECT_NAME: config.projectName,
        TABLE_NAME: mainTable.tableName,
        QUARANTINE_BUCKET: quarantineBucket.bucketName,
        USER_POOL_ID: userPool.userPoolId
      }
    });
    mainTable.grantReadWriteData(this.usersFunction);
    this.usersFunction.addToRolePolicy(new iam.PolicyStatement({
      sid: 'AllowUsersGlobalSignOut',
      actions: ['cognito-idp:AdminUserGlobalSignOut'],
      resources: [userPool.userPoolArn]
    }));
    quarantineBucket.grantReadWrite(this.usersFunction, 'quarantine/vault/*');
    quarantineBucket.grantReadWrite(this.usersFunction, 'cv-vault/*');
    quarantineBucket.grantReadWrite(this.usersFunction, 'cv-artifacts/vault/*');
    if (props.encryptionKey) {
      props.encryptionKey.grantEncryptDecrypt(this.usersFunction);
    }

    // 4.5 AI Review, Rescore & Talent Pool Lambda Function (NodejsFunction with esbuild for Zod)
    this.aiReviewFunction = new nodejs.NodejsFunction(this, 'AiReviewFunction', {
      functionName: `${config.projectName}-${config.stage}-ai-review`,
      runtime: lambda.Runtime.NODEJS_20_X,
      architecture: lambda.Architecture.ARM_64,
      projectRoot: backendDir,
      depsLockFilePath: path.join(backendDir, 'package-lock.json'),
      entry: path.join(backendDir, 'functions/api/ai-review/index.ts'),
      timeout: cdk.Duration.seconds(30),
      memorySize: 512,
      bundling: {
        minify: true,
        sourceMap: false,
        target: 'node20'
      },
      environment: {
        ...responseCorsEnvironment,
        STAGE: config.stage,
        PROJECT_NAME: config.projectName,
        TABLE_NAME: mainTable.tableName,
        STATE_MACHINE_ARN: props.stateMachine?.stateMachineArn || '',
        WS_API_ENDPOINT: props.webSocketCallbackUrl || '',
        BEDROCK_MODEL_ID: process.env.BEDROCK_MODEL_ID || 'us.anthropic.claude-haiku-4-5-20251001-v1:0',
        SES_SENDER_EMAIL: config.notificationSenderEmail || 'tinthanhn81@gmail.com'
      }
    });
    mainTable.grantReadWriteData(this.aiReviewFunction);
    if (props.stateMachine) {
      props.stateMachine.grantStartExecution(this.aiReviewFunction);
    }
    this.aiReviewFunction.addToRolePolicy(
      new iam.PolicyStatement({
        sid: 'AllowSesSendEmailTalentInvite',
        actions: ['ses:SendEmail', 'ses:SendRawEmail'],
        resources: [`arn:aws:ses:${this.region}:${this.account}:identity/*`]
      })
    );
    this.aiReviewFunction.addToRolePolicy(
      new iam.PolicyStatement({
        sid: 'AllowBedrockTalentRediscovery',
        actions: ['bedrock:InvokeModel'],
        resources: [
          `arn:aws:bedrock:${this.region}:${this.account}:inference-profile/us.anthropic.claude-haiku-4-5-20251001-v1:0`,
          'arn:aws:bedrock:*::foundation-model/anthropic.claude-haiku-4-5-20251001-v1:0',
          'arn:aws:bedrock:*::foundation-model/anthropic.claude-3-haiku-20240307-v1:0'
        ]
      })
    );
    this.aiReviewFunction.addToRolePolicy(
      new iam.PolicyStatement({
        sid: 'AllowWebSocketPushFromManualReview',
        actions: ['execute-api:ManageConnections'],
        resources: [props.webSocketManagementApiArn]
      })
    );

    // General CV analysis is queued so Textract and Bedrock work cannot exceed the REST API integration timeout.
    const cvAnalysisQueueEncryptionProps = props.encryptionKey
      ? { encryption: sqs.QueueEncryption.KMS, encryptionMasterKey: props.encryptionKey }
      : { encryption: sqs.QueueEncryption.SQS_MANAGED };
    this.cvAnalysisDlq = new sqs.Queue(this, 'CvAnalysisDlq', {
      queueName: `${config.projectName}-${config.stage}-cv-analysis-dlq`,
      retentionPeriod: cdk.Duration.days(14),
      ...cvAnalysisQueueEncryptionProps
    });
    this.cvAnalysisQueue = new sqs.Queue(this, 'CvAnalysisQueue', {
      queueName: `${config.projectName}-${config.stage}-cv-analysis-queue`,
      visibilityTimeout: cdk.Duration.seconds(1800),
      deadLetterQueue: { queue: this.cvAnalysisDlq, maxReceiveCount: 3 },
      ...cvAnalysisQueueEncryptionProps
    });

    // 4.5b Candidate AI CV Assistant Lambda Function (General Improvement, Job Matching, Job Optimization, Versioning & PDF)
    this.cvAssistantFunction = new nodejs.NodejsFunction(this, 'CvAssistantFunction', {
      functionName: `${config.projectName}-${config.stage}-cv-assistant`,
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      projectRoot: backendDir,
      depsLockFilePath: path.join(backendDir, 'package-lock.json'),
      entry: path.join(backendDir, 'functions/api/cv-assistant/index.ts'),
      timeout: cdk.Duration.seconds(29),
      memorySize: 1024,
      logGroup: new logs.LogGroup(this, 'CvAssistantLogGroup', {
        retention: logs.RetentionDays.TWO_WEEKS,
        removalPolicy: config.removalPolicy
      }),
      bundling: {
        minify: true,
        sourceMap: false,
        target: 'node22'
      },
      environment: {
        ...responseCorsEnvironment,
        STAGE: config.stage,
        PROJECT_NAME: config.projectName,
        TABLE_NAME: mainTable.tableName,
        QUARANTINE_BUCKET: quarantineBucket.bucketName,
        CV_ANALYSIS_QUEUE_URL: this.cvAnalysisQueue.queueUrl,
        WS_API_ENDPOINT: props.webSocketCallbackUrl || '',
        BEDROCK_MODEL_ID: process.env.BEDROCK_MODEL_ID || 'us.anthropic.claude-haiku-4-5-20251001-v1:0'
      }
    });
    mainTable.grantReadWriteData(this.cvAssistantFunction);
    quarantineBucket.grantRead(this.cvAssistantFunction, 'cv-vault/*');
    quarantineBucket.grantPut(this.cvAssistantFunction, 'cv-vault/*');
    quarantineBucket.grantRead(this.cvAssistantFunction, 'quarantine/vault/*');
    quarantineBucket.grantRead(this.cvAssistantFunction, 'cv-artifacts/vault/*');
    quarantineBucket.grantPut(this.cvAssistantFunction, 'cv-artifacts/vault/*');
    if (props.encryptionKey) {
      props.encryptionKey.grantEncryptDecrypt(this.cvAssistantFunction);
    }
    this.cvAssistantFunction.addToRolePolicy(
      new iam.PolicyStatement({
        sid: 'AllowTextractCvAssistant',
        actions: [
          'textract:DetectDocumentText',
          'textract:StartDocumentTextDetection',
          'textract:GetDocumentTextDetection'
        ],
        resources: ['*']
      })
    );
    this.cvAssistantFunction.addToRolePolicy(
      new iam.PolicyStatement({
        sid: 'AllowBedrockCvAssistant',
        actions: ['bedrock:InvokeModel'],
        resources: [
          `arn:aws:bedrock:${this.region}:${this.account}:inference-profile/us.anthropic.claude-haiku-4-5-20251001-v1:0`,
          'arn:aws:bedrock:*::foundation-model/anthropic.claude-haiku-4-5-20251001-v1:0',
          'arn:aws:bedrock:*::foundation-model/anthropic.claude-3-haiku-20240307-v1:0'
        ]
      })
    );
    this.cvAssistantFunction.addToRolePolicy(
      new iam.PolicyStatement({
        sid: 'AllowWebSocketPushCvAssistant',
        actions: ['execute-api:ManageConnections'],
        resources: [props.webSocketManagementApiArn]
      })
    );
    this.cvAnalysisQueue.grantSendMessages(this.cvAssistantFunction);

    this.cvAnalysisWorkerFunction = new nodejs.NodejsFunction(this, 'CvAnalysisWorkerFunction', {
      functionName: `${config.projectName}-${config.stage}-cv-analysis-worker`,
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      projectRoot: backendDir,
      depsLockFilePath: path.join(backendDir, 'package-lock.json'),
      entry: path.join(backendDir, 'functions/api/cv-assistant/index.ts'),
      handler: 'cvAnalysisWorker',
      timeout: cdk.Duration.seconds(300),
      memorySize: 1024,
      logGroup: new logs.LogGroup(this, 'CvAnalysisWorkerLogGroup', {
        retention: logs.RetentionDays.TWO_WEEKS,
        removalPolicy: config.removalPolicy
      }),
      bundling: { minify: true, sourceMap: false, target: 'node22' },
      environment: {
        ...responseCorsEnvironment,
        STAGE: config.stage,
        PROJECT_NAME: config.projectName,
        TABLE_NAME: mainTable.tableName,
        QUARANTINE_BUCKET: quarantineBucket.bucketName,
        WS_API_ENDPOINT: props.webSocketCallbackUrl || '',
        BEDROCK_MODEL_ID: process.env.BEDROCK_MODEL_ID || 'us.anthropic.claude-haiku-4-5-20251001-v1:0'
      }
    });
    mainTable.grantReadWriteData(this.cvAnalysisWorkerFunction);
    quarantineBucket.grantRead(this.cvAnalysisWorkerFunction, 'cv-vault/*');
    quarantineBucket.grantRead(this.cvAnalysisWorkerFunction, 'quarantine/vault/*');
    quarantineBucket.grantRead(this.cvAnalysisWorkerFunction, 'cv-artifacts/vault/*');
    quarantineBucket.grantPut(this.cvAnalysisWorkerFunction, 'cv-artifacts/vault/*');
    if (props.encryptionKey) props.encryptionKey.grantEncryptDecrypt(this.cvAnalysisWorkerFunction);
    this.cvAnalysisWorkerFunction.addToRolePolicy(new iam.PolicyStatement({
      sid: 'AllowTextractCvAnalysisWorker',
      actions: ['textract:DetectDocumentText', 'textract:StartDocumentTextDetection', 'textract:GetDocumentTextDetection'],
      resources: ['*']
    }));
    this.cvAnalysisWorkerFunction.addToRolePolicy(new iam.PolicyStatement({
      sid: 'AllowBedrockCvAnalysisWorker',
      actions: ['bedrock:InvokeModel'],
      resources: [
        `arn:aws:bedrock:${this.region}:${this.account}:inference-profile/us.anthropic.claude-haiku-4-5-20251001-v1:0`,
        'arn:aws:bedrock:*::foundation-model/anthropic.claude-haiku-4-5-20251001-v1:0',
        'arn:aws:bedrock:*::foundation-model/anthropic.claude-3-haiku-20240307-v1:0'
      ]
    }));
    this.cvAnalysisWorkerFunction.addToRolePolicy(new iam.PolicyStatement({
      sid: 'AllowWebSocketPushCvAnalysisWorker',
      actions: ['execute-api:ManageConnections'],
      resources: [props.webSocketManagementApiArn]
    }));
    this.cvAnalysisWorkerFunction.addEventSource(new SqsEventSource(this.cvAnalysisQueue, {
      batchSize: 1,
      maxConcurrency: 5,
      reportBatchItemFailures: true
    }));

    // 4.6 DSR Anonymization Worker Lambda (Strict Least Privilege: S3 Delete + Cognito Disable)
    this.dsrAnonymizeFunction = new nodejs.NodejsFunction(this, 'DsrAnonymizeFunction', {
      functionName: `${config.projectName}-${config.stage}-dsr-anonymize`,
      runtime: lambda.Runtime.NODEJS_20_X,
      architecture: lambda.Architecture.ARM_64,
      projectRoot: backendDir,
      depsLockFilePath: path.join(backendDir, 'package-lock.json'),
      entry: path.join(backendDir, 'functions/pipeline/dsr-anonymize/index.ts'),
      timeout: cdk.Duration.seconds(60),
      memorySize: 512,
      bundling: { minify: true, sourceMap: false, target: 'node20' },
      environment: {
        ...responseCorsEnvironment,
        STAGE: config.stage,
        PROJECT_NAME: config.projectName,
        TABLE_NAME: mainTable.tableName,
        QUARANTINE_BUCKET: quarantineBucket.bucketName,
        USER_POOL_ID: userPool.userPoolId
      }
    });
    mainTable.grantReadWriteData(this.dsrAnonymizeFunction);
    quarantineBucket.grantDelete(this.dsrAnonymizeFunction, 'quarantine/*');
    quarantineBucket.grantDelete(this.dsrAnonymizeFunction, 'verified/*');
    quarantineBucket.grantDelete(this.dsrAnonymizeFunction, 'submitted-snapshots/*');
    quarantineBucket.grantDelete(this.dsrAnonymizeFunction, 'cv-vault/*');
    quarantineBucket.grantDelete(this.dsrAnonymizeFunction, 'cv-artifacts/vault/*');
    this.dsrAnonymizeFunction.addToRolePolicy(
      new iam.PolicyStatement({
        sid: 'AllowDsrDeleteObjectVersions',
        actions: ['s3:DeleteObjectVersion', 's3:ListBucketVersions'],
        resources: [
          quarantineBucket.bucketArn,
          quarantineBucket.arnForObjects('quarantine/*'),
          quarantineBucket.arnForObjects('verified/*'),
          quarantineBucket.arnForObjects('submitted-snapshots/*'),
          quarantineBucket.arnForObjects('cv-vault/*'),
          quarantineBucket.arnForObjects('cv-artifacts/vault/*')
        ]
      })
    );
    if (props.encryptionKey) {
      props.encryptionKey.grantEncryptDecrypt(this.dsrAnonymizeFunction);
    }
    this.dsrAnonymizeFunction.addToRolePolicy(
      new iam.PolicyStatement({
        sid: 'AllowCognitoDisableForDsr',
        actions: ['cognito-idp:AdminDisableUser', 'cognito-idp:AdminUserGlobalSignOut', 'cognito-idp:ListUsers'],
        resources: [userPool.userPoolArn]
      })
    );

    // 4.7 Privacy & Granular Consent Lambda
    this.privacyFunction = new nodejs.NodejsFunction(this, 'PrivacyFunction', {
      functionName: `${config.projectName}-${config.stage}-privacy`,
      runtime: lambda.Runtime.NODEJS_20_X,
      architecture: lambda.Architecture.ARM_64,
      projectRoot: backendDir,
      depsLockFilePath: path.join(backendDir, 'package-lock.json'),
      entry: path.join(backendDir, 'functions/api/privacy/index.ts'),
      timeout: cdk.Duration.seconds(15),
      memorySize: 256,
      bundling: { minify: true, sourceMap: false, target: 'node20' },
      environment: {
        ...responseCorsEnvironment,
        STAGE: config.stage,
        PROJECT_NAME: config.projectName,
        TABLE_NAME: mainTable.tableName
      }
    });
    mainTable.grantReadWriteData(this.privacyFunction);

    // Centralized notification queue is defined before Admin handlers so queue metadata can be injected safely.
    const queueKmsProps = props.encryptionKey
      ? { encryption: sqs.QueueEncryption.KMS, encryptionMasterKey: props.encryptionKey }
      : {};
    this.notificationDlq = new sqs.Queue(this, 'NotificationDlq', {
      queueName: `${config.projectName}-${config.stage}-notification-dlq`,
      retentionPeriod: cdk.Duration.days(14),
      ...queueKmsProps
    });
    this.notificationQueue = new sqs.Queue(this, 'NotificationQueue', {
      queueName: `${config.projectName}-${config.stage}-notification-queue`,
      visibilityTimeout: cdk.Duration.seconds(180),
      deadLetterQueue: { queue: this.notificationDlq, maxReceiveCount: 3 },
      ...queueKmsProps
    });
    if (props.encryptionKey) {
      props.encryptionKey.grantEncryptDecrypt(this.jobsFunction);
      props.encryptionKey.grantEncryptDecrypt(this.companiesFunction);
      props.encryptionKey.grantEncryptDecrypt(this.aiReviewFunction);
      props.encryptionKey.grantEncryptDecrypt(this.privacyFunction);
    }

    // 4.8 Admin Portal Lambda (Moderation, DLQ Redrive, DSR Approval, Overview)
    this.adminFunction = new nodejs.NodejsFunction(this, 'AdminFunction', {
      functionName: `${config.projectName}-${config.stage}-admin`,
      runtime: lambda.Runtime.NODEJS_20_X,
      architecture: lambda.Architecture.ARM_64,
      projectRoot: backendDir,
      depsLockFilePath: path.join(backendDir, 'package-lock.json'),
      entry: path.join(backendDir, 'functions/api/admin/index.ts'),
      timeout: cdk.Duration.seconds(30),
      memorySize: 512,
      bundling: { minify: true, sourceMap: false, target: 'node20' },
      environment: {
        ...responseCorsEnvironment,
        STAGE: config.stage,
        PROJECT_NAME: config.projectName,
        TABLE_NAME: mainTable.tableName,
        CV_QUEUE_URL: props.cvQueue?.queueUrl || '',
        CV_QUEUE_ARN: props.cvQueue?.queueArn || '',
        CV_DLQ_URL: props.cvDlq?.queueUrl || '',
        CV_DLQ_ARN: props.cvDlq?.queueArn || '',
        NOTIFICATION_QUEUE_URL: this.notificationQueue.queueUrl,
        NOTIFICATION_QUEUE_ARN: this.notificationQueue.queueArn,
        NOTIFICATION_DLQ_URL: this.notificationDlq.queueUrl,
        NOTIFICATION_DLQ_ARN: this.notificationDlq.queueArn,
        NOTIFICATION_QUEUE_NAME: this.notificationQueue.queueName,
        NOTIFICATION_DLQ_NAME: this.notificationDlq.queueName,
        STATE_MACHINE_ARN: props.stateMachine?.stateMachineArn || '',
        DSR_ANONYMIZE_FUNCTION_NAME: this.dsrAnonymizeFunction.functionName
      }
    });
    mainTable.grantReadWriteData(this.adminFunction);
    this.dsrAnonymizeFunction.grantInvoke(this.adminFunction);
    if (props.cvDlq && props.cvQueue) {
      props.cvDlq.grantConsumeMessages(this.adminFunction);
      props.cvQueue.grantSendMessages(this.adminFunction);
      this.adminFunction.addToRolePolicy(new iam.PolicyStatement({
        sid: 'AllowAdminSqsDlqRedrive',
        actions: ['sqs:GetQueueAttributes', 'sqs:StartMessageMoveTask', 'sqs:PurgeQueue'],
        resources: [props.cvDlq.queueArn, props.cvQueue.queueArn]
      }));
    }
    this.notificationDlq.grantConsumeMessages(this.adminFunction);
    this.notificationQueue.grantSendMessages(this.adminFunction);
    this.adminFunction.addToRolePolicy(new iam.PolicyStatement({
      sid: 'AllowAdminNotificationDlqRedrive',
      actions: ['sqs:GetQueueAttributes', 'sqs:StartMessageMoveTask', 'sqs:PurgeQueue'],
      resources: [this.notificationDlq.queueArn, this.notificationQueue.queueArn]
    }));
    if (props.encryptionKey) {
      props.encryptionKey.grantEncryptDecrypt(this.adminFunction);
    }
    if (props.stateMachine) {
      this.adminFunction.addToRolePolicy(
        new iam.PolicyStatement({
          sid: 'AllowAdminListSfnExecutions',
          actions: ['states:ListExecutions'],
          resources: [props.stateMachine.stateMachineArn]
        })
      );
    }
    this.adminFunction.addToRolePolicy(
      new iam.PolicyStatement({
        sid: 'AllowAdminDescribeCloudWatchAlarms',
        actions: ['cloudwatch:DescribeAlarms'],
        resources: [`arn:aws:cloudwatch:${this.region}:${this.account}:alarm:${config.projectName}-${config.stage}-*`]
      })
    );

    this.accountsFunction = new nodejs.NodejsFunction(this, 'AccountsRbacFunction', {
      functionName: `${config.projectName}-${config.stage}-accounts-rbac`,
      runtime: lambda.Runtime.NODEJS_20_X,
      architecture: lambda.Architecture.ARM_64,
      projectRoot: backendDir,
      depsLockFilePath: path.join(backendDir, 'package-lock.json'),
      entry: path.join(backendDir, 'functions/api/accounts/index.ts'),
      timeout: cdk.Duration.seconds(20),
      memorySize: 512,
      bundling: { minify: true, sourceMap: false, target: 'node20' },
      environment: {
        ...responseCorsEnvironment,
        STAGE: config.stage,
        PROJECT_NAME: config.projectName,
        TABLE_NAME: mainTable.tableName,
        USER_POOL_ID: userPool.userPoolId
      }
    });
    mainTable.grantReadWriteData(this.accountsFunction);
    if (props.encryptionKey) props.encryptionKey.grantEncryptDecrypt(this.accountsFunction);
    this.accountsFunction.addToRolePolicy(new iam.PolicyStatement({
      sid: 'AllowAccountAndRoleCognitoOperations',
      actions: [
        'cognito-idp:AdminCreateUser', 'cognito-idp:AdminAddUserToGroup', 'cognito-idp:AdminDisableUser',
        'cognito-idp:AdminEnableUser', 'cognito-idp:AdminListGroupsForUser', 'cognito-idp:AdminRemoveUserFromGroup',
        'cognito-idp:AdminResetUserPassword', 'cognito-idp:AdminUserGlobalSignOut'
      ],
      resources: [userPool.userPoolArn]
    }));

    const monitoredLambdaNames = [
      this.healthFunction, this.jobsFunction, this.companiesFunction, this.applicationsFunction, this.usersFunction,
      this.aiReviewFunction, this.cvAssistantFunction, this.cvAnalysisWorkerFunction, this.privacyFunction, this.dsrAnonymizeFunction, this.adminFunction,
      this.accountsFunction,
      ...(props.monitoredPipelineFunctions || [])
    ].map((fn) => fn.functionName).join(',');
    this.monitoringFunction = new nodejs.NodejsFunction(this, 'MonitoringFunction', {
      functionName: `${config.projectName}-${config.stage}-monitoring`,
      runtime: lambda.Runtime.NODEJS_20_X,
      architecture: lambda.Architecture.ARM_64,
      projectRoot: backendDir,
      depsLockFilePath: path.join(backendDir, 'package-lock.json'),
      entry: path.join(backendDir, 'functions/api/monitoring/index.ts'),
      timeout: cdk.Duration.seconds(25),
      memorySize: 512,
      bundling: { minify: true, sourceMap: false, target: 'node20' },
      environment: {
        ...responseCorsEnvironment,
        STAGE: config.stage,
        PROJECT_NAME: config.projectName,
        TABLE_NAME: mainTable.tableName,
        REST_API_NAME: this.restApi.restApiName,
        CV_QUEUE_NAME: props.cvQueue?.queueName || '',
        CV_DLQ_NAME: props.cvDlq?.queueName || '',
        CV_DLQ_ARN: props.cvDlq?.queueArn || '',
        NOTIFICATION_QUEUE_NAME: this.notificationQueue.queueName,
        NOTIFICATION_DLQ_NAME: this.notificationDlq.queueName,
        NOTIFICATION_DLQ_ARN: this.notificationDlq.queueArn,
        STATE_MACHINE_ARN: props.stateMachine?.stateMachineArn || '',
        AWS_ACCOUNT_ID: this.account,
        MONITORED_LAMBDA_NAMES: monitoredLambdaNames
      }
    });
    mainTable.grantReadWriteData(this.monitoringFunction);
    if (props.encryptionKey) props.encryptionKey.grantEncryptDecrypt(this.monitoringFunction);
    const stateMachineArn = props.stateMachine?.stateMachineArn;
    this.monitoringFunction.addToRolePolicy(new iam.PolicyStatement({
      sid: 'AllowMonitoringCloudWatchRead',
      actions: ['cloudwatch:GetMetricData', 'cloudwatch:DescribeAlarms', 'cloudwatch:DescribeAlarmHistory'],
      resources: ['*']
    }));
    if (stateMachineArn) this.monitoringFunction.addToRolePolicy(new iam.PolicyStatement({
      sid: 'AllowMonitoringStateMachineRead',
      actions: ['states:ListExecutions', 'states:DescribeExecution', 'states:GetExecutionHistory'],
      resources: [stateMachineArn, `${stateMachineArn}:execution:*`]
    }));
    this.monitoringFunction.addToRolePolicy(new iam.PolicyStatement({
      sid: 'AllowMonitoringQueueMoveTaskRead',
      actions: ['sqs:ListMessageMoveTasks'],
      resources: [this.notificationDlq.queueArn, ...(props.cvDlq ? [props.cvDlq.queueArn] : [])]
    }));
    this.monitoringFunction.addToRolePolicy(new iam.PolicyStatement({
      sid: 'AllowMonitoringCloudTrailAndFinopsRead',
      actions: ['cloudtrail:LookupEvents', 'ce:GetCostAndUsage', 'ce:GetCostForecast', 'ce:GetAnomalies', 'budgets:ViewBudget'],
      resources: ['*']
    }));

    const cognitoAuthMethodOptions: apigateway.MethodOptions = {
      authorizer: this.authorizer,
      authorizationType: apigateway.AuthorizationType.COGNITO
    };

    // 4.4 Jobs Resources & Endpoints
    const jobsResource = v1Resource.addResource('jobs');
    // GET /api/v1/jobs (Public: search, filter, paginate)
    jobsResource.addMethod('GET', new apigateway.LambdaIntegration(this.jobsFunction));
    // POST /api/v1/jobs (Recruiter: create new JD with Rubric)
    jobsResource.addMethod('POST', new apigateway.LambdaIntegration(this.jobsFunction), cognitoAuthMethodOptions);

    // GET /api/v1/jobs/my (Recruiter: list strictly own jobs)
    const jobsMyResource = jobsResource.addResource('my');
    jobsMyResource.addMethod('GET', new apigateway.LambdaIntegration(this.jobsFunction), cognitoAuthMethodOptions);

    const jobIdResource = jobsResource.addResource('{id}');
    // GET /api/v1/jobs/{id} (Public: job detail)
    jobIdResource.addMethod('GET', new apigateway.LambdaIntegration(this.jobsFunction));
    // PUT /api/v1/jobs/{id} (Recruiter: update JD)
    jobIdResource.addMethod('PUT', new apigateway.LambdaIntegration(this.jobsFunction), cognitoAuthMethodOptions);
    // DELETE /api/v1/jobs/{id} (Recruiter: delete own JD)
    jobIdResource.addMethod('DELETE', new apigateway.LambdaIntegration(this.jobsFunction), cognitoAuthMethodOptions);

    // PATCH /api/v1/jobs/{id}/status (Recruiter: toggle OPEN/CLOSED)
    const jobStatusResource = jobIdResource.addResource('status');
    jobStatusResource.addMethod('PATCH', new apigateway.LambdaIntegration(this.jobsFunction), cognitoAuthMethodOptions);

    // GET /api/v1/jobs/{id}/applications (Recruiter: view job applicants)
    const jobApplicationsResource = jobIdResource.addResource('applications');
    jobApplicationsResource.addMethod('GET', new apigateway.LambdaIntegration(this.applicationsFunction), cognitoAuthMethodOptions);

    // GET /api/v1/jobs/{id}/skill-gap-analytics & GET /api/v1/jobs/{id}/talent-rediscovery
    const skillGapResource = jobIdResource.addResource('skill-gap-analytics');
    skillGapResource.addMethod('GET', new apigateway.LambdaIntegration(this.aiReviewFunction), cognitoAuthMethodOptions);

    const rediscoveryResource = jobIdResource.addResource('talent-rediscovery');
    rediscoveryResource.addMethod('GET', new apigateway.LambdaIntegration(this.aiReviewFunction), cognitoAuthMethodOptions);

    // Candidate AI CV Matching & Optimization on /api/v1/jobs/{id}/...
    const jobCvMatchResource = jobIdResource.addResource('cv-match');
    jobCvMatchResource.addMethod('ANY', new apigateway.LambdaIntegration(this.cvAssistantFunction), cognitoAuthMethodOptions);

    const jobCvOptimizeResource = jobIdResource.addResource('cv-optimize');
    jobCvOptimizeResource.addMethod('ANY', new apigateway.LambdaIntegration(this.cvAssistantFunction), cognitoAuthMethodOptions);

    // 4.5 Companies Resources & Endpoints
    const companiesResource = v1Resource.addResource('companies');
    // POST /api/v1/companies (Recruiter/Admin: create company profile)
    companiesResource.addMethod('POST', new apigateway.LambdaIntegration(this.companiesFunction), cognitoAuthMethodOptions);

    // GET /api/v1/companies/my (Recruiter: get own company)
    const companyMyResource = companiesResource.addResource('my');
    companyMyResource.addMethod('GET', new apigateway.LambdaIntegration(this.companiesFunction), cognitoAuthMethodOptions);

    const companyIdResource = companiesResource.addResource('{id}');
    // GET /api/v1/companies/{id} (Public: company profile)
    companyIdResource.addMethod('GET', new apigateway.LambdaIntegration(this.companiesFunction));
    companyIdResource.addMethod('PUT', new apigateway.LambdaIntegration(this.companiesFunction), cognitoAuthMethodOptions);

    const companyInvitationsResource = companyIdResource.addResource('invitations');
    companyInvitationsResource.addMethod('GET', new apigateway.LambdaIntegration(this.companiesFunction), cognitoAuthMethodOptions);
    companyInvitationsResource.addMethod('POST', new apigateway.LambdaIntegration(this.companiesFunction), cognitoAuthMethodOptions);

    // GET /api/v1/companies/{id}/jobs (Public/Recruiter: list company jobs)
    const companyJobsResource = companyIdResource.addResource('jobs');
    companyJobsResource.addMethod('GET', new apigateway.LambdaIntegration(this.jobsFunction));

    // GET /api/v1/companies/{id}/members (Recruiter: list HR team members)
    const companyMembersResource = companyIdResource.addResource('members');
    companyMembersResource.addMethod('GET', new apigateway.LambdaIntegration(this.companiesFunction), cognitoAuthMethodOptions);
    const companyMembersProxyResource = companyMembersResource.addResource('{proxy+}');
    companyMembersProxyResource.addMethod('PATCH', new apigateway.LambdaIntegration(this.companiesFunction), cognitoAuthMethodOptions);
    companyMembersProxyResource.addMethod('DELETE', new apigateway.LambdaIntegration(this.companiesFunction), cognitoAuthMethodOptions);

    const companyInvitationsRootResource = companiesResource.addResource('invitations');
    const companyInvitationAcceptResource = companyInvitationsRootResource.addResource('{proxy+}');
    companyInvitationAcceptResource.addMethod('POST', new apigateway.LambdaIntegration(this.companiesFunction), cognitoAuthMethodOptions);

    // 4.6 Applications Resources & Endpoints
    const applicationsResource = v1Resource.addResource('applications');
    // POST /api/v1/applications (Candidate: submit application with TransactWriteItems)
    applicationsResource.addMethod('POST', new apigateway.LambdaIntegration(this.applicationsFunction), cognitoAuthMethodOptions);

    // POST /api/v1/applications/upload-url (Candidate: step 2 presigned URL PUT S3)
    const uploadUrlResource = applicationsResource.addResource('upload-url');
    uploadUrlResource.addMethod('POST', new apigateway.LambdaIntegration(this.applicationsFunction), cognitoAuthMethodOptions);

    // GET /api/v1/applications/my (Candidate: view application history)
    const myApplicationsResource = applicationsResource.addResource('my');
    myApplicationsResource.addMethod('GET', new apigateway.LambdaIntegration(this.applicationsFunction), cognitoAuthMethodOptions);

    // POST /api/v1/applications/{id}/withdraw (Candidate: withdraw application)
    const appIdResource = applicationsResource.addResource('{id}');
    const withdrawResource = appIdResource.addResource('withdraw');
    withdrawResource.addMethod('POST', new apigateway.LambdaIntegration(this.applicationsFunction), cognitoAuthMethodOptions);

    // PATCH /api/v1/applications/{id}/status (Recruiter/Admin/Candidate: update application status in DynamoDB)
    const appStatusResource = appIdResource.addResource('status');
    appStatusResource.addMethod('PATCH', new apigateway.LambdaIntegration(this.applicationsFunction), cognitoAuthMethodOptions);

    // POST /api/v1/applications/{id}/cv-access-url & GET .../cv-url (Recruiter: presigned GET URL + audit log AP29)
    const cvAccessUrlResource = appIdResource.addResource('cv-access-url');
    cvAccessUrlResource.addMethod('POST', new apigateway.LambdaIntegration(this.applicationsFunction), cognitoAuthMethodOptions);

    const cvUrlResource = appIdResource.addResource('cv-url');
    cvUrlResource.addMethod('GET', new apigateway.LambdaIntegration(this.applicationsFunction), cognitoAuthMethodOptions);

    // Phase 3 AI Review & Rescore routes on /api/v1/applications/{id}/...
    const aiReportResource = appIdResource.addResource('ai-report');
    aiReportResource.addMethod('GET', new apigateway.LambdaIntegration(this.aiReviewFunction), cognitoAuthMethodOptions);

    const reviewsResource = appIdResource.addResource('reviews');
    reviewsResource.addMethod('GET', new apigateway.LambdaIntegration(this.aiReviewFunction), cognitoAuthMethodOptions);
    reviewsResource.addMethod('POST', new apigateway.LambdaIntegration(this.aiReviewFunction), cognitoAuthMethodOptions);

    const rescoreResource = appIdResource.addResource('rescore');
    rescoreResource.addMethod('POST', new apigateway.LambdaIntegration(this.aiReviewFunction), cognitoAuthMethodOptions);

    // Talent Pool routes: GET/POST /api/v1/talent-pool, DELETE /api/v1/talent-pool/{candidateId}
    const talentPoolResource = v1Resource.addResource('talent-pool');
    talentPoolResource.addMethod('GET', new apigateway.LambdaIntegration(this.aiReviewFunction), cognitoAuthMethodOptions);
    talentPoolResource.addMethod('POST', new apigateway.LambdaIntegration(this.aiReviewFunction), cognitoAuthMethodOptions);

    const talentPoolCandidateResource = talentPoolResource.addResource('{candidateId}');
    talentPoolCandidateResource.addMethod('DELETE', new apigateway.LambdaIntegration(this.aiReviewFunction), cognitoAuthMethodOptions);

    const talentPoolInviteResource = talentPoolCandidateResource.addResource('invite');
    talentPoolInviteResource.addMethod('POST', new apigateway.LambdaIntegration(this.aiReviewFunction), cognitoAuthMethodOptions);

    // 4.7 Users & Profiles Resources & Endpoints
    const usersResource = v1Resource.addResource('users');
    const usersMeResource = usersResource.addResource('me');
    // GET /api/v1/users/me & PUT /api/v1/users/me
    usersMeResource.addMethod('GET', new apigateway.LambdaIntegration(this.usersFunction), cognitoAuthMethodOptions);
    usersMeResource.addMethod('PUT', new apigateway.LambdaIntegration(this.usersFunction), cognitoAuthMethodOptions);
    const usersMePermissionsResource = usersMeResource.addResource('permissions');
    usersMePermissionsResource.addMethod('GET', new apigateway.LambdaIntegration(this.usersFunction), cognitoAuthMethodOptions);
    const usersMeLogoutAllResource = usersMeResource.addResource('logout-all');
    usersMeLogoutAllResource.addMethod('POST', new apigateway.LambdaIntegration(this.usersFunction), cognitoAuthMethodOptions);

    // Candidate CV Vault: /api/v1/users/me/cvs
    const usersMeCvsResource = usersMeResource.addResource('cvs');
    usersMeCvsResource.addMethod('GET', new apigateway.LambdaIntegration(this.usersFunction), cognitoAuthMethodOptions);
    usersMeCvsResource.addMethod('POST', new apigateway.LambdaIntegration(this.usersFunction), cognitoAuthMethodOptions);

    const usersMeCvsUploadUrlResource = usersMeCvsResource.addResource('upload-url');
    usersMeCvsUploadUrlResource.addMethod('POST', new apigateway.LambdaIntegration(this.usersFunction), cognitoAuthMethodOptions);

    const usersMeCvIdResource = usersMeCvsResource.addResource('{cvId}');
    usersMeCvIdResource.addMethod('DELETE', new apigateway.LambdaIntegration(this.usersFunction), cognitoAuthMethodOptions);

    const usersMeCvDefaultResource = usersMeCvIdResource.addResource('default');
    usersMeCvDefaultResource.addMethod('PATCH', new apigateway.LambdaIntegration(this.usersFunction), cognitoAuthMethodOptions);

    // Candidate AI CV Assistant & Versioning: /api/v1/cvs/{proxy+}
    // Consolidated via greedy proxy to stay well below CloudFormation's 500-resource stack limit;
    // defaultCorsPreflightOptions still attaches OPTIONS CORS headers automatically.
    const cvsResource = v1Resource.addResource('cvs');
    const cvsProxyResource = cvsResource.addResource('{proxy+}');
    cvsProxyResource.addMethod('ANY', new apigateway.LambdaIntegration(this.cvAssistantFunction), cognitoAuthMethodOptions);

    // Candidate Profile alias: /api/v1/candidate/profile
    const candidateResource = v1Resource.addResource('candidate');
    const candidateProfileResource = candidateResource.addResource('profile');
    candidateProfileResource.addMethod('GET', new apigateway.LambdaIntegration(this.usersFunction), cognitoAuthMethodOptions);
    candidateProfileResource.addMethod('PUT', new apigateway.LambdaIntegration(this.usersFunction), cognitoAuthMethodOptions);

    // 4.8 Privacy & DSR Routes: /api/v1/privacy/*
    const privacyResource = v1Resource.addResource('privacy');
    const privacyConsentsResource = privacyResource.addResource('consents');
    privacyConsentsResource.addMethod('GET', new apigateway.LambdaIntegration(this.privacyFunction), cognitoAuthMethodOptions);

    const privacyConsentResource = privacyResource.addResource('consent');
    privacyConsentResource.addMethod('POST', new apigateway.LambdaIntegration(this.privacyFunction), cognitoAuthMethodOptions);

    const privacyExportResource = privacyResource.addResource('export-data');
    privacyExportResource.addMethod('GET', new apigateway.LambdaIntegration(this.privacyFunction), cognitoAuthMethodOptions);

    const privacyDeleteResource = privacyResource.addResource('delete-account');
    privacyDeleteResource.addMethod('POST', new apigateway.LambdaIntegration(this.privacyFunction), cognitoAuthMethodOptions);

    // 4.9 Admin Portal Routes: /api/v1/admin/*
    const adminResource = v1Resource.addResource('admin');
    // One authenticated greedy route keeps RBAC/account endpoints within CloudFormation's resource cap.
    // The Lambda dispatches by the full request path and method; explicit admin endpoints below take precedence.
    const adminProxyResource = adminResource.addResource('{proxy+}');
    adminProxyResource.addMethod('ANY', new apigateway.LambdaIntegration(this.accountsFunction), cognitoAuthMethodOptions);
    const adminMonitoringProxy = adminResource.addResource('monitoring').addResource('{proxy+}');
    adminMonitoringProxy.addMethod('ANY', new apigateway.LambdaIntegration(this.monitoringFunction), cognitoAuthMethodOptions);

    const adminOverviewResource = adminResource.addResource('overview');
    adminOverviewResource.addMethod('GET', new apigateway.LambdaIntegration(this.adminFunction), cognitoAuthMethodOptions);

    const adminModerationResource = adminResource.addResource('moderation');
    const adminModJobsResource = adminModerationResource.addResource('jobs');
    adminModJobsResource.addMethod('GET', new apigateway.LambdaIntegration(this.adminFunction), cognitoAuthMethodOptions);
    const adminModJobIdResource = adminModJobsResource.addResource('{id}');
    adminModJobIdResource.addMethod('PATCH', new apigateway.LambdaIntegration(this.adminFunction), cognitoAuthMethodOptions);

    const adminDlqResource = adminResource.addResource('dlq');
    const adminDlqMessagesResource = adminDlqResource.addResource('messages');
    adminDlqMessagesResource.addMethod('GET', new apigateway.LambdaIntegration(this.adminFunction), cognitoAuthMethodOptions);
    adminDlqMessagesResource.addMethod('DELETE', new apigateway.LambdaIntegration(this.adminFunction), cognitoAuthMethodOptions);
    const adminDlqRedriveResource = adminDlqResource.addResource('redrive');
    adminDlqRedriveResource.addMethod('POST', new apigateway.LambdaIntegration(this.adminFunction), cognitoAuthMethodOptions);

    const adminDsrResource = adminResource.addResource('dsr-requests');
    adminDsrResource.addMethod('GET', new apigateway.LambdaIntegration(this.adminFunction), cognitoAuthMethodOptions);
    const adminDsrIdResource = adminDsrResource.addResource('{id}');
    const adminDsrApproveResource = adminDsrIdResource.addResource('approve');
    adminDsrApproveResource.addMethod('POST', new apigateway.LambdaIntegration(this.adminFunction), cognitoAuthMethodOptions);
    const adminDsrRejectResource = adminDsrIdResource.addResource('reject');
    adminDsrRejectResource.addMethod('POST', new apigateway.LambdaIntegration(this.adminFunction), cognitoAuthMethodOptions);

    // 4.9b Admin System Configuration & CMS Routes: /api/v1/admin/system/*
    const adminSystemResource = adminResource.addResource('system');
    const adminSiteConfigResource = adminSystemResource.addResource('site-config');
    adminSiteConfigResource.addMethod('GET', new apigateway.LambdaIntegration(this.adminFunction), cognitoAuthMethodOptions);
    adminSiteConfigResource.addMethod('PUT', new apigateway.LambdaIntegration(this.adminFunction), cognitoAuthMethodOptions);

    const adminCmsResource = adminSystemResource.addResource('cms');
    const adminCmsContactResource = adminCmsResource.addResource('contact');
    adminCmsContactResource.addMethod('GET', new apigateway.LambdaIntegration(this.adminFunction), cognitoAuthMethodOptions);
    adminCmsContactResource.addMethod('PUT', new apigateway.LambdaIntegration(this.adminFunction), cognitoAuthMethodOptions);

    const adminCmsArticlesResource = adminCmsResource.addResource('articles');
    adminCmsArticlesResource.addMethod('GET', new apigateway.LambdaIntegration(this.adminFunction), cognitoAuthMethodOptions);
    adminCmsArticlesResource.addMethod('POST', new apigateway.LambdaIntegration(this.adminFunction), cognitoAuthMethodOptions);

    const adminCmsArticleIdResource = adminCmsArticlesResource.addResource('{id}');
    adminCmsArticleIdResource.addMethod('PUT', new apigateway.LambdaIntegration(this.adminFunction), cognitoAuthMethodOptions);
    adminCmsArticleIdResource.addMethod('DELETE', new apigateway.LambdaIntegration(this.adminFunction), cognitoAuthMethodOptions);

    // 4.10 Public Site Config & CMS Routes (No Auth): /api/v1/public/*
    const publicResource = v1Resource.addResource('public');
    const publicSiteConfigResource = publicResource.addResource('site-config');
    publicSiteConfigResource.addMethod('GET', new apigateway.LambdaIntegration(this.adminFunction));

    const publicCmsResource = publicResource.addResource('cms');
    const publicCmsContactResource = publicCmsResource.addResource('contact');
    publicCmsContactResource.addMethod('GET', new apigateway.LambdaIntegration(this.adminFunction));

    const publicCmsArticlesResource = publicCmsResource.addResource('articles');
    publicCmsArticlesResource.addMethod('GET', new apigateway.LambdaIntegration(this.adminFunction));

    const publicCmsArticleIdResource = publicCmsArticlesResource.addResource('{id}');
    publicCmsArticleIdResource.addMethod('GET', new apigateway.LambdaIntegration(this.adminFunction));

    const publicCmsArticleViewResource = publicCmsArticleIdResource.addResource('view');
    publicCmsArticleViewResource.addMethod('POST', new apigateway.LambdaIntegration(this.adminFunction));

    // 4.11 Centralized Notification Queue, Dispatcher Worker & REST API
    const notificationQueue = this.notificationQueue;
    const notificationDlq = this.notificationDlq;
    const notificationDispatcherFn = new nodejs.NodejsFunction(this, 'NotificationDispatcherFunction', {
      functionName: `${config.projectName}-${config.stage}-notification-dispatcher`,
      runtime: lambda.Runtime.NODEJS_20_X,
      architecture: lambda.Architecture.ARM_64,
      projectRoot: backendDir,
      depsLockFilePath: path.join(backendDir, 'package-lock.json'),
      entry: path.join(backendDir, 'functions/worker/notification-dispatcher/index.ts'),
      timeout: cdk.Duration.seconds(30),
      memorySize: 512,
      environment: {
        TABLE_NAME: mainTable.tableName,
        STAGE: config.stage,
        SES_SENDER_EMAIL: config.notificationSenderEmail || 'tinthanhn81@gmail.com',
        WS_API_ENDPOINT: props.webSocketCallbackUrl || ''
      },
      bundling: {
        minify: true,
        sourceMap: false,
        target: 'node20',
        externalModules: ['@aws-sdk/*']
      }
    });
    mainTable.grantReadWriteData(notificationDispatcherFn);
    if (props.encryptionKey) {
      props.encryptionKey.grantEncryptDecrypt(notificationDispatcherFn);
    }
    notificationDispatcherFn.addToRolePolicy(
      new iam.PolicyStatement({
        sid: 'AllowNotificationDispatcherSes',
        actions: ['ses:SendEmail', 'ses:SendRawEmail'],
        resources: [`arn:aws:ses:${this.region}:${this.account}:identity/*`]
      })
    );
    notificationDispatcherFn.addToRolePolicy(
      new iam.PolicyStatement({
        sid: 'AllowNotificationDispatcherWs',
        actions: ['execute-api:ManageConnections'],
        resources: [props.webSocketManagementApiArn]
      })
    );
    notificationDispatcherFn.addEventSource(
      new SqsEventSource(notificationQueue, {
        batchSize: 10,
        reportBatchItemFailures: true,
        maxConcurrency: 5
      })
    );

    const notificationsApiFn = new nodejs.NodejsFunction(this, 'NotificationsFunction', {
      functionName: `${config.projectName}-${config.stage}-notifications-api`,
      runtime: lambda.Runtime.NODEJS_20_X,
      architecture: lambda.Architecture.ARM_64,
      projectRoot: backendDir,
      depsLockFilePath: path.join(backendDir, 'package-lock.json'),
      entry: path.join(backendDir, 'functions/api/notifications/index.ts'),
      timeout: cdk.Duration.seconds(15),
      memorySize: 256,
      environment: {
        ...responseCorsEnvironment,
        TABLE_NAME: mainTable.tableName,
        STAGE: config.stage
      },
      bundling: {
        minify: true,
        sourceMap: false,
        target: 'node20',
        externalModules: ['@aws-sdk/*']
      }
    });
    mainTable.grantReadWriteData(notificationsApiFn);

    const notificationsResource = v1Resource.addResource('notifications');
    notificationsResource.addMethod('GET', new apigateway.LambdaIntegration(notificationsApiFn), cognitoAuthMethodOptions);

    const notificationsReadAllResource = notificationsResource.addResource('read-all');
    notificationsReadAllResource.addMethod('PATCH', new apigateway.LambdaIntegration(notificationsApiFn), cognitoAuthMethodOptions);

    const notificationsPrefsResource = notificationsResource.addResource('preferences');
    notificationsPrefsResource.addMethod('GET', new apigateway.LambdaIntegration(notificationsApiFn), cognitoAuthMethodOptions);
    notificationsPrefsResource.addMethod('PUT', new apigateway.LambdaIntegration(notificationsApiFn), cognitoAuthMethodOptions);

    const notificationIdResource = notificationsResource.addResource('{id}');
    notificationIdResource.addMethod('GET', new apigateway.LambdaIntegration(notificationsApiFn), cognitoAuthMethodOptions);

    const notificationReadResource = notificationIdResource.addResource('read');
    notificationReadResource.addMethod('PATCH', new apigateway.LambdaIntegration(notificationsApiFn), cognitoAuthMethodOptions);

    // Grant SQS SendMessage & inject NOTIFICATION_QUEUE_URL into producer Lambdas
    const producerFns = [
      this.jobsFunction,
      this.companiesFunction,
      this.applicationsFunction,
      this.aiReviewFunction,
      this.cvAssistantFunction,
      this.privacyFunction,
      this.adminFunction
    ];
    for (const fn of producerFns) {
      notificationQueue.grantSendMessages(fn);
      if ('addEnvironment' in fn) {
        (fn as lambda.Function).addEnvironment('NOTIFICATION_QUEUE_URL', notificationQueue.queueUrl);
      }
    }

    // 5. AWS WAF Association (Regional WebACL protection for REST API)
    if (props.webAclArn) {
      this.webAclAssociation = new wafv2.CfnWebACLAssociation(this, 'ApiGatewayWebAclAssociation', {
        resourceArn: this.restApi.deploymentStage.stageArn,
        webAclArn: props.webAclArn
      });
    }

    // 6. Amazon CloudFront Distribution (Edge CDN Ingress)
    const apiOrigin = new origins.RestApiOrigin(this.restApi);
    const publicApiCachePolicy = new cloudfront.CachePolicy(this, 'PublicApiCachePolicy', {
      cachePolicyName: `${config.projectName}-${config.stage}-public-api-cache`,
      defaultTtl: cdk.Duration.seconds(30),
      minTtl: cdk.Duration.seconds(0),
      maxTtl: cdk.Duration.seconds(60),
      queryStringBehavior: cloudfront.CacheQueryStringBehavior.all(),
      headerBehavior: cloudfront.CacheHeaderBehavior.allowList(
        'Origin',
        'Access-Control-Request-Headers',
        'Access-Control-Request-Method'
      ),
      enableAcceptEncodingGzip: true,
      enableAcceptEncodingBrotli: true
    });
    const publicApiBehavior: cloudfront.BehaviorOptions = {
      origin: apiOrigin,
      viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD_OPTIONS,
      cachePolicy: publicApiCachePolicy,
      originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
      ...(config.stage === 'prod'
        ? {}
        : { responseHeadersPolicy: cloudfront.ResponseHeadersPolicy.CORS_ALLOW_ALL_ORIGINS })
    };

    this.distribution = new cloudfront.Distribution(this, 'ApiDistribution', {
      comment: `${config.projectName}-${config.stage}-edge-cdn`,
      defaultBehavior: {
        origin: apiOrigin,
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
        cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
        originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
        ...(config.stage === 'prod' ? {} : {
        responseHeadersPolicy: cloudfront.ResponseHeadersPolicy.CORS_ALLOW_ALL_ORIGINS
      })
      },
      additionalBehaviors: {
        'api/v1/jobs': publicApiBehavior,
        'api/v1/public/*': publicApiBehavior
      }
    });

    // Stack Outputs
    new cdk.CfnOutput(this, 'ApiUrlOutput', {
      value: this.restApi.url,
      description: 'API Gateway Base URL',
      exportName: `${config.projectName}-${config.stage}-ApiUrl`
    });

    new cdk.CfnOutput(this, 'HealthCheckUrlOutput', {
      value: `${this.restApi.url}api/v1/health`,
      description: 'Public Health Check Endpoint URL',
      exportName: `${config.projectName}-${config.stage}-HealthCheckUrl`
    });

    new cdk.CfnOutput(this, 'CloudFrontDomainOutput', {
      value: this.distribution.distributionDomainName,
      description: 'CloudFront Edge CDN Domain Name',
      exportName: `${config.projectName}-${config.stage}-CloudFrontDomain`
    });

    new cdk.CfnOutput(this, 'CloudFrontDistributionIdOutput', {
      value: this.distribution.distributionId,
      description: 'CloudFront Distribution ID',
      exportName: `${config.projectName}-${config.stage}-CloudFrontDistributionId`
    });
  }
}

