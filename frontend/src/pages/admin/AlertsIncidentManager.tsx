import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../services/api';
import type { MonitoringAlarm, MonitoringIncident } from '../../types';
import { formatAlarmName, formatAlarmState, formatSeverity, formatIncidentStatus, formatAlarmHistoryType } from '../../utils/viLabels';
import { useAuth } from '../../context/AuthContext';
import { ConfirmActionModal } from '../../components/monitoring/ConfirmActionModal';
import { StaleDataBanner } from '../../components/monitoring/StaleDataBanner';
import { useMonitoringRequest } from '../../components/monitoring/useMonitoringRequest';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';
import { DetailDrawer } from '../../components/admin/DetailDrawer';
import { AdminSkeleton } from '../../components/admin/AdminSkeleton';
import { TablePagination, useTablePagination } from '../../components/admin/TablePagination';

type AlertData = { alarms: MonitoringAlarm[]; incidents: MonitoringIncident[]; cachedAt?: string; stale?: boolean; warnings?: string[] };

interface AlertsIncidentManagerProps {
  embedded?: boolean;
  onRefreshStateChange?: (state: { lastUpdated?: string; loading: boolean; refresh: () => void }) => void;
}

function tone(state: string) {
  if (state === 'OK' || state === 'RESOLVED') return 'is-good';
  if (state === 'ALARM' || state === 'CRITICAL' || state === 'OPEN') return 'is-bad';
  return 'is-warn';
}

