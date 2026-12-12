import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../services/api';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';
import { AdminSkeleton } from '../../components/admin/AdminSkeleton';
import { MonitoringToolbar } from '../../components/monitoring/MonitoringToolbar';
import { MetricTimeSeriesChart } from '../../components/monitoring/MetricTimeSeriesChart';
import { StaleDataBanner } from '../../components/monitoring/StaleDataBanner';
import { formatMonitoringRange, formatMetricStatusCode } from '../../utils/viLabels';
import { useMonitoringRange } from '../../components/monitoring/useMonitoringRange';
import { useMonitoringRequest } from '../../components/monitoring/useMonitoringRequest';

const AlertsIncidentManager = lazy(() => import('./AlertsIncidentManager').then((module) => ({ default: module.AlertsIncidentManager })));
const AiPipelineMonitor = lazy(() => import('./AiPipelineMonitor').then((module) => ({ default: module.AiPipelineMonitor })));

const MONITORING_TABS = [
  { key: 'all', label: 'Tất cả' },
  { key: 'apigateway', label: 'API Gateway' },
  { key: 'lambda', label: 'Lambda' },
  { key: 'sqs', label: 'SQS' },
  { key: 'sfn', label: 'Step Functions' },
  { key: 'alerts', label: 'Cảnh báo và sự cố' },
  { key: 'ai-pipeline', label: 'AI Pipeline' }
] as const;

type MonitoringTabKey = (typeof MONITORING_TABS)[number]['key'];
type InfraServiceKey = Exclude<MonitoringTabKey, 'alerts' | 'ai-pipeline'>;
type RefreshState = { lastUpdated?: string; loading: boolean; refresh: () => void };

