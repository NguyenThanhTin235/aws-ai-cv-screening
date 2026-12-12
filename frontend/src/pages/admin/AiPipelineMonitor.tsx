import React, { FormEvent, useCallback, useEffect, useState } from 'react';
import { api } from '../../services/api';
import type { AiPipelineSummary, MonitoringExecution } from '../../types';
import { formatExecutionStatus, formatAiStatus, formatStepEventType } from '../../utils/viLabels';
import { MonitoringToolbar } from '../../components/monitoring/MonitoringToolbar';
import { MetricTimeSeriesChart } from '../../components/monitoring/MetricTimeSeriesChart';
import { StaleDataBanner } from '../../components/monitoring/StaleDataBanner';
import { useMonitoringRange } from '../../components/monitoring/useMonitoringRange';
import { useMonitoringRequest } from '../../components/monitoring/useMonitoringRequest';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';
import { DetailDrawer } from '../../components/admin/DetailDrawer';
import { AdminSkeleton } from '../../components/admin/AdminSkeleton';
import { TablePagination, useTablePagination } from '../../components/admin/TablePagination';

type PipelineData = { summary: AiPipelineSummary; executions: MonitoringExecution[] };

interface AiPipelineMonitorProps {
  embedded?: boolean;
  onRefreshStateChange?: (state: { lastUpdated?: string; loading: boolean; refresh: () => void }) => void;
}

function executionTone(status: string) {
  if (status === 'SUCCEEDED') return 'is-good';
  if (status === 'FAILED' || status === 'TIMED_OUT' || status === 'ABORTED') return 'is-bad';
  return 'is-warn';
}

