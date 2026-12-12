export function emitPipelineMetric(
  metrics: Record<string, number>,
  extra: Record<string, unknown> = {},
  step?: string
): void {
  const dimensionSets = step ? [['Stage'], ['Stage', 'PipelineStep']] : [['Stage']];
  const dimensionValues = step
    ? { Stage: process.env.STAGE || 'dev', PipelineStep: step }
    : { Stage: process.env.STAGE || 'dev' };
  const metricDefinitions = Object.entries(metrics).map(([Name]) => ({
    Name,
    Unit: /Latency|Duration/i.test(Name) ? 'Milliseconds' : /Tokens/i.test(Name) ? 'Count' : 'Count'
  }));
  console.log(JSON.stringify({
    _aws: {
      Timestamp: Date.now(),
      CloudWatchMetrics: [{ Namespace: 'CvPortal/AiPipeline', Dimensions: dimensionSets, Metrics: metricDefinitions }]
    },
    ...dimensionValues,
    ...metrics,
    ...extra
  }));
}
