import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import type { AdminOverviewData, HealthStatus } from '../../types';
import {
  formatAlarmName,
  formatAlarmState,
  formatExecutionStatus
} from '../../utils/viLabels';

type TimeRange = 'today' | '7d' | '30d';

export const AdminOverview: React.FC = () => {
  const { user } = useAuth();
  const [health, setHealth] = useState<HealthStatus>({ status: 'CHECKING' });
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [timeRange, setTimeRange] = useState<TimeRange>('7d');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [h, ov] = await Promise.all([api.checkHealth(), api.getAdminOverview()]);
      setHealth(h);
      setOverview(ov);
    } catch (err: any) {
      setError(err?.message || 'Không thể tải dữ liệu tổng quan hệ thống.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const nowMs = Date.now();
  const rangeMs =
    timeRange === 'today' ? 24 * 3600 * 1000 : timeRange === '7d' ? 7 * 24 * 3600 * 1000 : 30 * 24 * 3600 * 1000;

  const filteredExecutions = (overview?.recentExecutions || []).filter((ex) => {
    if (!ex.startDate) return true;
    return nowMs - new Date(ex.startDate).getTime() <= rangeMs;
  });

  const totalApps = overview?.counts.totalApplications || 0;
  const aiCompletedPct = totalApps > 0 ? Math.round(((overview?.counts.aiCompleted || 0) / totalApps) * 100) : 0;
  const strongMatchPct = totalApps > 0 ? Math.round(((overview?.counts.strongMatches || 0) / totalApps) * 100) : 0;
  const manualReviewPct = totalApps > 0 ? Math.round(((overview?.counts.needsManualReview || 0) / totalApps) * 100) : 0;

  return (
    <div>
      <div className="ad-topbar">
        <div>
          <h1 className="ad-title">Tổng quan hệ thống</h1>
          <p className="ad-subtitle">
            Quản trị viên: {user?.email} · Giám sát vận hành hạ tầng đám mây (us-east-1)
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <div className="ad-segmented" role="group" aria-label="Khoảng thời gian">
            <button
              type="button"
              className={`ad-seg-btn ${timeRange === 'today' ? 'active' : ''}`}
              onClick={() => setTimeRange('today')}
            >
              Hôm nay
            </button>
            <button
              type="button"
              className={`ad-seg-btn ${timeRange === '7d' ? 'active' : ''}`}
              onClick={() => setTimeRange('7d')}
            >
              7 ngày qua
            </button>
            <button
              type="button"
              className={`ad-seg-btn ${timeRange === '30d' ? 'active' : ''}`}
              onClick={() => setTimeRange('30d')}
            >
              30 ngày qua
            </button>
          </div>
          <button type="button" className="ad-btn" onClick={loadData}>
            Làm mới
          </button>
        </div>
      </div>

      {loading && <div className="ad-card">Đang tải chỉ số vận hành hệ thống...</div>}
      {!loading && error && <div className="ad-card" style={{ color: '#b42318' }}>{error}</div>}

      {!loading && !error && overview && (
        <>
          <div className="ad-stats-grid">
            <div className="ad-card-hero">
              <div className="ad-hero-label">Hồ sơ AI đã chấm điểm</div>
              <div className="ad-hero-value">
                {overview.counts.aiCompleted} / {overview.counts.totalApplications}
              </div>
              <div className="ad-hero-divider" />
              <div className="ad-hero-sub">
                Rất phù hợp: {overview.counts.strongMatches} · Cần chấm thủ công: {overview.counts.needsManualReview}
              </div>
            </div>

            <div className="ad-card">
              <div className="ad-stat-label">Tin tuyển dụng (Đang mở / Tổng)</div>
              <div className="ad-stat-value">
                {overview.counts.openJobs} / {overview.counts.totalJobs}
              </div>
              <div className="ad-stat-sub">Đang tạm khóa: {overview.counts.suspendedJobs}</div>
            </div>

            <div className="ad-card">
              <div className="ad-stat-label">Hàng đợi xử lý và lỗi</div>
              <div
                className="ad-stat-value"
                style={{ color: overview.queues.dlqVisible > 0 ? '#b42318' : 'var(--color-primary)' }}
              >
                {overview.queues.dlqVisible} thông điệp lỗi
              </div>
              <div className="ad-stat-sub">Đang chờ xử lý: {overview.queues.cvQueueVisible}</div>
            </div>

            <div className="ad-card">
              <div className="ad-stat-label">Yêu cầu xóa dữ liệu chờ duyệt</div>
              <div
                className="ad-stat-value"
                style={{ color: overview.counts.pendingDsrRequests > 0 ? '#92400e' : 'var(--color-primary)' }}
              >
                {overview.counts.pendingDsrRequests}
              </div>
              <div className="ad-stat-sub">Doanh nghiệp: {overview.counts.totalCompanies}</div>
            </div>
          </div>

          <div className="ad-card" style={{ marginBottom: '22px' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
              <h2 style={{ fontSize: 'calc(1rem * var(--heading-scale, 1))', fontWeight: 700, margin: 0 }}>
                Phân bố hồ sơ AI và Tình trạng dịch vụ
              </h2>
              <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', fontSize: '0.8125rem' }}>
                <span style={{ fontWeight: 700, color: health.status === 'UP' ? 'var(--color-primary)' : '#b42318' }}>
                  Cổng API: {health.status === 'UP' ? 'Hoạt động bình thường (200)' : 'Đang kiểm tra'} ({health.latencyMs ?? 0}ms)
                </span>
                <span style={{ color: '#475569' }}>
                  Ngân sách vận hành: ${overview.finops.monthlyBudgetUsd.toFixed(2)}/tháng · Tiết kiệm chi phí mạng: ${overview.finops.networkSavingsMonthlyUsd.toFixed(2)}/tháng
                </span>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '6px' }}>
                  <span>Tỷ lệ hoàn tất chấm điểm AI</span>
                  <strong>{aiCompletedPct}%</strong>
                </div>
                <div className="ad-bar-track">
                  <div className="ad-bar-fill" style={{ width: `${aiCompletedPct}%` }} />
                </div>
              </div>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '6px' }}>
                  <span>Tỷ lệ rất phù hợp</span>
                  <strong>{strongMatchPct}%</strong>
                </div>
                <div className="ad-bar-track">
                  <div className="ad-bar-fill" style={{ width: `${strongMatchPct}%`, backgroundColor: 'var(--color-primary)' }} />
                </div>
              </div>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '6px' }}>
                  <span>Tỷ lệ cần chấm thủ công</span>
                  <strong>{manualReviewPct}%</strong>
                </div>
                <div className="ad-bar-track">
                  <div className="ad-bar-fill" style={{ width: `${manualReviewPct}%`, backgroundColor: '#d97706' }} />
                </div>
              </div>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '20px' }}>
            <div className="ad-card">
              <h2 style={{ fontSize: '16px', fontWeight: 700, margin: '0 0 12px 0' }}>
                Cảnh báo hệ thống (CloudWatch)
              </h2>
              {overview.alarms.length === 0 ? (
                <p style={{ fontSize: '13px', color: '#64748b' }}>Chưa có dữ liệu cảnh báo.</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {overview.alarms.map((al) => (
                    <div
                      key={al.alarmName}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '10px 12px',
                        backgroundColor: '#f8fafc',
                        borderRadius: '8px',
                        border: '1px solid #e2e8f0'
                      }}
                    >
                      <span style={{ fontSize: '13px', fontWeight: 600 }}>{formatAlarmName(al.alarmName)}</span>
                      <span
                        className={`ad-badge ${
                          al.stateValue === 'OK'
                            ? 'ad-badge-ok'
                            : al.stateValue === 'ALARM'
                            ? 'ad-badge-danger'
                            : 'ad-badge-warn'
                        }`}
                      >
                        {formatAlarmState(al.stateValue)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="ad-card">
              <h2 style={{ fontSize: '16px', fontWeight: 700, margin: '0 0 12px 0' }}>
                Lượt chạy quy trình tự động ({filteredExecutions.length})
              </h2>
              {filteredExecutions.length === 0 ? (
                <p style={{ fontSize: '13px', color: '#64748b' }}>Không có lượt chạy nào trong khoảng thời gian đã chọn.</p>
              ) : (
                <div className="ad-table-wrap" style={{ border: 'none' }}>
                  <table className="ad-table">
                    <thead>
                      <tr>
                        <th>Mã lượt chạy</th>
                        <th>Trạng thái</th>
                        <th>Thời điểm</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredExecutions.slice(0, 6).map((ex) => (
                        <tr key={ex.name}>
                          <td style={{ fontFamily: 'monospace', fontSize: '12px' }}>{ex.name.slice(0, 14)}...</td>
                          <td>
                            <span
                              className={`ad-badge ${
                                ex.status === 'SUCCEEDED'
                                  ? 'ad-badge-ok'
                                  : ex.status === 'FAILED'
                                  ? 'ad-badge-danger'
                                  : 'ad-badge-warn'
                              }`}
                            >
                              {formatExecutionStatus(ex.status)}
                            </span>
                          </td>
                          <td style={{ fontSize: '12px' }}>
                            {ex.startDate ? new Date(ex.startDate).toLocaleString('vi-VN') : '-'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
