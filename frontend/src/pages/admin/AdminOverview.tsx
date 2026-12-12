import React, { useCallback } from 'react';
import { Link } from 'react-router-dom';
import type { AdminOverviewData, MonitoringAlarm, Permission } from '../../types';
import { Can } from '../../components/common/Can';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import type { MonitoringRange } from '../../types';
import { formatAlarmName, formatAlarmState } from '../../utils/viLabels';
import { MonitoringToolbar } from '../../components/monitoring/MonitoringToolbar';
import { StaleDataBanner } from '../../components/monitoring/StaleDataBanner';
import { useMonitoringRange } from '../../components/monitoring/useMonitoringRange';
import { useMonitoringRequest } from '../../components/monitoring/useMonitoringRequest';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';
import { AdminSkeleton } from '../../components/admin/AdminSkeleton';


const number = new Intl.NumberFormat('vi-VN');
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
const rangeValues: MonitoringRange[] = ['1h', '6h', '24h', '7d', '30d'];

type OverviewAlarm = {
  alarmName: string;
  title?: string;
  stateValue: string;
  stateReason?: string;
  stateUpdatedTimestamp?: string;
};
type OverviewViewData = Omit<AdminOverviewData, 'alarms'> & { alarms: OverviewAlarm[] };

const DrilldownKpi: React.FC<{ to: string; permission: Permission; className?: string; children: React.ReactNode }> = ({ to, permission, className, children }) => (
  <Can permission={permission} fallback={<div className={`mon-kpi-tile ${className || ''}`}>{children}</div>}>
    <Link to={to} className={`mon-kpi-tile ${className || ''}`}>{children}</Link>
  </Can>
);

function stateClass(value?: string) {
  if (value === 'HEALTHY' || value === 'OK' || value === 'SUCCEEDED') return 'is-good';
  if (value === 'CRITICAL' || value === 'ALARM' || value === 'FAILED') return 'is-bad';
  return 'is-warn';
}

