import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as cwActions from 'aws-cdk-lib/aws-cloudwatch-actions';
import * as apigateway from 'aws-cdk-lib/aws-apigateway';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as sfn from 'aws-cdk-lib/aws-stepfunctions';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as subscriptions from 'aws-cdk-lib/aws-sns-subscriptions';
import * as nodejs from 'aws-cdk-lib/aws-lambda-nodejs';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as kms from 'aws-cdk-lib/aws-kms';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as cloudtrail from 'aws-cdk-lib/aws-cloudtrail';
import { EnvironmentConfig } from '../../config/environment';

export interface ObservabilityStackProps extends cdk.StackProps {
  config: EnvironmentConfig;
  restApi: apigateway.RestApi;
  healthFunction: lambda.IFunction;
  cvQueue: sqs.IQueue;
  cvDlq: sqs.IQueue;
  stateMachine?: sfn.IStateMachine;
  mainTable?: dynamodb.ITable;
  encryptionKey?: kms.IKey;
  notificationQueue?: sqs.IQueue;
  notificationDlq?: sqs.IQueue;
  monitoredFunctions?: lambda.IFunction[];
}

export class ObservabilityStack extends cdk.Stack {
  public readonly dashboard: cloudwatch.Dashboard;
  public readonly dlqAlarm: cloudwatch.Alarm;
  public readonly api5xxAlarm: cloudwatch.Alarm;
  public readonly sfnFailedAlarm?: cloudwatch.Alarm;
  public readonly notificationDlqAlarm?: cloudwatch.Alarm;
  public readonly lambdaErrorsAlarm?: cloudwatch.Alarm;
  public readonly alertTopic: sns.Topic;
  public readonly auditTrailBucket: s3.Bucket;
  public readonly auditTrail: cloudtrail.Trail;