export const AiPipelineMonitor: React.FC<AiPipelineMonitorProps> = ({ embedded = false, onRefreshStateChange }) => {
  const { range, setRange } = useMonitoringRange();
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedMetric, setSelectedMetric] = useState('');
  const request = useCallback(async (): Promise<PipelineData> => {
    const [summary, executionResponse] = await Promise.all([api.getAiPipelineSummary(range), api.getAiPipelineExecutions(statusFilter || undefined)]);
    return { summary, executions: executionResponse.executions || [] };
  }, [range, statusFilter]);
  const { data, loading, error, lastUpdated, refresh } = useMonitoringRequest(request);
  const executionsPagination = useTablePagination(data?.executions || [], 10, `${range}|${statusFilter}`);
  const [traceInput, setTraceInput] = useState('');
  const [trace, setTrace] = useState<Record<string, unknown> | null>(null);
  const [traceError, setTraceError] = useState<string | null>(null);
  const [traceLoading, setTraceLoading] = useState(false);
  const [traceOpen, setTraceOpen] = useState(false);
  const summary = data?.summary;

  useEffect(() => {
    onRefreshStateChange?.({ lastUpdated: summary?.cachedAt || lastUpdated, loading, refresh });
  }, [summary?.cachedAt, lastUpdated, loading, refresh, onRefreshStateChange]);

  useEffect(() => {
    if (summary?.series.length && !summary.series.some((item) => item.id === selectedMetric)) setSelectedMetric(summary.series[0].id);
  }, [summary, selectedMetric]);

  const loadTrace = async (value: string) => {
    const key = value.trim();
    if (!key) return;
    setTraceLoading(true);
    setTraceError(null);
    setTrace(null);
    setTraceOpen(true);
    try {
      const params = key.startsWith('arn:') ? { executionArn: key } : { applicationId: key };
      setTrace(await api.getAiPipelineTrace(params));
    } catch (cause) {
      setTraceError(cause instanceof Error ? cause.message : 'Không thể truy vết tác vụ AI.');
    } finally {
      setTraceLoading(false);
    }
  };

  const submitTrace = (event: FormEvent) => {
    event.preventDefault();
    void loadTrace(traceInput);
  };

  return (
    <div className="mon-page">
      <AdminPageHeader title="Giám sát AI Pipeline" subtitle="Theo dõi trạng thái hồ sơ, lượt chạy Step Functions và truy vết theo mã ứng tuyển hoặc execution ARN." breadcrumbs={['Quản trị', 'Giám sát hệ thống', 'AI Pipeline']} />
      <MonitoringToolbar range={range} onRangeChange={setRange} onRefresh={refresh} lastUpdated={summary?.cachedAt || lastUpdated} loading={loading} hideRefresh={embedded} />
      <StaleDataBanner stale={summary?.stale} cachedAt={summary?.cachedAt} warnings={summary?.warnings} />
      {loading && <AdminSkeleton variant="dashboard" label="Đang tải dữ liệu AI Pipeline" />}
      {!loading && error && <div className="mon-state mon-state-error" role="alert"><p>{error}</p><button type="button" className="mon-button" onClick={refresh}>Thử tải lại</button></div>}
      {!loading && !error && summary && <>
        <section className="mon-kpi-strip">
          <div><span>Tác vụ trong mẫu</span><strong>{summary.sampleSize.toLocaleString('vi-VN')}</strong><small>Hồ sơ lấy từ DynamoDB</small></div>
          <div><span>Đã hoàn tất</span><strong>{(summary.statuses.COMPLETED || 0).toLocaleString('vi-VN')}</strong><small>Trong tập dữ liệu lấy mẫu</small></div>
          <div><span>Cần rà soát thủ công</span><strong className={summary.statuses.NEEDS_MANUAL_REVIEW ? 'mon-value-warn' : ''}>{(summary.statuses.NEEDS_MANUAL_REVIEW || 0).toLocaleString('vi-VN')}</strong><small>Chờ rà soát thủ công</small></div>
          <div><span>Độ trễ trung bình</span><strong>{Math.round(summary.averageLatencyMs).toLocaleString('vi-VN')}<small> ms</small></strong><small>Trên hồ sơ được lấy mẫu</small></div>
        </section>
        <div className="mon-dashboard-grid">
          {summary.series.length === 0 ? <section className="mon-panel mon-panel-wide"><header className="mon-panel-header"><div><h2>Metric của AI Pipeline</h2><p>Custom metrics từ CvPortal/AiPipeline</p></div></header><div className="mon-empty">Chưa có custom metric trong khoảng thời gian này.</div></section> : <MetricTimeSeriesChart className="mon-panel-wide" series={summary.series} title="Metric của AI Pipeline" selectedId={selectedMetric} onSelect={setSelectedMetric} />}
          <section className="mon-panel">
            <header className="mon-panel-header"><div><h2>Trạng thái hồ sơ</h2><p>Số lượng trong mẫu DynamoDB</p></div></header>
            {Object.keys(summary.statuses).length === 0 ? <div className="mon-empty">Chưa có hồ sơ AI để tổng hợp.</div> : <>
              <div className="mon-status-distribution" role="img" aria-label={`Tổng trạng thái trong mẫu: ${Object.values(summary.statuses).reduce((total, count) => total + count, 0)} hồ sơ`}>
                {Object.entries(summary.statuses).filter(([, count]) => count > 0).map(([status, count]) => <span key={status} className={status.includes('FAILED') ? 'is-bad' : status.includes('MANUAL') ? 'is-warn' : 'is-good'} style={{ width: `${count / Math.max(1, Object.values(summary.statuses).reduce((total, value) => total + value, 0)) * 100}%` }} title={`${formatAiStatus(status)}: ${count}`} />)}
              </div>
              <div className="mon-metric-list">{Object.entries(summary.statuses).sort((a, b) => b[1] - a[1]).map(([status, count]) => <div key={status}><span>{formatAiStatus(status)}</span><strong>{count.toLocaleString('vi-VN')}</strong></div>)}</div>
            </>}
            <p className="mon-footnote">Tổng hợp hiện tại là mẫu tối đa 500 hồ sơ, không phải tổng toàn hệ thống.</p>
          </section>
        </div>
        <section className="mon-panel">
          <header className="mon-panel-header"><div><h2>Lượt chạy Step Functions</h2><p>Tối đa 50 lượt chạy gần nhất</p></div><label className="mon-control-label"><span>Trạng thái</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="">Tất cả</option><option value="RUNNING">Đang chạy</option><option value="SUCCEEDED">Thành công</option><option value="FAILED">Thất bại</option><option value="TIMED_OUT">Hết thời gian</option><option value="ABORTED">Đã hủy</option></select></label></header>
          {!data?.executions.length ? <div className="mon-empty">Không có lượt chạy phù hợp bộ lọc.</div> : <div className="mon-table-wrap"><table className="mon-table"><thead><tr><th>Mã lượt chạy</th><th>Trạng thái</th><th>Bắt đầu</th><th>Kết thúc</th><th /></tr></thead><tbody>{executionsPagination.paginatedItems.map((execution) => <tr key={execution.executionArn}><td><strong className="mon-id">{execution.name}</strong><small className="mon-cell-sub">{execution.executionArn}</small></td><td><span className={`mon-state-pill ${executionTone(execution.status)}`}>{formatExecutionStatus(execution.status)}</span></td><td>{execution.startDate ? new Date(execution.startDate).toLocaleString('vi-VN') : '—'}</td><td>{execution.stopDate ? new Date(execution.stopDate).toLocaleString('vi-VN') : 'Đang chạy'}</td><td><button className="mon-inline-button" type="button" onClick={() => { setTraceInput(execution.executionArn); void loadTrace(execution.executionArn); }}>Truy vết</button></td></tr>)}</tbody></table></div>}
          <TablePagination totalItems={executionsPagination.totalItems} currentPage={executionsPagination.page} pageSize={executionsPagination.pageSize} onPageChange={executionsPagination.setPage} onPageSizeChange={executionsPagination.setPageSize} itemLabel="lượt chạy" />
        </section>
      </>}
      <section className="mon-panel">
        <header className="mon-panel-header"><div><h2>Truy vết tác vụ</h2><p>Nhập applicationId hoặc execution ARN để xem các bước và lịch sử liên quan.</p></div></header>
        <form className="mon-trace-form" onSubmit={submitTrace}><input value={traceInput} onChange={(event) => setTraceInput(event.target.value)} placeholder="applicationId hoặc execution ARN" aria-label="Mã tác vụ cần truy vết" /><button className="mon-button is-primary" type="submit" disabled={traceLoading || !traceInput.trim()}>{traceLoading ? 'Đang truy vết' : 'Truy vết'}</button></form>
        {traceError && <p className="mon-inline-error" role="alert">{traceError}</p>}
      </section>
      <DetailDrawer open={traceOpen} title="Truy vết tác vụ AI" description={String(trace?.applicationId || traceInput || 'Thông tin các bước xử lý')} onClose={() => setTraceOpen(false)} width="wide">
        {traceLoading ? <div className="mon-empty">Đang tải dữ liệu truy vết...</div> : trace && <div className="mon-trace-result"><div className="mon-metric-list"><div><span>Mã ứng tuyển</span><strong>{String(trace.applicationId || '—')}</strong></div><div><span>Số bước lịch sử</span><strong>{Array.isArray(trace.timeline) ? trace.timeline.length : 0}</strong></div></div>{Array.isArray(trace.timeline) && trace.timeline.length > 0 ? <ol className="mon-timeline">{(trace.timeline as Array<Record<string, unknown>>).map((event, index) => <li key={String(event.id || index)}><strong>{formatStepEventType(event.type ? String(event.type) : undefined)}</strong><span>{event.timestamp ? new Date(String(event.timestamp)).toLocaleString('vi-VN') : '—'}</span>{event.error !== undefined && <small>{String((event.error as Record<string, unknown>).cause || (event.error as Record<string, unknown>).error || 'Lỗi không có mô tả')}</small>}</li>)}</ol> : <div className="mon-empty">Không có sự kiện trong lịch sử execution.</div>}</div>}
        {traceError && <div className="mon-inline-error" role="alert">{traceError}</div>}
      </DetailDrawer>
    </div>
  );
};
