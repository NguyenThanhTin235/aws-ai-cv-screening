import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as kms from 'aws-cdk-lib/aws-kms';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as nodejs from 'aws-cdk-lib/aws-lambda-nodejs';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import * as apigwv2Integrations from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import * as sfn from 'aws-cdk-lib/aws-stepfunctions';
import * as tasks from 'aws-cdk-lib/aws-stepfunctions-tasks';
import * as events from 'aws-cdk-lib/aws-events';
import * as targets from 'aws-cdk-lib/aws-events-targets';
import * as pipes from 'aws-cdk-lib/aws-pipes';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import { EnvironmentConfig } from '../../config/environment';

export interface AiPipelineStackProps extends cdk.StackProps {
  config: EnvironmentConfig;
  userPool: cognito.IUserPool;
  userPoolClient: cognito.IUserPoolClient;
  mainTable: dynamodb.ITable;
  quarantineBucket: s3.IBucket;
  cvQueue: sqs.IQueue;
  encryptionKey: kms.IKey;
}

export class AiPipelineStack extends cdk.Stack {
  public readonly stateMachine: sfn.StateMachine;
  public readonly webSocketApi: apigwv2.WebSocketApi;
  public readonly webSocketStage: apigwv2.WebSocketStage;
  public readonly notifyFunction: nodejs.NodejsFunction;
  public readonly pipelineFunctions: nodejs.NodejsFunction[];