const InfrastructureMetricsView: React.FC<{ service: InfraServiceKey; serviceLabel: string; onRefreshStateChange?: (state: RefreshState) => void }> = ({ service, serviceLabel, onRefreshStateChange }) => {
  const { range, setRange } = useMonitoringRange();
  const [selectedMetric, setSelectedMetric] = useState('');
  const request = useCallback(() => api.getMonitoringInfrastructure({ range, service }), [range, service]);
  const { data, loading, error, lastUpdated, refresh } = useMonitoringRequest(request);
  useEffect(() => {
    onRefreshStateChange?.({ lastUpdated: data?.cachedAt || lastUpdated, loading, refresh });
  }, [data?.cachedAt, lastUpdated, loading, refresh, onRefreshStateChange]);

  const filteredSeries = useMemo(() => data?.series || [], [data?.series]);

  useEffect(() => {
    setSelectedMetric('');
  }, [service]);

  useEffect(() => {
    if (filteredSeries.length && !filteredSeries.some((item) => item.id === selectedMetric)) {
      setSelectedMetric(filteredSeries[Math.min(4, filteredSeries.length - 1)].id);
    }
  }, [filteredSeries, selectedMetric]);

  const selected = filteredSeries.find((item) => item.id === selectedMetric) || filteredSeries[0];
  const latest = selected?.values.slice().reverse().find((item) => item.value !== null)?.value;
  const pinnedSeries = filteredSeries.slice(0, 4);

  return <>
    <MonitoringToolbar range={range} onRangeChange={setRange} onRefresh={refresh} lastUpdated={data?.cachedAt || lastUpdated} loading={loading} hideRefresh />
    {data?.periodSeconds && <div className="mon-infra-controls">
      <span className="mon-filter-note">Độ phân giải {data.periodSeconds >= 3600 ? `${data.periodSeconds / 3600} giờ` : `${data.periodSeconds / 60} phút`}</span>
    </div>}
    <StaleDataBanner stale={data?.stale} cachedAt={data?.cachedAt} warnings={data?.warnings} />

    {loading && <AdminSkeleton variant="dashboard" label="Đang tải chỉ số hạ tầng" />}
    {!loading && error && <div className="mon-state-error" role="alert"><p>{error}</p><button className="mon-button" type="button" onClick={refresh}>Thử tải lại</button></div>}
    {!loading && !error && data && <>
      <section className="mon-kpi-strip mon-kpi-strip-3" aria-label="Tóm tắt chỉ số hạ tầng">
        <div><span>Chỉ số phù hợp</span><strong>{filteredSeries.length}</strong><small>{serviceLabel}</small></div>
        <div><span>Chỉ số đang xem</span><strong className="mon-kpi-label">{selected?.label || '—'}</strong><small>{formatMonitoringRange(range)} gần nhất</small></div>
        <div><span>Giá trị gần nhất</span><strong>{latest === undefined ? '—' : Number(latest).toLocaleString('vi-VN')}</strong><small>{formatMetricStatusCode(selected?.statusCode)}</small></div>
      </section>
      {filteredSeries.length === 0 ? <div className="mon-empty mon-panel">Chưa có dữ liệu chỉ số cho nhóm dịch vụ này.</div> : <>
        <section className="mon-panel">
          <header className="mon-panel-header"><div><h2>Chỉ số ưu tiên</h2><p>Tối đa bốn chỉ số để nhận biết xu hướng nhanh.</p></div></header>
          <div className="mon-metric-grid">
            {pinnedSeries.map((item) => <MetricTimeSeriesChart key={item.id} series={[item]} title={item.label} selectedId={item.id} className="mon-metric-card" height={220} />)}
          </div>
        </section>
        <section className="mon-panel">
          <header className="mon-panel-header"><div><h2>Khám phá chỉ số</h2><p>Chọn một chỉ số để xem toàn bộ chuỗi dữ liệu.</p></div></header>
          <label className="mon-control-label mon-metric-picker"><span>Chỉ số</span><select value={selected?.id || ''} onChange={(event) => setSelectedMetric(event.target.value)}>{filteredSeries.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
          {selected && <MetricTimeSeriesChart series={[selected]} title={selected.label} selectedId={selected.id} height={280} />}
        </section>
      </>}
    </>}
  </>;
};

export const InfrastructureMonitor: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const activeTab: MonitoringTabKey = MONITORING_TABS.some((tab) => tab.key === requestedTab)
    ? requestedTab as MonitoringTabKey
    : 'all';

  const handleTabChange = (nextTab: MonitoringTabKey) => {
    const next = new URLSearchParams(searchParams);
    if (nextTab === 'all') next.delete('tab');
    else next.set('tab', nextTab);
    setSearchParams(next, { replace: true });
  };

  const serviceLabel = MONITORING_TABS.find((tab) => tab.key === activeTab)?.label || 'Tất cả';
  const [refreshMeta, setRefreshMeta] = useState<{ lastUpdated?: string; loading: boolean }>({ loading: true });
  const refreshActionRef = useRef<(() => void) | null>(null);

  const handleRefreshStateChange = useCallback((state: RefreshState) => {
    refreshActionRef.current = state.refresh;
    setRefreshMeta((current) => current.lastUpdated === state.lastUpdated && current.loading === state.loading
      ? current
      : { lastUpdated: state.lastUpdated, loading: state.loading });
  }, []);

  useEffect(() => {
    refreshActionRef.current = null;
    setRefreshMeta({ loading: true });
  }, [activeTab]);

  return (
    <div className="mon-page">
      <AdminPageHeader title="Giám sát hạ tầng" subtitle="Theo dõi chỉ số vận hành AWS theo dịch vụ và khoảng thời gian." breadcrumbs={['Quản trị', 'Giám sát hệ thống', 'Hạ tầng AWS']} />
      <div className="mon-service-bar">
        <div className="mon-service-tabs" role="tablist" aria-label="Phân hệ giám sát và dịch vụ AWS">
          {MONITORING_TABS.map((tab) => <button key={tab.key} type="button" role="tab" aria-selected={activeTab === tab.key} onClick={() => handleTabChange(tab.key)}>{tab.label}</button>)}
        </div>
        <div className="mon-tabs-refresh">
          <span className="mon-last-updated">{refreshMeta.lastUpdated ? `Cập nhật ${new Date(refreshMeta.lastUpdated).toLocaleTimeString('vi-VN')}` : 'Chưa có dữ liệu mới'}</span>
          <button type="button" className="mon-button" onClick={() => refreshActionRef.current?.()} disabled={refreshMeta.loading}>{refreshMeta.loading ? 'Đang tải' : 'Làm mới'}</button>
        </div>
      </div>
      {activeTab === 'alerts' ? <Suspense fallback={<AdminSkeleton variant="dashboard" label="Đang tải cảnh báo và sự cố" />}><AlertsIncidentManager embedded onRefreshStateChange={handleRefreshStateChange} /></Suspense> :
        activeTab === 'ai-pipeline' ? <Suspense fallback={<AdminSkeleton variant="dashboard" label="Đang tải dữ liệu AI Pipeline" />}><AiPipelineMonitor embedded onRefreshStateChange={handleRefreshStateChange} /></Suspense> :
          <InfrastructureMetricsView key={activeTab} service={activeTab} serviceLabel={serviceLabel} onRefreshStateChange={handleRefreshStateChange} />}
    </div>
  );
};
