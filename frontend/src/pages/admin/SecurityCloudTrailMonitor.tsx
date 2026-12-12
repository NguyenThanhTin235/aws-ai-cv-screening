import React, { FormEvent, useCallback, useState } from 'react';
import { api } from '../../services/api';
import type { CloudTrailMonitorEvent } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { StaleDataBanner } from '../../components/monitoring/StaleDataBanner';
import { useMonitoringRequest } from '../../components/monitoring/useMonitoringRequest';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';
import { DetailDrawer } from '../../components/admin/DetailDrawer';
import { AdminSkeleton } from '../../components/admin/AdminSkeleton';
import { TablePagination, useTablePagination } from '../../components/admin/TablePagination';

type Filters = { startTime: string; endTime: string; filterType: string; filterValue: string; nextToken?: string };
function dateInput(date: Date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

export const SecurityCloudTrailMonitor: React.FC = () => {
  const { hasPermission } = useAuth();
  const canReadAudit = hasPermission('audit:read');
  const [filterType, setFilterType] = useState('eventName');
  const [filterValue, setFilterValue] = useState('');
  const [startTime, setStartTime] = useState(() => dateInput(new Date(Date.now() - 24 * 60 * 60 * 1000)));
  const [endTime, setEndTime] = useState(() => dateInput(new Date()));
  const [filters, setFilters] = useState<Filters>({ startTime: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(), endTime: new Date().toISOString(), filterType: 'eventName', filterValue: '' });
  const [tab, setTab] = useState<'cloudtrail' | 'audit'>('cloudtrail');
  const [selected, setSelected] = useState<CloudTrailMonitorEvent | null>(null);
  const [sensitiveOnly, setSensitiveOnly] = useState(false);
  const [copyNotice, setCopyNotice] = useState<string | null>(null);
  const request = useCallback(() => api.getCloudTrailEvents(filters), [filters]);
  const { data, loading, error, lastUpdated, refresh } = useMonitoringRequest(request);
  const visibleEvents = (data?.events || []).filter((event) => !sensitiveOnly || event.isSensitive);
  const eventsPagination = useTablePagination(visibleEvents, 10, `${filters.startTime}|${filters.endTime}|${filters.filterType}|${filters.filterValue}|${filters.nextToken || ''}|${sensitiveOnly}`);
  const [audit, setAudit] = useState<Array<Record<string, unknown>>>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const auditPagination = useTablePagination(audit, 10, tab);

  const copyEventDetail = async () => {
    if (!selected) return;
    try { await navigator.clipboard.writeText(JSON.stringify(selected.detail, null, 2)); setCopyNotice('Đã sao chép dữ liệu sự kiện.'); }
    catch { setCopyNotice('Trình duyệt không cho phép sao chép dữ liệu.'); }
  };

  const applyFilters = (event: FormEvent) => {
    event.preventDefault();
    setFilters({ startTime: new Date(startTime).toISOString(), endTime: new Date(endTime).toISOString(), filterType, filterValue: filterValue.trim() });
  };

  const showAudit = async () => {
    setTab('audit');
    setAuditLoading(true);
    setAuditError(null);
    try { setAudit(await api.getMonitoringOpsAudit()); }
    catch (cause) { setAuditError(cause instanceof Error ? cause.message : 'Không thể tải Ops Audit.'); }
    finally { setAuditLoading(false); }
  };

  const nextPage = () => setFilters((previous) => ({ ...previous, nextToken: data?.nextToken || undefined }));

  return (
    <div className="mon-page">
      <AdminPageHeader title="Bảo mật và kiểm toán" subtitle="Tìm kiếm sự kiện quản trị AWS qua CloudTrail; dữ liệu nhạy cảm được lọc trước khi hiển thị." breadcrumbs={['Quản trị', 'Giám sát hệ thống', 'Bảo mật CloudTrail']} />
      <div className="mon-tabs" role="tablist" aria-label="Nguồn nhật ký">
        <button type="button" role="tab" aria-selected={tab === 'cloudtrail'} onClick={() => setTab('cloudtrail')}>CloudTrail</button>
        {canReadAudit && <button type="button" role="tab" aria-selected={tab === 'audit'} onClick={() => void showAudit()}>Ops Audit</button>}
      </div>
      {tab === 'cloudtrail' && <>
        <form className="mon-filter-form" onSubmit={applyFilters}>
          <label className="mon-control-label"><span>Từ thời điểm</span><input type="datetime-local" value={startTime} onChange={(event) => setStartTime(event.target.value)} /></label>
          <label className="mon-control-label"><span>Đến thời điểm</span><input type="datetime-local" value={endTime} onChange={(event) => setEndTime(event.target.value)} /></label>
          <label className="mon-control-label"><span>Loại lọc</span><select value={filterType} onChange={(event) => setFilterType(event.target.value)}><option value="eventName">Tên sự kiện</option><option value="username">Người thực hiện</option><option value="resourceName">Tài nguyên</option></select></label>
           <label className="mon-control-label mon-filter-search"><span>Giá trị lọc</span><input value={filterValue} onChange={(event) => setFilterValue(event.target.value)} placeholder="Không bắt buộc" /></label>
          <label className="mon-sensitive-filter"><input type="checkbox" checked={sensitiveOnly} onChange={(event) => setSensitiveOnly(event.target.checked)} /><span>Chỉ sự kiện nhạy cảm</span></label>
          <button className="mon-button is-primary" type="submit">Áp dụng bộ lọc</button>
        </form>
        <div className="mon-toolbar mon-toolbar-static"><span className="mon-last-updated">{data?.cachedAt || lastUpdated ? `Cập nhật ${new Date(data?.cachedAt || lastUpdated || '').toLocaleTimeString('vi-VN')}` : 'Chưa có dữ liệu mới'}</span><button type="button" className="mon-button" onClick={refresh} disabled={loading}>{loading ? 'Đang tải' : 'Làm mới'}</button></div>
        <StaleDataBanner stale={data?.stale} cachedAt={data?.cachedAt} />
        {loading && <AdminSkeleton variant="table" rows={8} label="Đang tải sự kiện CloudTrail" />}
        {!loading && error && <div className="mon-state mon-state-error" role="alert"><p>{error}</p><button type="button" className="mon-button" onClick={refresh}>Thử tải lại</button></div>}
        {!loading && !error && data && <section className="mon-panel">
          <header className="mon-panel-header"><div><h2>Sự kiện AWS</h2><p>{visibleEvents.length} sự kiện hiển thị · cửa sổ tìm kiếm tối đa 90 ngày</p></div></header>
          {visibleEvents.length === 0 ? <div className="mon-empty">Không có sự kiện phù hợp với bộ lọc.</div> : <div className="mon-table-wrap"><table className="mon-table"><thead><tr><th>Thời gian</th><th>Sự kiện</th><th>Người thực hiện</th><th>Nguồn</th><th>Tài nguyên</th><th /></tr></thead><tbody>{eventsPagination.paginatedItems.map((item) => <tr key={item.eventId}><td>{item.eventTime ? new Date(item.eventTime).toLocaleString('vi-VN') : '—'}</td><td><strong>{item.eventName || '—'}</strong>{item.isSensitive && <span className="mon-state-pill is-bad mon-sensitive-pill">Nhạy cảm</span>}{item.errorCode && <small className="mon-cell-sub">{item.errorCode}</small>}</td><td>{item.username || '—'}<small className="mon-cell-sub">{item.sourceIpAddress || ''}</small></td><td>{item.eventSource || '—'}</td><td>{item.resources?.map((resource) => resource.ResourceName).filter(Boolean).join(', ') || '—'}</td><td><button className="mon-inline-button" type="button" onClick={() => setSelected(item)}>Chi tiết</button></td></tr>)}</tbody></table></div>}
          <TablePagination totalItems={eventsPagination.totalItems} currentPage={eventsPagination.page} pageSize={eventsPagination.pageSize} onPageChange={eventsPagination.setPage} onPageSizeChange={eventsPagination.setPageSize} itemLabel="sự kiện" extraActions={data.nextToken ? <button type="button" className="mon-button" onClick={nextPage} disabled={loading}>Tải lô tiếp theo</button> : undefined} />
        </section>}
      </>}
      {tab === 'audit' && <section className="mon-panel"><header className="mon-panel-header"><div><h2>Ops Audit</h2><p>Lịch sử thao tác quản trị DLQ và xử lý sự cố</p></div><button type="button" className="mon-button" onClick={() => void showAudit()} disabled={auditLoading}>{auditLoading ? 'Đang tải' : 'Làm mới'}</button></header>{auditError && <div className="mon-inline-error" role="alert">{auditError}</div>}{auditLoading ? <div className="mon-empty">Đang tải nhật ký...</div> : audit.length === 0 ? <div className="mon-empty">Chưa có bản ghi Ops Audit.</div> : <div className="mon-table-wrap"><table className="mon-table"><thead><tr><th>Thời gian</th><th>Thao tác</th><th>Người thực hiện</th><th>Đối tượng</th><th>Lý do</th><th>Kết quả</th></tr></thead><tbody>{auditPagination.paginatedItems.map((item, index) => <tr key={String(item.auditId || index)}><td>{item.timestamp ? new Date(String(item.timestamp)).toLocaleString('vi-VN') : '—'}</td><td>{String(item.action || '—')}</td><td>{String(item.actorEmail || item.actorId || '—')}</td><td>{String(item.target || '—')}</td><td>{String(item.reason || '—')}</td><td>{String(item.result || '—')}</td></tr>)}</tbody></table></div>}<TablePagination totalItems={auditPagination.totalItems} currentPage={auditPagination.page} pageSize={auditPagination.pageSize} onPageChange={auditPagination.setPage} onPageSizeChange={auditPagination.setPageSize} itemLabel="bản ghi" /></section>}
      <DetailDrawer open={Boolean(selected)} title="Chi tiết sự kiện CloudTrail" description={selected ? `${selected.eventName || 'Sự kiện'} · ${selected.eventId}` : undefined} onClose={() => { setSelected(null); setCopyNotice(null); }} width="wide">
        {selected && <>
          <dl className="mon-detail-list"><div><dt>Người thực hiện</dt><dd>{selected.username || '—'}</dd></div><div><dt>IP nguồn</dt><dd>{selected.sourceIpAddress || '—'}</dd></div><div><dt>Nguồn sự kiện</dt><dd>{selected.eventSource || '—'}</dd></div><div><dt>Thời điểm</dt><dd>{selected.eventTime ? new Date(selected.eventTime).toLocaleString('vi-VN') : '—'}</dd></div><div><dt>Tài nguyên</dt><dd>{selected.resources?.map((resource) => resource.ResourceName).filter(Boolean).join(', ') || '—'}</dd></div></dl>
          <div className="mon-drawer-json-header"><h3>Dữ liệu sự kiện</h3><button type="button" className="mon-button" onClick={() => void copyEventDetail()}>Sao chép JSON</button></div>
          {copyNotice && <p className="mon-filter-note" role="status">{copyNotice}</p>}
          <pre className="mon-json">{JSON.stringify(selected.detail, null, 2)}</pre>
        </>}
      </DetailDrawer>
    </div>
  );
};