export const AdminOverview: React.FC = () => {
  const { range, setRange } = useMonitoringRange();
  const { hasPermission } = useAuth();
  const canReadMonitoring = hasPermission('monitoring:read');
  const canReadFinops = hasPermission('monitoring:finops_read');
  const request = useCallback<() => Promise<OverviewViewData>>(async () => {
    const [overview, alarmsRes] = await Promise.all([
      api.getAdminOverview(rangeValues.includes(range) ? range : '24h'),
      canReadMonitoring ? api.getMonitoringAlarms().catch(() => null) : Promise.resolve(null)
    ]);
    const finopsSummary = canReadFinops && overview.finops?.currentMonthUsd === undefined
      ? await api.getFinOpsSummary().catch(() => null)
      : null;
    const cloudWatchAlarms: OverviewAlarm[] = alarmsRes?.alarms?.length
      ? alarmsRes.alarms.map((alarm: MonitoringAlarm) => ({
          alarmName: alarm.AlarmName,
          title: alarm.runbook?.title,
          stateValue: alarm.StateValue,
          stateReason: alarm.StateReason,
          stateUpdatedTimestamp: alarm.StateUpdatedTimestamp
        }))
      : (overview.alarms || []).map((alarm) => ({ ...alarm }));
    const alarmPriority: Record<string, number> = { ALARM: 0, INSUFFICIENT_DATA: 1, OK: 2 };
    const alarms = cloudWatchAlarms.sort((a, b) => {
      const priorityDifference = (alarmPriority[a.stateValue] ?? 3) - (alarmPriority[b.stateValue] ?? 3);
      if (priorityDifference !== 0) return priorityDifference;
      return new Date(b.stateUpdatedTimestamp || 0).getTime() - new Date(a.stateUpdatedTimestamp || 0).getTime();
    });
    const activeAlarmCount = alarms.filter((alarm) => alarm.stateValue === 'ALARM').length;
    const hasDlqMessages = overview.queues.dlqVisible > 0;
    const systemStatus = activeAlarmCount > 0 && hasDlqMessages ? 'CRITICAL' : activeAlarmCount > 0 || hasDlqMessages ? 'DEGRADED' : 'HEALTHY';
    return {
      ...overview,
      finops: finopsSummary ? {
        ...overview.finops,
        currentMonthUsd: finopsSummary.currentMonthUsd,
        monthlyBudgetUsd: finopsSummary.monthlyBudgetUsd
      } : overview.finops,
      alarms,
      systemStatus
    };
  }, [range, canReadMonitoring, canReadFinops]);
  const { data, loading, error, lastUpdated, refresh } = useMonitoringRequest(request);
  const effectiveUpdated = data?.cachedAt || lastUpdated;

  return (
    <div className="mon-page">
      <AdminPageHeader title="Tổng quan vận hành" subtitle="Trạng thái CloudJob, hàng đợi, quy trình AI và cảnh báo AWS đang cần chú ý." breadcrumbs={['Quản trị', 'Tổng quan']} />
      <MonitoringToolbar range={range} onRangeChange={setRange} onRefresh={refresh} lastUpdated={data?.cachedAt || lastUpdated} loading={loading} />
      <StaleDataBanner stale={data?.stale} cachedAt={data?.cachedAt} warnings={data?.warnings} />

      {loading && <AdminSkeleton variant="dashboard" label="Đang tải dữ liệu tổng quan" />}
      {!loading && error && <div className="mon-state mon-state-error" role="alert"><p>{error}</p><button className="mon-button" type="button" onClick={refresh}>Thử tải lại</button></div>}
      {!loading && !error && data && <>
        <section className="mon-status-strip" aria-label="Tình trạng tổng thể">
          <div className={`mon-status-tile ${stateClass(data.systemStatus)}`}>
            <span className="mon-overline">Tình trạng hệ thống</span>
            <strong className={`mon-status-text ${stateClass(data.systemStatus)}`}>{data.systemStatus === 'HEALTHY' ? 'Hoạt động bình thường' : data.systemStatus === 'CRITICAL' ? 'Cần xử lý ngay' : 'Có dấu hiệu suy giảm'}</strong>
          </div>
          <div className={`mon-status-tile ${data.alarms.some((alarm) => alarm.stateValue === 'ALARM') ? 'is-bad' : 'is-good'}`}><span className="mon-overline">Cảnh báo CloudWatch</span><strong>{data.alarms.filter((alarm) => alarm.stateValue === 'ALARM').length} đang báo động</strong></div>
          <div className={`mon-status-tile ${data.queues.dlqVisible > 0 ? 'is-bad' : 'is-good'}`}><span className="mon-overline">Thông điệp DLQ</span><strong className={data.queues.dlqVisible > 0 ? 'mon-value-bad' : ''}>{number.format(data.queues.dlqVisible)}</strong></div>
          <div className="mon-status-tile is-neutral"><span className="mon-overline">Dữ liệu cập nhật</span><strong>{effectiveUpdated ? new Date(effectiveUpdated).toLocaleTimeString('vi-VN') : 'Chưa có dấu thời gian'}</strong></div>
        </section>

        <section className="mon-kpi-grid" aria-label="Chỉ số vận hành">
          <DrilldownKpi permission="monitoring:read" to="/admin/monitoring/infrastructure?tab=ai-pipeline" className="mon-kpi-tone-emerald"><span>Ứng tuyển</span><strong>{number.format(data.counts.totalApplications)}</strong><small>{number.format(data.counts.aiCompleted)} đã hoàn tất AI</small></DrilldownKpi>
          <DrilldownKpi permission="monitoring:read" to="/admin/monitoring/infrastructure?tab=ai-pipeline" className="mon-kpi-tone-amber"><span>Hồ sơ cần rà soát</span><strong className={data.counts.needsManualReview ? 'mon-value-warn' : ''}>{number.format(data.counts.needsManualReview)}</strong><small>Đang chờ quyết định thủ công</small></DrilldownKpi>
          <DrilldownKpi permission="monitoring:read" to="/admin/monitoring/infrastructure" className="mon-kpi-tone-sky"><span>CV đang chờ xử lý</span><strong>{number.format(data.queues.cvQueueVisible)}</strong><small>{number.format(data.queues.cvQueueInFlight)} đang được xử lý</small></DrilldownKpi>
          <Can permission="monitoring:finops_read" fallback={<div className="mon-kpi-tile mon-kpi-tone-teal"><span>Chi phí tháng này</span><strong>Chưa có dữ liệu</strong><small>Chi phí chưa được đồng bộ vào tổng quan</small></div>}><div className="mon-kpi-tile mon-kpi-tone-teal"><span>Chi phí tháng này</span><strong>{data.finops.currentMonthUsd === undefined ? 'Chưa có dữ liệu' : usd.format(data.finops.currentMonthUsd)}</strong><small>{data.finops.currentMonthUsd === undefined ? 'Chi phí chưa được đồng bộ vào tổng quan' : `Ngân sách ${usd.format(data.finops.monthlyBudgetUsd)}`}</small></div></Can>
        </section>

        <div className="mon-dashboard-grid">
          <section className="mon-panel mon-panel-full">
            <header className="mon-panel-header"><div><h2>Cảnh báo CloudWatch</h2><p>{data.alarms.length} alarm được theo dõi · cập nhật mới nhất</p></div><Can permission="monitoring:read"><Link className="mon-text-link" to="/admin/monitoring/infrastructure?tab=alerts">Mở cảnh báo</Link></Can></header>
            {data.alarms.length === 0 ? <div className="mon-empty">Chưa có CloudWatch Alarm trong phạm vi được cấu hình.</div> : <div className="mon-list">
              {data.alarms.slice(0, 6).map((alarm) => <div className="mon-list-row" key={alarm.alarmName}>
                <div className="mon-row-main"><strong>{alarm.title || formatAlarmName(alarm.alarmName)}</strong><small>{alarm.stateUpdatedTimestamp ? `${new Date(alarm.stateUpdatedTimestamp).toLocaleString('vi-VN')} · ` : ''}{alarm.stateReason || alarm.alarmName}</small></div>
                <span className={`mon-state-pill ${stateClass(alarm.stateValue)}`}>{formatAlarmState(alarm.stateValue)}</span>
              </div>)}
            </div>}
          </section>
          <section className="mon-panel mon-panel-six">
            <header className="mon-panel-header"><div><h2>Hàng đợi xử lý</h2><p>Độ sâu hiện tại theo SQS</p></div></header>
            <div className="mon-metric-list">
              <div><span>CV chờ xử lý</span><strong>{number.format(data.queues.cvQueueVisible)}</strong></div>
              <div><span>CV đang xử lý</span><strong>{number.format(data.queues.cvQueueInFlight)}</strong></div>
              <div><span>CV DLQ</span><strong className={data.queues.dlqVisible ? 'mon-value-bad' : ''}>{number.format(data.queues.dlqVisible)}</strong></div>
              <div><span>Thông báo DLQ</span><strong className={data.queues.notificationDlqVisible ? 'mon-value-warn' : ''}>{number.format(data.queues.notificationDlqVisible || 0)}</strong></div>
            </div>
          </section>
          <section className="mon-panel mon-panel-six">
            <header className="mon-panel-header"><div><h2>Chỉ số nghiệp vụ</h2><p>Tổng hợp từ hồ sơ hiện có</p></div></header>
            <div className="mon-metric-list">
              <div><span>Tin tuyển dụng đang mở</span><strong>{number.format(data.counts.openJobs)} / {number.format(data.counts.totalJobs)}</strong></div>
              <div><span>Doanh nghiệp</span><strong>{number.format(data.counts.totalCompanies)}</strong></div>
              <div><span>Hồ sơ rất phù hợp</span><strong>{number.format(data.counts.strongMatches)}</strong></div>
            </div>
          </section>
        </div>
      </>}
    </div>
  );
};
