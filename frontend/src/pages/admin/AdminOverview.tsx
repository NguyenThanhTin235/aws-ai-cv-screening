import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import type { AdminOverviewData, HealthStatus } from '../../types';

export const AdminOverview: React.FC = () => {
  const { user } = useAuth();
  const [health, setHealth] = useState<HealthStatus>({ status: 'CHECKING' });
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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

  return (
    <div>
      <div className="ad-card" style={{ marginBottom: '20px' }}>
        <div className="ad-header" style={{ marginBottom: '12px' }}>
          <div>
            <h1 className="ad-title">Bảng điều khiển Quản trị Hệ thống</h1>
            <p className="ad-subtitle">
              Quản trị viên: {user?.email} · Hạ tầng AWS Pure Serverless v12.0 (us-east-1)
            </p>
          </div>
          <button type="button" className="ad-btn" onClick={loadData}>
            Làm mới số liệu
          </button>
        </div>

        <div
          style={{
            padding: '14px 16px',
            borderRadius: '8px',
            backgroundColor: '#f8fafc',
            border: '1px solid #e2e8f0',
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            gap: '12px'
          }}
        >
          <div>
            <div style={{ fontSize: '12px', fontWeight: 700, color: '#64748b' }}>
              TRẠNG THÁI API GATEWAY &amp; LAMBDA
            </div>
            <div style={{ fontSize: '14px', fontWeight: 700, color: health.status === 'UP' ? '#095744' : '#dc2626', marginTop: '4px' }}>
              {health.status === 'UP' ? 'HOẠT ĐỘNG BÌNH THƯỜNG (200 OK)' : 'ĐANG KIỂM TRA...'} · Độ trễ: {health.latencyMs ?? 0}ms
            </div>
          </div>
          {overview && (
            <div style={{ fontSize: '13px', color: '#334155' }}>
              <div><strong>Ngân sách FinOps:</strong> ${overview.finops.monthlyBudgetUsd.toFixed(2)}/tháng</div>
              <div><strong>Tiết kiệm mạng Zero-VPC:</strong> ${overview.finops.networkSavingsMonthlyUsd.toFixed(2)}/tháng</div>
            </div>
          )}
        </div>
      </div>

      {loading && <div className="ad-card">Đang tải chỉ số vận hành từ DynamoDB, SQS, Step Functions và CloudWatch...</div>}
      {!loading && error && <div className="ad-card" style={{ color: '#dc2626' }}>{error}</div>}

      {!loading && !error && overview && (
        <>
          <div className="ad-stats-grid">
            <div className="ad-card">
              <div className="ad-stat-label">Tin tuyển dụng (Mở / Tổng)</div>
              <div className="ad-stat-value">{overview.counts.openJobs} / {overview.counts.totalJobs}</div>
              <div className="ad-stat-sub">Tạm khóa: {overview.counts.suspendedJobs}</div>
            </div>
            <div className="ad-card">
              <div className="ad-stat-label">Hồ sơ AI đã chấm</div>
              <div className="ad-stat-value">{overview.counts.aiCompleted} / {overview.counts.totalApplications}</div>
              <div className="ad-stat-sub">Strong Match: {overview.counts.strongMatches} · Manual Review: {overview.counts.needsManualReview}</div>
            </div>
            <div className="ad-card">
              <div className="ad-stat-label">Hàng đợi SQS / DLQ</div>
              <div className="ad-stat-value" style={{ color: overview.queues.dlqVisible > 0 ? '#dc2626' : '#095744' }}>
                {overview.queues.dlqVisible} DLQ
              </div>
              <div className="ad-stat-sub">Đang chờ xử lý: {overview.queues.cvQueueVisible}</div>
            </div>
            <div className="ad-card">
              <div className="ad-stat-label">Yêu cầu DSR chờ duyệt</div>
              <div className="ad-stat-value" style={{ color: overview.counts.pendingDsrRequests > 0 ? '#d97706' : '#0f172a' }}>
                {overview.counts.pendingDsrRequests}
              </div>
              <div className="ad-stat-sub">Doanh nghiệp: {overview.counts.totalCompanies}</div>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '20px' }}>
            <div className="ad-card">
              <h2 style={{ fontSize: '16px', fontWeight: 700, margin: '0 0 12px 0' }}>
                Cảnh báo CloudWatch Alarms
              </h2>
              {overview.alarms.length === 0 ? (
                <p style={{ fontSize: '13px', color: '#64748b' }}>Chưa có dữ liệu alarm.</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {overview.alarms.map((al) => (
                    <div key={al.alarmName} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', backgroundColor: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                      <span style={{ fontSize: '13px', fontWeight: 600 }}>{al.alarmName}</span>
                      <span className={`ad-badge ${al.stateValue === 'OK' ? 'ad-badge-ok' : al.stateValue === 'ALARM' ? 'ad-badge-danger' : 'ad-badge-warn'}`}>
                        {al.stateValue}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="ad-card">
              <h2 style={{ fontSize: '16px', fontWeight: 700, margin: '0 0 12px 0' }}>
                Lượt chạy Step Functions gần nhất
              </h2>
              {overview.recentExecutions.length === 0 ? (
                <p style={{ fontSize: '13px', color: '#64748b' }}>Chưa ghi nhận lượt chạy nào.</p>
              ) : (
                <div className="ad-table-wrap" style={{ border: 'none' }}>
                  <table className="ad-table">
                    <thead>
                      <tr>
                        <th>Execution</th>
                        <th>Trạng thái</th>
                        <th>Thời điểm</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overview.recentExecutions.slice(0, 6).map((ex) => (
                        <tr key={ex.name}>
                          <td style={{ fontFamily: 'monospace', fontSize: '12px' }}>{ex.name.slice(0, 14)}...</td>
                          <td>
                            <span className={`ad-badge ${ex.status === 'SUCCEEDED' ? 'ad-badge-ok' : ex.status === 'FAILED' ? 'ad-badge-danger' : 'ad-badge-warn'}`}>
                              {ex.status}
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