  constructor(scope: Construct, id: string, props: ObservabilityStackProps) {
    super(scope, id, props);

    const { config, restApi, healthFunction, cvQueue, cvDlq, stateMachine, mainTable, encryptionKey, notificationQueue, notificationDlq, monitoredFunctions } = props;

    // Manage application Lambda log retention here to keep the API stack below CloudFormation's 500-resource limit.
    const computeLambdaNames = [
      'health-check', 'jobs', 'companies', 'applications', 'users', 'ai-review',
      'dsr-anonymize', 'privacy', 'admin', 'accounts-rbac', 'monitoring', 'notification-dispatcher',
      'notifications-api'
    ];
    for (const functionName of computeLambdaNames) {
      new logs.LogRetention(this, `ComputeLogRetention-${functionName}`, {
        logGroupName: `/aws/lambda/${config.projectName}-${config.stage}-${functionName}`,
        retention: logs.RetentionDays.TWO_WEEKS
      });
    }

    // 1. CloudWatch Dashboard
    this.dashboard = new cloudwatch.Dashboard(this, 'SystemDashboard', {
      dashboardName: `${config.projectName}-${config.stage}-system-dashboard`
    });

    // 2. Metrics Definition
    const apiRequests = restApi.metricCount({
      statistic: 'Sum',
      period: cdk.Duration.minutes(1)
    });

    const api5xxErrors = restApi.metricServerError({
      statistic: 'Sum',
      period: cdk.Duration.minutes(1)
    });

    const apiLatency = restApi.metricLatency({
      statistic: 'p95',
      period: cdk.Duration.minutes(1)
    });

    const lambdaErrors = monitoredFunctions?.length
      ? new cloudwatch.MathExpression({
          expression: `SUM([${monitoredFunctions.slice(0, 10).map((_, index) => `e${index}`).join(',')}])`,
          usingMetrics: Object.fromEntries(
            monitoredFunctions.slice(0, 10).map((fn, index) => [
              `e${index}`,
              fn.metricErrors({ statistic: 'Sum', period: cdk.Duration.minutes(1) })
            ])
          ),
          period: cdk.Duration.minutes(1),
          label: 'Total Lambda Errors'
        })
      : healthFunction.metricErrors({
          statistic: 'Sum',
          period: cdk.Duration.minutes(1)
        });

    const lambdaDuration = healthFunction.metricDuration({
      statistic: 'Average',
      period: cdk.Duration.minutes(1)
    });

    const queueVisible = cvQueue.metricApproximateNumberOfMessagesVisible({
      statistic: 'Maximum',
      period: cdk.Duration.minutes(1)
    });

    const dlqVisible = cvDlq.metricApproximateNumberOfMessagesVisible({
      statistic: 'Maximum',
      period: cdk.Duration.minutes(1)
    });

    // 3. Add Widgets to Dashboard
    this.dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'API Gateway Traffic & Errors',
        left: [apiRequests],
        right: [api5xxErrors],
        width: 12
      }),
      new cloudwatch.GraphWidget({
        title: 'API Gateway Latency (p95 ms)',
        left: [apiLatency],
        width: 12
      })
    );

    this.dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'Lambda Execution & Errors',
        left: [lambdaDuration],
        right: [lambdaErrors],
        width: 12
      }),
      new cloudwatch.GraphWidget({
        title: 'Queue Depth & DLQ Alert Backlog',
        left: [queueVisible],
        right: [dlqVisible],
        width: 12
      })
    );

    // 4. SNS Topic & CloudWatch Alarms
    this.alertTopic = new sns.Topic(this, 'OpsAlertTopic', {
      topicName: `${config.projectName}-${config.stage}-ops-alerts`,
      displayName: 'CloudJob AI Screening Portal Ops Alerts'
    });
    this.alertTopic.addSubscription(new subscriptions.EmailSubscription(config.opsAlertEmail));

    if (mainTable && notificationQueue) {
      const backendDir = path.join(__dirname, '../../../backend');
      const opsAlertIngestor = new nodejs.NodejsFunction(this, 'OpsAlertIngestorFunction', {
        functionName: `${config.projectName}-${config.stage}-ops-alert-ingestor`,
        runtime: lambda.Runtime.NODEJS_20_X,
        architecture: lambda.Architecture.ARM_64,
        projectRoot: backendDir,
        depsLockFilePath: path.join(backendDir, 'package-lock.json'),
        entry: path.join(backendDir, 'functions/worker/ops-alert-ingestor/index.ts'),
        timeout: cdk.Duration.seconds(15),
        memorySize: 256,
        logRetention: logs.RetentionDays.TWO_WEEKS,
        environment: {
          TABLE_NAME: mainTable.tableName,
          STAGE: config.stage,
          NOTIFICATION_QUEUE_URL: notificationQueue.queueUrl
        },
        bundling: { minify: true, sourceMap: false, target: 'node20' }
      });
      mainTable.grantReadWriteData(opsAlertIngestor);
      notificationQueue.grantSendMessages(opsAlertIngestor);
      if (encryptionKey) encryptionKey.grantEncryptDecrypt(opsAlertIngestor);
      this.alertTopic.addSubscription(new subscriptions.LambdaSubscription(opsAlertIngestor));
    }

    const snsAction = new cwActions.SnsAction(this.alertTopic);

    this.dlqAlarm = new cloudwatch.Alarm(this, 'DlqMessagesAlarm', {
      alarmName: `${config.projectName}-${config.stage}-dlq-not-empty`,
      alarmDescription: 'Alert when any failed message lands in the CV Processing DLQ',
      metric: dlqVisible,
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING
    });
    this.dlqAlarm.addAlarmAction(snsAction);
    this.dlqAlarm.addOkAction(snsAction);

    this.api5xxAlarm = new cloudwatch.Alarm(this, 'Api5xxErrorsAlarm', {
      alarmName: `${config.projectName}-${config.stage}-api-5xx-spike`,
      alarmDescription: 'Alert when API Gateway 5XX server errors exceed 5 in a minute',
      metric: api5xxErrors,
      threshold: 5,
      evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING
    });
    this.api5xxAlarm.addAlarmAction(snsAction);
    this.api5xxAlarm.addOkAction(snsAction);

    if (notificationDlq) {
      this.notificationDlqAlarm = new cloudwatch.Alarm(this, 'NotificationDlqMessagesAlarm', {
        alarmName: `${config.projectName}-${config.stage}-notification-dlq-not-empty`,
        alarmDescription: 'Alert when failed notification messages accumulate in the notification DLQ',
        metric: notificationDlq.metricApproximateNumberOfMessagesVisible({ statistic: 'Maximum', period: cdk.Duration.minutes(1) }),
        threshold: 1,
        evaluationPeriods: 1,
        comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING
      });
      this.notificationDlqAlarm.addAlarmAction(snsAction);
      this.notificationDlqAlarm.addOkAction(snsAction);
    }

    if (monitoredFunctions?.length) {
      const batchSize = 10;
      for (let offset = 0; offset < monitoredFunctions.length; offset += batchSize) {
        const chunkIndex = Math.floor(offset / batchSize);
        const functionBatch = monitoredFunctions.slice(offset, offset + batchSize);
        const usingMetrics: Record<string, cloudwatch.IMetric> = {};
        functionBatch.forEach((fn, index) => {
          usingMetrics[`m${index}`] = fn.metricErrors({ statistic: 'Sum', period: cdk.Duration.minutes(1) });
        });
        const expression = `SUM([${Object.keys(usingMetrics).join(',')}])`;
        const alarm = new cloudwatch.Alarm(this, chunkIndex === 0 ? 'AggregateLambdaErrorsAlarm' : `AggregateLambdaErrorsAlarm${chunkIndex + 1}`, {
          alarmName: `${config.projectName}-${config.stage}-lambda-errors${chunkIndex === 0 ? '' : `-${chunkIndex + 1}`}`,
          alarmDescription: 'Alert when any monitored Lambda in this group reports one or more errors in a minute',
          metric: new cloudwatch.MathExpression({ expression, usingMetrics, period: cdk.Duration.minutes(1), label: 'Aggregate Lambda Errors' }),
          threshold: 1,
          evaluationPeriods: 1,
          comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
          treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING
        });
        alarm.addAlarmAction(snsAction);
        alarm.addOkAction(snsAction);
        if (chunkIndex === 0) this.lambdaErrorsAlarm = alarm;
      }
    }

    if (stateMachine) {
      const sfnFailed = stateMachine.metricFailed({
        statistic: 'Sum',
        period: cdk.Duration.minutes(1)
      });
      const sfnDurationP90 = stateMachine.metricTime({
        statistic: 'p90',
        period: cdk.Duration.minutes(5)
      });
      const manualReviewMetric = new cloudwatch.Metric({
        namespace: 'CvPortal/AiPipeline',
        metricName: 'NeedsManualReviewCount',
        dimensionsMap: { Stage: config.stage },
        statistic: 'Sum',
        period: cdk.Duration.minutes(5)
      });

      this.dashboard.addWidgets(
        new cloudwatch.GraphWidget({
          title: 'AI Pipeline Step Functions (Failures & Manual Review)',
          left: [sfnFailed],
          right: [manualReviewMetric],
          width: 12
        }),
        new cloudwatch.GraphWidget({
          title: 'AI Pipeline Execution Time (p90 ms)',
          left: [sfnDurationP90],
          width: 12
        })
      );

      this.sfnFailedAlarm = new cloudwatch.Alarm(this, 'SfnExecutionsFailedAlarm', {
        alarmName: `${config.projectName}-${config.stage}-sfn-executions-failed`,
        alarmDescription: 'Alert when any AI Screening Step Functions execution fails',
        metric: sfnFailed,
        threshold: 1,
        evaluationPeriods: 1,
        comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING
      });
      this.sfnFailedAlarm.addAlarmAction(snsAction);
      this.sfnFailedAlarm.addOkAction(snsAction);
    }

    // 5. AWS CloudTrail (Management Event Auditing -> S3)
    this.auditTrailBucket = new s3.Bucket(this, 'AuditTrailBucket', {
      bucketName: `${config.projectName}-${config.stage}-cloudtrail-${cdk.Aws.ACCOUNT_ID}`,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      lifecycleRules: [
        {
          id: 'ExpireCloudTrailLogsAfter90Days',
          expiration: cdk.Duration.days(90)
        }
      ],
      removalPolicy: config.removalPolicy,
      autoDeleteObjects: config.removalPolicy === cdk.RemovalPolicy.DESTROY
    });

    this.auditTrail = new cloudtrail.Trail(this, 'PortalAuditTrail', {
      trailName: `${config.projectName}-${config.stage}-audit-trail`,
      bucket: this.auditTrailBucket,
      isMultiRegionTrail: false,
      includeGlobalServiceEvents: true,
      managementEvents: cloudtrail.ReadWriteType.ALL
    });

    // Stack Outputs
    new cdk.CfnOutput(this, 'DashboardNameOutput', {
      value: this.dashboard.dashboardName,
      description: 'CloudWatch Dashboard Name',
      exportName: `${config.projectName}-${config.stage}-DashboardName`
    });

    new cdk.CfnOutput(this, 'DlqAlarmArnOutput', {
      value: this.dlqAlarm.alarmArn,
      description: 'DLQ CloudWatch Alarm ARN',
      exportName: `${config.projectName}-${config.stage}-DlqAlarmArn`
    });

    new cdk.CfnOutput(this, 'AlertTopicArnOutput', {
      value: this.alertTopic.topicArn,
      description: 'SNS Ops Alert Topic ARN',
      exportName: `${config.projectName}-${config.stage}-AlertTopicArn`
    });

    new cdk.CfnOutput(this, 'AuditTrailArnOutput', {
      value: this.auditTrail.trailArn,
      description: 'AWS CloudTrail ARN',
      exportName: `${config.projectName}-${config.stage}-AuditTrailArn`
    });
  }
}