  constructor(scope: Construct, id: string, props: AiPipelineStackProps) {
    super(scope, id, props);

    const {
      config,
      userPool,
      userPoolClient,
      mainTable,
      quarantineBucket,
      cvQueue,
      encryptionKey
    } = props;

    const bedrockModelId =
      process.env.BEDROCK_MODEL_ID || 'us.anthropic.claude-haiku-4-5-20251001-v1:0';

    const backendDir = path.join(__dirname, '../../../backend');

    const logRemovalPolicy = cdk.RemovalPolicy.RETAIN;
    const makeLambdaLogGroup = (idSuffix: string, fnName: string) =>
      new logs.LogGroup(this, `${idSuffix}LogGroup`, {
        logGroupName: `/aws/lambda/${config.projectName}-${config.stage}-${fnName}`,
        retention: logs.RetentionDays.TWO_WEEKS,
        removalPolicy: logRemovalPolicy
      });

    const commonNodeProps: Partial<nodejs.NodejsFunctionProps> = {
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

    // 1. WebSocket API & Lambdas
    const wsConnectFn = new nodejs.NodejsFunction(this, 'WsConnectFunction', {
      ...commonNodeProps,
      functionName: `${config.projectName}-${config.stage}-ws-connect`,
      logGroup: makeLambdaLogGroup('WsConnect', 'ws-connect'),
      entry: path.join(backendDir, 'functions/ws/connect/index.ts'),
      timeout: cdk.Duration.seconds(10),
      memorySize: 256,
      environment: {
        STAGE: config.stage,
        TABLE_NAME: mainTable.tableName,
        USER_POOL_ID: userPool.userPoolId,
        USER_POOL_CLIENT_ID: userPoolClient.userPoolClientId
      }
    });
    mainTable.grantWriteData(wsConnectFn);

    const wsDisconnectFn = new nodejs.NodejsFunction(this, 'WsDisconnectFunction', {
      ...commonNodeProps,
      functionName: `${config.projectName}-${config.stage}-ws-disconnect`,
      logGroup: makeLambdaLogGroup('WsDisconnect', 'ws-disconnect'),
      entry: path.join(backendDir, 'functions/ws/disconnect/index.ts'),
      timeout: cdk.Duration.seconds(10),
      memorySize: 256,
      environment: {
        STAGE: config.stage,
        TABLE_NAME: mainTable.tableName
      }
    });
    mainTable.grantWriteData(wsDisconnectFn);

    this.webSocketApi = new apigwv2.WebSocketApi(this, 'WebSocketApi', {
      apiName: `${config.projectName}-${config.stage}-ws-api`,
      connectRouteOptions: {
        integration: new apigwv2Integrations.WebSocketLambdaIntegration('WsConnectInt', wsConnectFn)
      },
      disconnectRouteOptions: {
        integration: new apigwv2Integrations.WebSocketLambdaIntegration('WsDisconnectInt', wsDisconnectFn)
      }
    });

    this.webSocketStage = new apigwv2.WebSocketStage(this, 'WebSocketStage', {
      webSocketApi: this.webSocketApi,
      stageName: config.stage,
      autoDeploy: true
    });

    this.notifyFunction = new nodejs.NodejsFunction(this, 'WsNotifyFunction', {
      ...commonNodeProps,
      functionName: `${config.projectName}-${config.stage}-ws-notify`,
      logGroup: makeLambdaLogGroup('WsNotify', 'ws-notify'),
      entry: path.join(backendDir, 'functions/ws/notify/index.ts'),
      timeout: cdk.Duration.seconds(15),
      memorySize: 256,
      environment: {
        STAGE: config.stage,
        TABLE_NAME: mainTable.tableName,
        WS_API_ENDPOINT: this.webSocketStage.callbackUrl
      }
    });
    mainTable.grantReadWriteData(this.notifyFunction);
    this.webSocketStage.grantManagementApiAccess(this.notifyFunction);

    // 2. Pipeline Lambdas
    const resolveFn = new nodejs.NodejsFunction(this, 'PipelineResolveFunction', {
      ...commonNodeProps,
      functionName: `${config.projectName}-${config.stage}-pipeline-resolve`,
      logGroup: makeLambdaLogGroup('PipelineResolve', 'pipeline-resolve'),
      entry: path.join(backendDir, 'functions/pipeline/resolve/index.ts'),
      timeout: cdk.Duration.seconds(15),
      memorySize: 256,
      environment: {
        STAGE: config.stage,
        TABLE_NAME: mainTable.tableName,
        QUARANTINE_BUCKET: quarantineBucket.bucketName
      }
    });
    mainTable.grantReadWriteData(resolveFn);
    quarantineBucket.grantRead(resolveFn);

    const extractFn = new nodejs.NodejsFunction(this, 'PipelineExtractFunction', {
      ...commonNodeProps,
      functionName: `${config.projectName}-${config.stage}-pipeline-extract`,
      logGroup: makeLambdaLogGroup('PipelineExtract', 'pipeline-extract'),
      entry: path.join(backendDir, 'functions/pipeline/extract/index.ts'),
      timeout: cdk.Duration.seconds(30),
      memorySize: 512,
      reservedConcurrentExecutions: 10,
      environment: {
        STAGE: config.stage,
        TABLE_NAME: mainTable.tableName,
        QUARANTINE_BUCKET: quarantineBucket.bucketName
      }
    });
    mainTable.grantReadData(extractFn);
    quarantineBucket.grantWrite(extractFn, 'verified/*');
    encryptionKey.grant(extractFn, 'kms:GenerateDataKey*', 'kms:Decrypt');
    extractFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['textract:GetDocumentTextDetection'],
        resources: ['*']
      })
    );

    const scoreFn = new nodejs.NodejsFunction(this, 'PipelineScoreFunction', {
      ...commonNodeProps,
      functionName: `${config.projectName}-${config.stage}-pipeline-score`,
      logGroup: makeLambdaLogGroup('PipelineScore', 'pipeline-score'),
      entry: path.join(backendDir, 'functions/pipeline/score/index.ts'),
      timeout: cdk.Duration.seconds(60),
      memorySize: 512,
      reservedConcurrentExecutions: 10,
      environment: {
        STAGE: config.stage,
        TABLE_NAME: mainTable.tableName,
        QUARANTINE_BUCKET: quarantineBucket.bucketName,
        BEDROCK_MODEL_ID: bedrockModelId
      }
    });
    mainTable.grantReadData(scoreFn);
    quarantineBucket.grantRead(scoreFn, 'verified/*');
    encryptionKey.grantDecrypt(scoreFn);
    scoreFn.addToRolePolicy(
      new iam.PolicyStatement({
        sid: 'AllowBedrockHaikuInference',
        actions: ['bedrock:InvokeModel'],
        resources: [
          `arn:aws:bedrock:${this.region}:${this.account}:inference-profile/us.anthropic.claude-haiku-4-5-20251001-v1:0`,
          'arn:aws:bedrock:*::foundation-model/anthropic.claude-haiku-4-5-20251001-v1:0',
          'arn:aws:bedrock:*::foundation-model/anthropic.claude-3-haiku-20240307-v1:0'
        ]
      })
    );

    const persistFn = new nodejs.NodejsFunction(this, 'PipelinePersistFunction', {
      ...commonNodeProps,
      functionName: `${config.projectName}-${config.stage}-pipeline-persist`,
      logGroup: makeLambdaLogGroup('PipelinePersist', 'pipeline-persist'),
      entry: path.join(backendDir, 'functions/pipeline/persist/index.ts'),
      timeout: cdk.Duration.seconds(15),
      memorySize: 256,
      environment: {
        STAGE: config.stage,
        TABLE_NAME: mainTable.tableName
      }
    });
    mainTable.grantReadWriteData(persistFn);

    const sendEmailFn = new nodejs.NodejsFunction(this, 'PipelineSendEmailFunction', {
      ...commonNodeProps,
      functionName: `${config.projectName}-${config.stage}-pipeline-send-email`,
      logGroup: makeLambdaLogGroup('PipelineSendEmail', 'pipeline-send-email'),
      entry: path.join(backendDir, 'functions/pipeline/send-email/index.ts'),
      timeout: cdk.Duration.seconds(15),
      memorySize: 256,
      environment: {
        STAGE: config.stage,
        TABLE_NAME: mainTable.tableName,
        SES_SENDER_EMAIL: config.notificationSenderEmail || 'tinthanhn81@gmail.com'
      }
    });
    mainTable.grantReadData(sendEmailFn);
    this.pipelineFunctions = [resolveFn, extractFn, scoreFn, persistFn, sendEmailFn];
    sendEmailFn.addToRolePolicy(
      new iam.PolicyStatement({
        sid: 'AllowSesSendEmailPipeline',
        actions: ['ses:SendEmail', 'ses:SendRawEmail'],
        resources: [`arn:aws:ses:${this.region}:${this.account}:identity/*`]
      })
    );

    // 3. Step Functions State Machine (AI Screening Workflow)
    const doneSuccess = new sfn.Succeed(this, 'ScreeningCompleted');
    const doneManual = new sfn.Succeed(this, 'RoutedToManualReview');
    const alreadyProcessed = new sfn.Succeed(this, 'AlreadyProcessed');
    const noApplication = new sfn.Fail(this, 'NoApplicationFound', {
      error: 'ApplicationNotReadyError',
      cause: 'Application record was not ready before ResolveAndLock retries exhausted'
    });

    const persistFailed = new tasks.LambdaInvoke(this, 'MarkFailed', {
      lambdaFunction: persistFn,
      payload: sfn.TaskInput.fromObject({
        persistMode: 'FAILED',
        'applicationId.$': '$.applicationId',
        'jobId.$': '$.jobId',
        'candidateId.$': '$.candidateId',
        'companyId.$': '$.companyId',
        failureReason: 'STEP_FUNCTIONS_EXECUTION_ERROR'
      }),
      payloadResponseOnly: true
    });

    const persistFailedEarly = new sfn.Fail(this, 'FailedBeforeAppResolved', {
      error: 'PipelinePreResolveError',
      cause: 'ResolveAndLock failed before application context was resolved'
    });

    const notifyFailed = new tasks.LambdaInvoke(this, 'NotifyFailed', {
      lambdaFunction: this.notifyFunction,
      resultPath: sfn.JsonPath.DISCARD
    }).addCatch(new sfn.Fail(this, 'ScreeningFailed', { cause: 'Pipeline failed' }), {
      errors: ['States.ALL'],
      resultPath: sfn.JsonPath.DISCARD
    });
    persistFailed.next(notifyFailed).next(new sfn.Fail(this, 'WorkflowFailed', { cause: 'AI pipeline failed' }));

    const persistManual = new tasks.LambdaInvoke(this, 'ManualReview', {
      lambdaFunction: persistFn,
      payload: sfn.TaskInput.fromObject({
        persistMode: 'MANUAL_REVIEW',
        'applicationId.$': '$.applicationId',
        'jobId.$': '$.jobId',
        'candidateId.$': '$.candidateId',
        'companyId.$': '$.companyId',
        manualReviewReason: 'LOW_OCR_CONFIDENCE_OR_INVALID_AI_JSON'
      }),
      payloadResponseOnly: true
    }).addCatch(persistFailed, { errors: ['States.ALL'], resultPath: '$.errorInfo' });

    const notifyManual = new tasks.LambdaInvoke(this, 'NotifyManualReview', {
      lambdaFunction: this.notifyFunction,
      resultPath: sfn.JsonPath.DISCARD
    }).addCatch(doneManual, { errors: ['States.ALL'], resultPath: sfn.JsonPath.DISCARD });
    persistManual.next(notifyManual).next(doneManual);

    const persistCompleted = new tasks.LambdaInvoke(this, 'PersistResult', {
      lambdaFunction: persistFn,
      payload: sfn.TaskInput.fromObject({
        persistMode: 'COMPLETED',
        'applicationId.$': '$.applicationId',
        'jobId.$': '$.jobId',
        'candidateId.$': '$.candidateId',
        'companyId.$': '$.companyId',
        'evaluation.$': '$.evaluation',
        'modelUsed.$': '$.modelUsed',
        'tokenUsage.$': '$.tokenUsage',
        'latencyMs.$': '$.latencyMs'
      }),
      payloadResponseOnly: true
    }).addCatch(persistFailed, { errors: ['States.ALL'], resultPath: '$.errorInfo' });

    const sendEmailTask = new tasks.LambdaInvoke(this, 'SendEmailNotification', {
      lambdaFunction: sendEmailFn,
      payload: sfn.TaskInput.fromObject({
        'applicationId.$': '$.applicationId',
        'aiScore.$': '$.aiScore',
        'matchLevel.$': '$.matchLevel'
      }),
      resultPath: sfn.JsonPath.DISCARD
    }).addCatch(doneSuccess, { errors: ['States.ALL'], resultPath: sfn.JsonPath.DISCARD });

    const notifyCompleted = new tasks.LambdaInvoke(this, 'NotifyCompleted', {
      lambdaFunction: this.notifyFunction,
      resultPath: sfn.JsonPath.DISCARD
    }).addCatch(sendEmailTask, { errors: ['States.ALL'], resultPath: sfn.JsonPath.DISCARD });
    persistCompleted.next(notifyCompleted).next(sendEmailTask).next(doneSuccess);

    const bedrockScore = new tasks.LambdaInvoke(this, 'BedrockScore', {
      lambdaFunction: scoreFn,
      payloadResponseOnly: true
    })
      .addRetry({
        errors: ['ThrottlingException', 'ServiceUnavailableException'],
        interval: cdk.Duration.seconds(2),
        backoffRate: 2.0,
        maxAttempts: 3
      })
      .addCatch(persistManual, {
        errors: ['InvalidAiOutputError'],
        resultPath: '$.errorInfo'
      })
      .addCatch(persistFailed, {
        errors: ['States.ALL'],
        resultPath: '$.errorInfo'
      });

    const notifyScoring = new tasks.LambdaInvoke(this, 'NotifyScoring', {
      lambdaFunction: this.notifyFunction,
      payload: sfn.TaskInput.fromObject({
        'applicationId.$': '$.applicationId',
        'jobId.$': '$.jobId',
        'candidateId.$': '$.candidateId',
        'companyId.$': '$.companyId',
        aiStatus: 'SCORING'
      }),
      resultPath: sfn.JsonPath.DISCARD
    }).addCatch(bedrockScore, { errors: ['States.ALL'], resultPath: sfn.JsonPath.DISCARD });

    const markScoring = new tasks.DynamoUpdateItem(this, 'MarkScoring', {
      table: mainTable,
      key: {
        PK: tasks.DynamoAttributeValue.fromString(
          sfn.JsonPath.format('APP#{}', sfn.JsonPath.stringAt('$.applicationId'))
        ),
        SK: tasks.DynamoAttributeValue.fromString('METADATA')
      },
      updateExpression: 'SET aiStatus = :scoring',
      conditionExpression: 'aiStatus IN (:pending, :extracting, :scoring)',
      expressionAttributeValues: {
        ':scoring': tasks.DynamoAttributeValue.fromString('SCORING'),
        ':pending': tasks.DynamoAttributeValue.fromString('PENDING'),
        ':extracting': tasks.DynamoAttributeValue.fromString('EXTRACTING')
      },
      resultPath: sfn.JsonPath.DISCARD
    }).addCatch(persistFailed, { errors: ['States.ALL'], resultPath: '$.errorInfo' });

    markScoring.next(notifyScoring).next(bedrockScore).next(persistCompleted);

    const waitTextract = new sfn.Wait(this, 'WaitTextract', {
      time: sfn.WaitTime.duration(cdk.Duration.seconds(5))
    });

    const extractTask = new tasks.LambdaInvoke(this, 'CollectAndRedact', {
      lambdaFunction: extractFn,
      payload: sfn.TaskInput.fromObject({
        'applicationId.$': '$.applicationId',
        'jobId.$': '$.jobId',
        'candidateId.$': '$.candidateId',
        'companyId.$': '$.companyId',
        'bucketName.$': '$.bucketName',
        'textractJobId.$': '$.textract.textractJobId',
        'pollCount.$': '$.pollCount'
      }),
      payloadResponseOnly: true
    })
      .addRetry({
        errors: [
          'Lambda.ServiceException',
          'Lambda.AWSLambdaException',
          'Lambda.TooManyRequestsException',
          'ThrottlingException',
          'ProvisionedThroughputExceededException'
        ],
        interval: cdk.Duration.seconds(2),
        backoffRate: 2.0,
        maxAttempts: 3
      })
      .addCatch(persistFailed, { errors: ['States.ALL'], resultPath: '$.errorInfo' });

    const checkTextractAndConfidence = new sfn.Choice(this, 'CheckConfidence')
      .when(
        sfn.Condition.and(
          sfn.Condition.stringEquals('$.textractStatus', 'IN_PROGRESS'),
          sfn.Condition.numberLessThan('$.pollCount', 48)
        ),
        waitTextract
      )
      .when(sfn.Condition.stringEquals('$.textractStatus', 'IN_PROGRESS'), persistFailed)
      .when(
        sfn.Condition.or(
          sfn.Condition.numberLessThan('$.avgConfidence', 80),
          sfn.Condition.numberLessThan('$.charCount', 200)
        ),
        persistManual
      )
      .otherwise(markScoring);

    waitTextract.next(extractTask).next(checkTextractAndConfidence);

    const startTextract = new tasks.CallAwsService(this, 'StartTextract', {
      service: 'textract',
      action: 'startDocumentTextDetection',
      parameters: {
        DocumentLocation: {
          S3Object: {
            Bucket: sfn.JsonPath.stringAt('$.bucketName'),
            Name: sfn.JsonPath.stringAt('$.s3Key')
          }
        },
        ClientRequestToken: sfn.JsonPath.stringAt('$.documentId')
      },
      iamResources: ['*'],
      resultSelector: {
        'textractJobId.$': '$.JobId'
      },
      resultPath: '$.textract'
    })
      .addRetry({
        interval: cdk.Duration.seconds(2),
        backoffRate: 2.0,
        maxAttempts: 5
      })
      .addCatch(persistFailed, { errors: ['States.ALL'], resultPath: '$.errorInfo' });

    startTextract.next(waitTextract);

    const notifyExtracting = new tasks.LambdaInvoke(this, 'NotifyExtracting', {
      lambdaFunction: this.notifyFunction,
      payload: sfn.TaskInput.fromObject({
        'applicationId.$': '$.applicationId',
        'jobId.$': '$.jobId',
        'candidateId.$': '$.candidateId',
        'companyId.$': '$.companyId',
        aiStatus: 'EXTRACTING'
      }),
      resultPath: sfn.JsonPath.DISCARD
    }).addCatch(startTextract, { errors: ['States.ALL'], resultPath: sfn.JsonPath.DISCARD });
    notifyExtracting.next(startTextract);

    const resolveTask = new tasks.LambdaInvoke(this, 'ResolveAndLock', {
      lambdaFunction: resolveFn,
      payloadResponseOnly: true
    })
      .addRetry({
        errors: ['ApplicationNotReadyError'],
        interval: cdk.Duration.seconds(5),
        backoffRate: 1.5,
        maxAttempts: 6
      })
      .addCatch(noApplication, {
        errors: ['ApplicationNotReadyError'],
        resultPath: sfn.JsonPath.DISCARD
      })
      .addCatch(persistFailedEarly, {
        errors: ['States.ALL'],
        resultPath: sfn.JsonPath.DISCARD
      });

    const routeAfterResolve = new sfn.Choice(this, 'CheckSkipOrRescore')
      .when(sfn.Condition.booleanEquals('$.skip', true), alreadyProcessed)
      .when(sfn.Condition.stringEquals('$.mode', 'RESCORE'), markScoring)
      .otherwise(notifyExtracting);

    const definition = resolveTask.next(routeAfterResolve);

    const sfnLogGroup = new logs.LogGroup(this, 'AiStateMachineLogGroup', {
      logGroupName: `/aws/vendedlogs/states/${config.projectName}-${config.stage}-ai-screening`,
      retention: logs.RetentionDays.TWO_WEEKS,
      removalPolicy: config.removalPolicy
    });

    this.stateMachine = new sfn.StateMachine(this, 'AiScreeningStateMachine', {
      stateMachineName: `${config.projectName}-${config.stage}-ai-screening`,
      definitionBody: sfn.DefinitionBody.fromChainable(definition),
      stateMachineType: sfn.StateMachineType.STANDARD,
      tracingEnabled: true,
      logs: {
        destination: sfnLogGroup,
        level: sfn.LogLevel.ERROR
      }
    });

    // Grant State Machine execution role S3 + KMS access so StartDocumentTextDetection can read encrypted PDFs
    quarantineBucket.grantRead(this.stateMachine, 'quarantine/*');
    quarantineBucket.grantRead(this.stateMachine, 'submitted-snapshots/*');
    encryptionKey.grantDecrypt(this.stateMachine);

    // 4. EventBridge Rule (GuardDuty Clean Scan -> SQS cvQueue)
    const guardDutyCleanRule = new events.Rule(this, 'GuardDutyCleanScanRule', {
      ruleName: `${config.projectName}-${config.stage}-guardduty-clean-cv`,
      description: 'Route clean GuardDuty S3 malware scan results to cvQueue',
      eventPattern: {
        source: ['aws.guardduty'],
        detailType: ['GuardDuty Malware Protection Object Scan Result'],
        detail: {
          scanStatus: ['COMPLETED'],
          resourceType: ['S3_OBJECT'],
          scanResultDetails: {
            scanResultStatus: ['NO_THREATS_FOUND']
          },
          s3ObjectDetails: {
            bucketName: [quarantineBucket.bucketName],
            objectKey: [{ prefix: 'quarantine/' }]
          }
        }
      }
    });
    guardDutyCleanRule.addTarget(new targets.SqsQueue(cvQueue));

    // 5. EventBridge Pipes (SQS cvQueue -> Step Functions)
    const pipeRole = new iam.Role(this, 'CvQueueToSfnPipeRole', {
      assumedBy: new iam.ServicePrincipal('pipes.amazonaws.com'),
      description: 'IAM Role for EventBridge Pipe reading cvQueue and starting AI Screening StateMachine'
    });
    cvQueue.grantConsumeMessages(pipeRole);
    encryptionKey.grantDecrypt(pipeRole);
    this.stateMachine.grantStartExecution(pipeRole);

    new pipes.CfnPipe(this, 'CvQueueToSfnPipe', {
      name: `${config.projectName}-${config.stage}-cv-to-sfn-pipe`,
      roleArn: pipeRole.roleArn,
      source: cvQueue.queueArn,
      sourceParameters: {
        sqsQueueParameters: {
          batchSize: 1
        }
      },
      target: this.stateMachine.stateMachineArn,
      targetParameters: {
        stepFunctionStateMachineParameters: {
          invocationType: 'FIRE_AND_FORGET'
        }
      }
    });

    // Outputs
    new cdk.CfnOutput(this, 'StateMachineArnOutput', {
      value: this.stateMachine.stateMachineArn,
      description: 'AI Screening Step Functions State Machine ARN',
      exportName: `${config.projectName}-${config.stage}-StateMachineArn`
    });

    new cdk.CfnOutput(this, 'WebSocketUrlOutput', {
      value: this.webSocketStage.url,
      description: 'API Gateway WebSocket WSS URL',
      exportName: `${config.projectName}-${config.stage}-WebSocketUrl`
    });
  }
}