export const AlertsIncidentManager: React.FC<AlertsIncidentManagerProps> = ({ embedded = false, onRefreshStateChange }) => {
  const { hasPermission } = useAuth();
  const canManage = hasPermission('monitoring:incidents_manage');
  const request = useCallback(async (): Promise<AlertData> => {
    const [alarms, incidents] = await Promise.all([api.getMonitoringAlarms(), api.getMonitoringIncidents()]);
    return { alarms: alarms.alarms || [], incidents: incidents || [], cachedAt: alarms.cachedAt, stale: alarms.stale, warnings: alarms.warnings };
  }, []);
  const { data, loading, error, lastUpdated, refresh } = useMonitoringRequest(request);
  useEffect(() => {
    onRefreshStateChange?.({ lastUpdated: data?.cachedAt || lastUpdated, loading, refresh });
  }, [data?.cachedAt, lastUpdated, loading, refresh, onRefreshStateChange]);
  const [selectedAlarm, setSelectedAlarm] = useState<MonitoringAlarm | null>(null);
  const [alarmFilter, setAlarmFilter] = useState<'ALL' | 'ALARM' | 'INSUFFICIENT_DATA' | 'OK'>('ALL');
  const [alarmQuery, setAlarmQuery] = useState('');
  const [history, setHistory] = useState<Array<Record<string, unknown>>>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [action, setAction] = useState<{ incident: MonitoringIncident; status: 'ACKNOWLEDGED' | 'RESOLVED' } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const visibleAlarms = (data?.alarms || []).filter((alarm) => (alarmFilter === 'ALL' || alarm.StateValue === alarmFilter) && `${alarm.AlarmName} ${alarm.runbook?.title || ''}`.toLocaleLowerCase('vi-VN').includes(alarmQuery.trim().toLocaleLowerCase('vi-VN')));
  const alarmPagination = useTablePagination(visibleAlarms, 10, `${alarmFilter}|${alarmQuery}`);
  const incidentPagination = useTablePagination(data?.incidents || []);

  const showHistory = async (alarm: MonitoringAlarm) => {
    setSelectedAlarm(alarm);
    setHistoryLoading(true);
    setHistory([]);
    try {
      const result = await api.getMonitoringAlarmHistory(alarm.AlarmName);
      setHistory(result.history || []);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Không thể tải lịch sử alarm.');
    } finally {
      setHistoryLoading(false);
    }
  };

  const commitIncident = async ({ reason }: { reason: string }) => {
    if (!action) return;
    setActionError(null);
    try {
      await api.updateMonitoringIncident(action.incident.incidentId, { status: action.status, resolutionNote: reason });
      setAction(null);
      await refresh();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Không thể cập nhật sự cố.');
    }
  };

  return (
    <div className="mon-page">
      <AdminPageHeader title="Cảnh báo và sự cố" subtitle="CloudWatch Alarm, lịch sử chuyển trạng thái và quá trình xử lý sự cố." breadcrumbs={['Quản trị', 'Giám sát hệ thống', 'Cảnh báo và sự cố']} />
      {!embedded && <div className="mon-toolbar mon-toolbar-static"><span className="mon-last-updated">{data?.cachedAt || lastUpdated ? `Cập nhật ${new Date(data?.cachedAt || lastUpdated || '').toLocaleString('vi-VN')}` : 'Chưa có dữ liệu mới'}</span><button className="mon-button" type="button" onClick={refresh} disabled={loading}>{loading ? 'Đang tải' : 'Làm mới'}</button></div>}
      <StaleDataBanner stale={data?.stale} cachedAt={data?.cachedAt} warnings={data?.warnings} />
      {actionError && <div className="mon-inline-error" role="alert">{actionError}</div>}
      {loading && <AdminSkeleton variant="dashboard" label="Đang tải cảnh báo và sự cố" />}
      {!loading && error && <div className="mon-state mon-state-error" role="alert"><p>{error}</p><button className="mon-button" type="button" onClick={refresh}>Thử tải lại</button></div>}
      {!loading && !error && data && <>
        <section className="mon-kpi-strip mon-kpi-strip-3">
          <div><span>Alarm đang báo động</span><strong className={data.alarms.some((alarm) => alarm.StateValue === 'ALARM') ? 'mon-value-bad' : ''}>{data.alarms.filter((alarm) => alarm.StateValue === 'ALARM').length}</strong><small>Trong {data.alarms.length} alarm</small></div>
          <div><span>Sự cố đang mở</span><strong className={data.incidents.some((item) => item.status === 'OPEN') ? 'mon-value-bad' : ''}>{data.incidents.filter((item) => item.status === 'OPEN').length}</strong><small>Chưa được xác nhận</small></div>
          <div><span>Đã xác nhận</span><strong>{data.incidents.filter((item) => item.status === 'ACKNOWLEDGED').length}</strong><small>Đang được xử lý</small></div>
        </section>
        <section className="mon-panel">
          <header className="mon-panel-header mon-alerts-toolbar"><div><h2>Cảnh báo CloudWatch</h2><p>{visibleAlarms.length} / {data.alarms.length} alarm phù hợp · xem nguyên nhân và lịch sử</p></div><label className="mon-control-label mon-filter-search"><span>Tìm alarm</span><input value={alarmQuery} onChange={(event) => setAlarmQuery(event.target.value)} placeholder="Tên alarm hoặc runbook" /></label></header>
          <div className="mon-tabs" role="tablist" aria-label="Lọc trạng thái alarm">{([['ALL', 'Tất cả'], ['ALARM', 'Đang báo động'], ['INSUFFICIENT_DATA', 'Thiếu dữ liệu'], ['OK', 'Bình thường']] as const).map(([value, label]) => <button key={value} type="button" role="tab" aria-selected={alarmFilter === value} onClick={() => setAlarmFilter(value)}>{label}</button>)}</div>
          {visibleAlarms.length === 0 ? <div className="mon-empty">Không có alarm phù hợp với bộ lọc.</div> : <div className="mon-table-wrap"><table className="mon-table"><thead><tr><th>Tên alarm</th><th>Trạng thái</th><th>Mức độ</th><th>Lần thay đổi gần nhất</th><th /></tr></thead><tbody>
            {alarmPagination.paginatedItems.map((alarm) => <tr key={alarm.AlarmName}><td><strong>{alarm.runbook?.title || formatAlarmName(alarm.AlarmName)}</strong><small className="mon-cell-sub">{alarm.AlarmName}</small></td><td><span className={`mon-state-pill ${tone(alarm.StateValue)}`}>{formatAlarmState(alarm.StateValue)}</span></td><td>{formatSeverity(alarm.runbook?.severity || 'WARNING')}</td><td>{alarm.StateUpdatedTimestamp ? new Date(alarm.StateUpdatedTimestamp).toLocaleString('vi-VN') : '—'}</td><td><button type="button" className="mon-inline-button" onClick={() => void showHistory(alarm)}>Lịch sử</button></td></tr>)}
          </tbody></table></div>}
          <TablePagination totalItems={alarmPagination.totalItems} currentPage={alarmPagination.page} pageSize={alarmPagination.pageSize} onPageChange={alarmPagination.setPage} onPageSizeChange={alarmPagination.setPageSize} itemLabel="alarm" />
        </section>
        <section className="mon-panel">
          <header className="mon-panel-header"><div><h2>Sự cố đang theo dõi</h2><p>Trạng thái xử lý được lưu cùng nhật ký vận hành</p></div></header>
          {data.incidents.length === 0 ? <div className="mon-empty">Chưa có sự cố được ghi nhận.</div> : <div className="mon-table-wrap"><table className="mon-table"><thead><tr><th>Sự cố</th><th>Mức độ</th><th>Trạng thái</th><th>Ghi nhận lần đầu</th><th>Thao tác</th></tr></thead><tbody>
            {incidentPagination.paginatedItems.map((incident) => <tr key={incident.incidentId}><td><strong>{incident.title}</strong><small className="mon-cell-sub">{incident.stateReason || incident.alarmName || incident.incidentId}</small></td><td>{formatSeverity(incident.severity)}</td><td><span className={`mon-state-pill ${tone(incident.status)}`}>{formatIncidentStatus(incident.status)}</span></td><td>{incident.firstSeenAt ? new Date(incident.firstSeenAt).toLocaleString('vi-VN') : '—'}</td><td><div className="mon-row-actions">{canManage && incident.status === 'OPEN' && <button type="button" className="mon-inline-button" onClick={() => setAction({ incident, status: 'ACKNOWLEDGED' })}>Xác nhận</button>}{canManage && incident.status !== 'RESOLVED' && <button type="button" className="mon-inline-button" onClick={() => setAction({ incident, status: 'RESOLVED' })}>Đánh dấu đã xử lý</button>}</div></td></tr>)}
          </tbody></table></div>}
          <TablePagination totalItems={incidentPagination.totalItems} currentPage={incidentPagination.page} pageSize={incidentPagination.pageSize} onPageChange={incidentPagination.setPage} onPageSizeChange={incidentPagination.setPageSize} itemLabel="sự cố" />
        </section>
      </>}

      <DetailDrawer open={Boolean(selectedAlarm)} title="Lịch sử alarm" description={selectedAlarm?.AlarmName} onClose={() => setSelectedAlarm(null)} width="wide">
        {selectedAlarm && <div className="mon-drawer-details"><dl className="mon-detail-list"><div><dt>Trạng thái</dt><dd>{formatAlarmState(selectedAlarm.StateValue)}</dd></div><div><dt>Mức độ</dt><dd>{selectedAlarm.runbook?.severity || 'WARNING'}</dd></div><div><dt>Nguyên nhân gần nhất</dt><dd>{selectedAlarm.StateReason || 'Chưa có mô tả từ CloudWatch'}</dd></div></dl>{selectedAlarm.runbook?.title && <div className="mon-data-notice"><strong>{selectedAlarm.runbook.title}</strong><span>Tham khảo hướng dẫn vận hành của alarm này.</span></div>}</div>}
        {historyLoading ? <div className="mon-empty">Đang tải lịch sử...</div> : history.length === 0 ? <div className="mon-empty">Không có bản ghi chuyển trạng thái trong lịch sử.</div> : <div className="mon-history-list">{history.map((item, index) => <div key={String(item.HistoryItemId || index)}><strong>{formatAlarmHistoryType(item.HistoryItemType ? String(item.HistoryItemType) : undefined)}</strong><span>{item.Timestamp ? new Date(String(item.Timestamp)).toLocaleString('vi-VN') : '—'}</span><small>{String(item.HistoryData || '')}</small></div>)}</div>}
      </DetailDrawer>
      <ConfirmActionModal open={Boolean(action)} title={action?.status === 'RESOLVED' ? 'Đóng sự cố' : 'Xác nhận tiếp nhận sự cố'} description={action?.incident.title || ''} confirmLabel={action?.status === 'RESOLVED' ? 'Đóng sự cố' : 'Xác nhận tiếp nhận'} onCancel={() => setAction(null)} onConfirm={commitIncident} />
    </div>
  );
};
