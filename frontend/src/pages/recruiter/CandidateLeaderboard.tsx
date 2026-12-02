import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../services/api';
import { useRealtime } from '../../context/RealtimeContext';
import type { ApplicationItem } from '../../types';
import {
  formatMatchLevel,
  formatApplicationStatus,
  formatAiStatus
} from '../../utils/viLabels';
import '../../styles/recruiter-review.css';

type FilterTab =
  | 'ALL'
  | 'STRONG_MATCH'
  | 'POTENTIAL_MATCH'
  | 'NOT_MATCH'
  | 'NEEDS_MANUAL_REVIEW'
  | 'PROCESSING';

const STATUS_FILTER_OPTIONS = [
  'Tiếp nhận',
  'Đã xem',
  'Đang xem xét',
  'Duyệt hồ sơ',
  'Mời phỏng vấn',
  'Đề nghị nhận việc',
  'Đã tuyển',
  'Chưa phù hợp',
  'Đã rút đơn'
];

function escapeCsvCell(value: string | number | undefined | null): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const CandidateLeaderboard: React.FC = () => {
  const { jobId } = useParams<{ jobId: string }>();
  const { subscribe } = useRealtime();

  const [applications, setApplications] = useState<ApplicationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<FilterTab>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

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
      if (ev.type !== 'APPLICATION_AI_STATUS' || !ev.applicationId || !ev.aiStatus) return;
      if (ev.jobId && jobId && ev.jobId !== jobId) return;
      const nextStatus = ev.aiStatus;
      setApplications((prev) => {
        const updated = prev.map((app) =>
          app.applicationId === ev.applicationId
            ? {
                ...app,
                aiStatus: nextStatus,
                aiScore: typeof ev.aiScore === 'number' ? ev.aiScore : app.aiScore,
                matchLevel: ev.matchLevel || app.matchLevel
              }
            : app
        );
        return [...updated].sort((a, b) => (b.aiScore || 0) - (a.aiScore || 0));
      });
    });
  }, [subscribe, jobId]);

  const matchesTab = (app: ApplicationItem, tab: FilterTab): boolean => {
    switch (tab) {
      case 'STRONG_MATCH':
        return app.matchLevel === 'STRONG_MATCH';
      case 'POTENTIAL_MATCH':
        return (
          app.matchLevel === 'POTENTIAL_MATCH' ||
          app.matchLevel === 'GOOD_MATCH' ||
          app.matchLevel === 'PARTIAL_MATCH'
        );
      case 'NOT_MATCH':
        return (
          app.matchLevel === 'NOT_MATCH' ||
          app.matchLevel === 'WEAK_MATCH' ||
          app.matchLevel === 'NO_MATCH'
        );
      case 'NEEDS_MANUAL_REVIEW':
        return app.aiStatus === 'NEEDS_MANUAL_REVIEW';
      case 'PROCESSING':
        return (
          app.aiStatus === 'PENDING' ||
          app.aiStatus === 'EXTRACTING' ||
          app.aiStatus === 'SCORING'
        );
      default:
        return true;
    }
  };

  const tabCounts = useMemo(() => {
    return {
      ALL: applications.length,
      STRONG_MATCH: applications.filter((a) => matchesTab(a, 'STRONG_MATCH')).length,
      POTENTIAL_MATCH: applications.filter((a) => matchesTab(a, 'POTENTIAL_MATCH')).length,
      NOT_MATCH: applications.filter((a) => matchesTab(a, 'NOT_MATCH')).length,
      NEEDS_MANUAL_REVIEW: applications.filter((a) => matchesTab(a, 'NEEDS_MANUAL_REVIEW')).length,
      PROCESSING: applications.filter((a) => matchesTab(a, 'PROCESSING')).length
    };
  }, [applications]);

  const filtered = useMemo(() => {
    const sorted = [...applications].sort((a, b) => (b.aiScore || 0) - (a.aiScore || 0));
    return sorted.filter((a) => {
      if (!matchesTab(a, activeTab)) return false;
      if (statusFilter !== 'ALL' && formatApplicationStatus(a.status) !== statusFilter) {
        return false;
      }
      return true;
    });
  }, [applications, activeTab, statusFilter]);

  const handleExportExcel = () => {
    if (filtered.length === 0) return;
    const headers = [
      'Hạng',
      'Họ và tên',
      'Email',
      'Điểm AI',
      'Mức độ phù hợp',
      'Trạng thái',
      'Trạng thái AI',
      'Ngày nộp'
    ];
    const rows = filtered.map((app, idx) => [
      idx + 1,
      app.candidateName || '',
      app.candidateEmail || '',
      `${app.aiScore ?? 0}/100`,
      formatMatchLevel(app.matchLevel),
      formatApplicationStatus(app.status),
      formatAiStatus(app.aiStatus),
      app.submittedAt ? new Date(app.submittedAt).toLocaleString('vi-VN') : ''
    ]);
    const csvContent =
      '\uFEFF' +
      [headers, ...rows]
        .map((row) => row.map((cell) => escapeCsvCell(cell)).join(','))
        .join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `danh-sach-ung-vien-${jobId || 'tuyen-dung'}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div style={{ padding: 0 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
        <div className="rc-tabs" role="tablist" style={{ marginBottom: 0 }}>
          {(
            [
              ['ALL', 'Tất cả'],
              ['STRONG_MATCH', 'Rất phù hợp (>=80)'],
              ['POTENTIAL_MATCH', 'Tiềm năng (60-79)'],
              ['NOT_MATCH', 'Chưa phù hợp (<60)'],
              ['NEEDS_MANUAL_REVIEW', 'Cần chấm thủ công'],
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
              <span className="rc-tab-count">{tabCounts[key]}</span>
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
          <select
            aria-label="Lọc theo trạng thái ứng viên"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            style={{
              padding: '8px 12px',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              backgroundColor: '#ffffff',
              color: '#0f172a',
              fontSize: '0.875rem',
              fontWeight: 500,
              cursor: 'pointer'
            }}
          >
            <option value="ALL">Tất cả trạng thái</option>
            {STATUS_FILTER_OPTIONS.map((statusLabel) => (
              <option key={statusLabel} value={statusLabel}>
                {statusLabel}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="rc-btn rc-btn-primary"
            disabled={filtered.length === 0}
            onClick={handleExportExcel}
          >
            Xuất Excel
          </button>

          <Link to="/recruiter" className="rc-btn">
            Quay lại danh sách tin
          </Link>
        </div>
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
                <th>Trạng thái</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((app, idx) => (
                <tr key={app.applicationId}>
                  <td>#{idx + 1}</td>
                  <td>
                    <strong>{app.candidateName}</strong>
                    <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>{app.candidateEmail}</div>
                  </td>
                  <td>
                    <strong>{app.aiScore ?? 0}/100</strong>
                  </td>
                  <td>{formatMatchLevel(app.matchLevel)}</td>
                  <td>{formatApplicationStatus(app.status)}</td>
                  <td>
                    <Link
                      to={`/recruiter/applications/${app.applicationId}/review${
                        jobId
                          ? `?jobId=${encodeURIComponent(jobId)}&status=${encodeURIComponent(app.status || '')}&candidateId=${encodeURIComponent(app.candidateId || '')}`
                          : ''
                      }`}
                      className="rc-btn rc-btn-primary"
                    >
                      {app.aiStatus === 'NEEDS_MANUAL_REVIEW' ? 'Chấm thủ công' : 'Xem chi tiết'}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
