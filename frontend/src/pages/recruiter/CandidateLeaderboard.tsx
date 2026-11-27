import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../services/api';
import { useRealtime } from '../../context/RealtimeContext';
import type { ApplicationItem } from '../../types';
import '../../styles/recruiter-review.css';

type FilterTab =
  | 'ALL'
  | 'STRONG_MATCH'
  | 'POTENTIAL_MATCH'
  | 'NOT_MATCH'
  | 'NEEDS_MANUAL_REVIEW'
  | 'PROCESSING';

const STATUS_LABEL: Record<string, { label: string; cls: string }> = {
  PENDING: { label: 'Chờ xử lý', cls: 'rc-pill' },
  EXTRACTING: { label: 'Đang đọc CV', cls: 'rc-pill rc-pill-warning' },
  SCORING: { label: 'Đang chấm AI', cls: 'rc-pill rc-pill-warning' },
  COMPLETED: { label: 'Đã chấm điểm', cls: 'rc-pill rc-pill-positive' },
  NEEDS_MANUAL_REVIEW: { label: 'Cần review thủ công', cls: 'rc-pill rc-pill-warning' },
  FAILED: { label: 'Lỗi xử lý', cls: 'rc-pill rc-pill-negative' }
};

export const CandidateLeaderboard: React.FC = () => {
  const { jobId } = useParams<{ jobId: string }>();
  const { connectionStatus, subscribe } = useRealtime();

  const [applications, setApplications] = useState<ApplicationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<FilterTab>('ALL');

  const loadApplications = useCallback(async () => {
    if (!jobId) return;
    setLoading(true);
    setError(null);
    try {
      const items = await api.getJobApplications(jobId);
      setApplications(items);
    } catch (err: any) {
      setError(err?.message || 'Không thể tải bảng xếp hạng ứng viên.');
    } finally {
      setLoading(false);
    }
  }, [jobId]);

  useEffect(() => {
    loadApplications();
  }, [loadApplications]);

  // Real-time WebSocket updates without polling
  useEffect(() => {
    return subscribe((ev) => {
      if (ev.jobId && jobId && ev.jobId !== jobId) return;
      setApplications((prev) => {
        const updated = prev.map((app) =>
          app.applicationId === ev.applicationId
            ? {
                ...app,
                aiStatus: ev.aiStatus,
                aiScore: typeof ev.aiScore === 'number' ? ev.aiScore : app.aiScore,
                matchLevel: ev.matchLevel || app.matchLevel
              }
            : app
        );
        return [...updated].sort((a, b) => (b.aiScore || 0) - (a.aiScore || 0));
      });
    });
  }, [subscribe, jobId]);

  const filtered = useMemo(() => {
    const sorted = [...applications].sort((a, b) => (b.aiScore || 0) - (a.aiScore || 0));
    switch (activeTab) {
      case 'STRONG_MATCH':
        return sorted.filter((a) => a.matchLevel === 'STRONG_MATCH');
      case 'POTENTIAL_MATCH':
        return sorted.filter((a) => a.matchLevel === 'POTENTIAL_MATCH');
      case 'NOT_MATCH':
        return sorted.filter((a) => a.matchLevel === 'NOT_MATCH');
      case 'NEEDS_MANUAL_REVIEW':
        return sorted.filter((a) => a.aiStatus === 'NEEDS_MANUAL_REVIEW');
      case 'PROCESSING':
        return sorted.filter(
          (a) => a.aiStatus === 'PENDING' || a.aiStatus === 'EXTRACTING' || a.aiStatus === 'SCORING'
        );
      default:
        return sorted;
    }
  }, [applications, activeTab]);

  return (
    <div className="rc-page">
      <div className="rc-header">
        <div>
          <h1 className="rc-title">Bảng xếp hạng ứng viên theo điểm AI</h1>
          <p className="rc-subtitle">
            Mã tin tuyển dụng: {jobId} · Real-time WebSocket:{' '}
            {connectionStatus === 'connected' ? 'Đã kết nối' : connectionStatus === 'disabled' ? 'Tắt' : 'Đang kết nối'}
          </p>
        </div>
        <div className="rc-actions">
          <Link to="/recruiter" className="rc-btn">
            Quay lại danh sách tin
          </Link>
          <Link to="/recruiter/talent-pool" className="rc-btn">
            Kho tài năng & Skill Gap
          </Link>
          <button type="button" className="rc-btn" onClick={loadApplications}>
            Làm mới
          </button>
        </div>
      </div>

      <div className="rc-tabs" role="tablist">
        {(
          [
            ['ALL', `Tất cả (${applications.length})`],
            ['STRONG_MATCH', 'Strong Match (>=80)'],
            ['POTENTIAL_MATCH', 'Potential Match (60-79)'],
            ['NOT_MATCH', 'Not Match (<60)'],
            ['NEEDS_MANUAL_REVIEW', 'Cần review thủ công'],
            ['PROCESSING', 'Đang xử lý']
          ] as Array<[FilterTab, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`rc-tab ${activeTab === key ? 'active' : ''}`}
            onClick={() => setActiveTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {loading && (
        <div className="rc-state-box">Đang tải danh sách ứng viên và điểm AI...</div>
      )}

      {!loading && error && (
        <div className="rc-state-box error">
          <p>{error}</p>
          <button type="button" className="rc-btn" onClick={loadApplications}>
            Thử lại
          </button>
        </div>
      )}

      {!loading && !error && filtered.length === 0 && (
        <div className="rc-state-box">
          Không có hồ sơ ứng viên nào trong nhóm này.
        </div>
      )}

      {!loading && !error && filtered.length > 0 && (
        <div className="rc-table-wrap">
          <table className="rc-table">
            <thead>
              <tr>
                <th>Hạng</th>
                <th>Ứng viên</th>
                <th>Điểm AI</th>
                <th>Mức độ phù hợp</th>
                <th>Tiến trình AI</th>
                <th>Trạng thái HR</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((app, idx) => {
                const st = STATUS_LABEL[app.aiStatus] || STATUS_LABEL.PENDING;
                return (
                  <tr key={app.applicationId}>
                    <td>#{idx + 1}</td>
                    <td>
                      <strong>{app.candidateName}</strong>
                      <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>{app.candidateEmail}</div>
                    </td>
                    <td>
                      <strong>{app.aiScore ?? 0}/100</strong>
                    </td>
                    <td>{app.matchLevel || 'PENDING'}</td>
                    <td>
                      <span className={st.cls}>{st.label}</span>
                    </td>
                    <td>{app.status}</td>
                    <td>
                      <Link
                        to={`/recruiter/applications/${app.applicationId}/review`}
                        className="rc-btn rc-btn-primary"
                      >
                        {app.aiStatus === 'NEEDS_MANUAL_REVIEW' ? 'Chấm thủ công' : 'Xem chi tiết'}
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
