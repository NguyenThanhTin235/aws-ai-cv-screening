import React, { useCallback, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ApiError, api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';
import { AdminSkeleton } from '../../components/admin/AdminSkeleton';
import { StaleDataBanner } from '../../components/monitoring/StaleDataBanner';
import { useMonitoringRequest } from '../../components/monitoring/useMonitoringRequest';
import { TablePagination, useTablePagination } from '../../components/admin/TablePagination';

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
const safeUsd = (value: number) => usd.format(Math.abs(value) < 0.005 ? 0 : value);

export const FinOpsMonitor: React.FC = () => {
  const { user } = useAuth();
  const isSuperAdmin = user?.platformRole === 'super_admin';
  const request = useCallback(() => api.getFinOpsSummary(), []);
  const { data, loading, error, lastUpdated, refresh, setData } = useMonitoringRequest(request);
  const [forceLoading, setForceLoading] = useState(false);
  const [forceError, setForceError] = useState<string | null>(null);
  const [showZeroServices, setShowZeroServices] = useState(false);

  const forceRefresh = async () => {
    setForceLoading(true);
    setForceError(null);
    try { setData(await api.getFinOpsSummary(true)); }
    catch (cause) {
      if (cause instanceof ApiError && cause.status === 429) setForceError(cause.message || 'Dữ liệu chi phí vừa được làm mới. Vui lòng chờ trước khi thử lại.');
      else setForceError(cause instanceof Error ? cause.message : 'Không thể làm mới dữ liệu Cost Explorer.');
    } finally { setForceLoading(false); }
  };

  const zeroServices = useMemo(() => data?.byService.filter((item) => Math.abs(item.amount) < 0.005) || [], [data?.byService]);
  const visibleServices = useMemo(() => showZeroServices ? data?.byService || [] : data?.byService.filter((item) => Math.abs(item.amount) >= 0.005) || [], [data?.byService, showZeroServices]);
  const servicesPagination = useTablePagination(visibleServices, 10, showZeroServices);
  const budgetRatio = data?.monthlyBudgetUsd ? (data.currentMonthUsd / data.monthlyBudgetUsd) * 100 : 0;
  const budgetTone = budgetRatio >= 100 ? 'is-over' : budgetRatio >= 80 ? 'is-near' : 'is-healthy';
  const spendProgress = `${Math.max(0, Math.min(100, budgetRatio))}%`;

  return (
    <div className="mon-page">
      <AdminPageHeader title="Chi phí AWS FinOps" subtitle="Chi phí hiện tại, ngân sách, xu hướng theo dịch vụ và ước tính AI Pipeline." breadcrumbs={['Quản trị', 'Giám sát hệ thống', 'Chi phí FinOps']} actions={<>
        <span className="mon-last-updated">{data?.cachedAt || lastUpdated ? `Cập nhật ${new Date(data?.cachedAt || lastUpdated || '').toLocaleString('vi-VN')}` : 'Chưa có dữ liệu mới'}</span>
        <button type="button" className="mon-button" onClick={refresh} disabled={loading}>{loading ? 'Đang tải' : 'Làm mới'}</button>
        {isSuperAdmin && <button type="button" className="mon-button is-primary" onClick={() => void forceRefresh()} disabled={forceLoading}>{forceLoading ? 'Đang làm mới' : 'Làm mới từ Cost Explorer'}</button>}
      </>} />
      <StaleDataBanner stale={data?.stale} cachedAt={data?.cachedAt} warnings={data?.warnings} />
      {forceError && <div className="mon-inline-error" role="alert">{forceError}</div>}
      {loading && <AdminSkeleton variant="dashboard" label="Đang tải dữ liệu chi phí" />}
      {!loading && error && <div className="mon-state-error" role="alert"><p>{error}</p><button type="button" className="mon-button" onClick={refresh}>Thử tải lại</button></div>}
      {!loading && !error && data && <>
        <section className="mon-kpi-strip" aria-label="Tóm tắt chi phí AWS">
          <div><span>Chi phí tháng hiện tại</span><strong>{safeUsd(data.currentMonthUsd)}</strong><small>Cost Explorer · USD</small></div>
          <div><span>Dự báo cuối tháng</span><strong>{safeUsd(data.forecastMonthEndUsd)}</strong><small>Dự báo của AWS</small></div>
          <div><span>Ngân sách tháng</span><strong>{data.monthlyBudgetUsd ? safeUsd(data.monthlyBudgetUsd) : 'Chưa cấu hình'}</strong><small>{data.budgetName || 'AWS Budgets'}</small></div>
          <div><span>AI Pipeline, ước tính</span><strong>{safeUsd(data.aiPipeline.estimatedCostUsd)}</strong><small>{data.aiPipeline.scoringRuns.toLocaleString('vi-VN')} lượt · {data.aiPipeline.totalTokens.toLocaleString('vi-VN')} tokens</small></div>
        </section>
        <section className="mon-panel">
          <header className="mon-panel-header"><div><h2>Chi phí so với ngân sách</h2><p>{data.monthlyBudgetUsd ? `${safeUsd(data.currentMonthUsd)} đã dùng trên ${safeUsd(data.monthlyBudgetUsd)}` : 'Chưa có ngân sách tháng để so sánh'}</p></div><strong className={`mon-budget-ratio ${budgetTone}`}>{data.monthlyBudgetUsd ? `${budgetRatio.toFixed(1)}%` : '—'}</strong></header>
          <div className={`mon-budget-track ${budgetTone}`}><span style={{ width: spendProgress }} /></div>
          <div className="mon-budget-ends"><span>Chi phí thực tế {safeUsd(data.currentMonthUsd)}</span><span>Ngân sách {data.monthlyBudgetUsd ? safeUsd(data.monthlyBudgetUsd) : 'chưa cấu hình'}</span></div>
        </section>
        <div className="mon-dashboard-grid">
          <section className="mon-panel mon-panel-wide">
            <header className="mon-panel-header"><div><h2>Xu hướng chi phí theo ngày</h2><p>Tháng hiện tại · USD</p></div></header>
            {data.daily.length === 0 ? <div className="mon-empty">Cost Explorer chưa trả về chi phí theo ngày.</div> : <div className="mon-finops-chart"><ResponsiveContainer width="100%" height={300} minWidth={0}><BarChart data={data.daily} margin={{ top: 8, right: 14, left: 8, bottom: 8 }}><CartesianGrid vertical={false} stroke="var(--mon-rule)" /><XAxis dataKey="date" tickFormatter={(value) => String(value).slice(5)} minTickGap={20} tick={{ fontSize: 11, fill: 'var(--mon-muted)' }} axisLine={false} tickLine={false} /><YAxis tickFormatter={(value) => safeUsd(Number(value))} tick={{ fontSize: 11, fill: 'var(--mon-muted)' }} axisLine={false} tickLine={false} /><Tooltip labelFormatter={(value) => String(value)} formatter={(value) => [safeUsd(Number(value)), 'Chi phí']} contentStyle={{ borderRadius: 8, borderColor: 'var(--mon-rule)', background: 'var(--mon-panel)' }} /><Bar dataKey="total" fill="var(--mon-accent)" maxBarSize={24} radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div>}
          </section>
          <section className="mon-panel">
            <header className="mon-panel-header"><div><h2>Chi phí AI Pipeline</h2><p>Ước tính từ token usage đã lưu</p></div></header>
            <div className="mon-metric-list"><div><span>Tokens đầu vào</span><strong>{data.aiPipeline.inputTokens.toLocaleString('vi-VN')}</strong></div><div><span>Tokens đầu ra</span><strong>{data.aiPipeline.outputTokens.toLocaleString('vi-VN')}</strong></div><div><span>Lượt chấm điểm</span><strong>{data.aiPipeline.scoringRuns.toLocaleString('vi-VN')}</strong></div><div><span>Chi phí ước tính</span><strong>{safeUsd(data.aiPipeline.estimatedCostUsd)}</strong></div></div>
            <p className="mon-footnote">Đơn giá ước tính không thay thế số liệu hóa đơn AWS.</p>
          </section>
        </div>
        <section className="mon-panel">
          <header className="mon-panel-header"><div><h2>Chi phí theo dịch vụ AWS</h2><p>{visibleServices.length} / {data.byService.length} dịch vụ đang hiển thị</p></div>{zeroServices.length > 0 && <button type="button" className="mon-button" aria-pressed={showZeroServices} onClick={() => setShowZeroServices((previous) => !previous)}>{showZeroServices ? 'Ẩn dịch vụ $0' : `Hiện dịch vụ $0 (${zeroServices.length})`}</button>}</header>
          {visibleServices.length === 0 ? <div className="mon-empty">Chưa có dịch vụ AWS phát sinh chi phí trong khoảng hiện tại.</div> : <><div className="mon-table-wrap"><table className="mon-table"><thead><tr><th>Dịch vụ</th><th className="mon-number-cell">Chi phí tháng</th><th className="mon-number-cell">Tỷ trọng</th></tr></thead><tbody>{servicesPagination.paginatedItems.map((item) => <tr key={item.service}><td><strong>{item.service}</strong></td><td className="mon-number-cell">{safeUsd(item.amount)}</td><td className="mon-number-cell">{data.currentMonthUsd ? `${(item.amount / data.currentMonthUsd * 100).toFixed(1)}%` : '—'}</td></tr>)}</tbody></table></div><TablePagination totalItems={servicesPagination.totalItems} currentPage={servicesPagination.page} pageSize={servicesPagination.pageSize} onPageChange={servicesPagination.setPage} onPageSizeChange={servicesPagination.setPageSize} itemLabel="dịch vụ" /></>}
        </section>
        <div className="mon-dashboard-grid">
          <section className="mon-panel"><header className="mon-panel-header"><div><h2>Bất thường chi phí</h2><p>Bất thường do AWS phát hiện</p></div></header>{data.anomalies.length === 0 ? <div className="mon-empty">Không có dữ liệu bất thường được trả về.</div> : <div className="mon-list">{data.anomalies.map((item, index) => <div className="mon-list-row" key={String(item.AnomalyId || index)}><div className="mon-row-main"><strong>{String(item.DimensionValue || item.AnomalyId || 'Bất thường chi phí')}</strong><small>{String(item.AnomalyStartDate || item.AnomalyEndDate || '')}</small></div><span className="mon-state-pill is-warn">{safeUsd(Number((item.Impact as Record<string, unknown> | undefined)?.MaxImpact || 0))}</span></div>)}</div>}</section>
          <section className="mon-panel"><header className="mon-panel-header"><div><h2>AWS Budgets</h2><p>Ngân sách được cấu hình trong tài khoản</p></div></header>{data.budgets.length === 0 ? <div className="mon-empty">Chưa có AWS Budget hoặc quyền đọc chưa được cấp.</div> : <div className="mon-list">{data.budgets.map((budget, index) => <div className="mon-list-row" key={String(budget.name || index)}><div className="mon-row-main"><strong>{String(budget.name || 'Ngân sách')}</strong><small>{String(budget.timeUnit || '')}</small></div><span>{budget.limit ? safeUsd(Number(budget.limit)) : '—'}</span></div>)}</div>}</section>
        </div>
      </>}
    </div>
  );
};
