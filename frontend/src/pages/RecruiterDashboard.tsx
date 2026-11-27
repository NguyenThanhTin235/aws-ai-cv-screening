import React, { useCallback, useEffect, useState } from 'react';
import { Link, Route, Routes } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { CandidateLeaderboard } from './recruiter/CandidateLeaderboard';
import { SideBySideReview } from './recruiter/SideBySideReview';
import { TalentPoolAnalytics } from './recruiter/TalentPoolAnalytics';
import '../styles/recruiter-review.css';

interface CompanyJobSummary {
  id: string;
  jobId?: string;
  title: string;
  companyName?: string;
  location?: { city?: string } | string;
  status?: string;
  createdAt?: string;
}

const RecruiterOverview: React.FC = () => {
  const { user } = useAuth();
  const [jobs, setJobs] = useState<CompanyJobSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const companyId = user?.companyId;
      const raw = companyId ? await api.getCompanyJobs(companyId) : await api.getJobs();
      const list = Array.isArray(raw) ? raw : raw.items || [];
      setJobs(list);
    } catch (err: any) {
      setError(err?.message || 'Không thể tải danh sách tin tuyển dụng.');
    } finally {
      setLoading(false);
    }
  }, [user?.companyId]);

  useEffect(() => {
    loadJobs();
  }, [loadJobs]);

  return (
    <div className="rc-page">
      <div className="rc-header">
        <div>
          <h1 className="rc-title">Cổng Nhà tuyển dụng & Sàng lọc AI</h1>
          <p className="rc-subtitle">
            {user?.companyName || 'Doanh nghiệp'} · Quản lý tin tuyển dụng, bảng xếp hạng AI và kho tài năng
          </p>
        </div>
        <div className="rc-actions">
          <Link to="/recruiter/talent-pool" className="rc-btn rc-btn-primary">
            Kho tài năng & Skill Gap
          </Link>
          <Link to="/" className="rc-btn">
            Xem cổng việc làm
          </Link>
        </div>
      </div>

      {loading && <div className="rc-state-box">Đang tải danh sách tin tuyển dụng...</div>}

      {!loading && error && (
        <div className="rc-state-box error">
          <p>{error}</p>
          <button type="button" className="rc-btn" onClick={loadJobs}>
            Thử lại
          </button>
        </div>
      )}

      {!loading && !error && jobs.length === 0 && (
        <div className="rc-state-box">
          Chưa có tin tuyển dụng nào cho doanh nghiệp của bạn.
        </div>
      )}

      {!loading && !error && jobs.length > 0 && (
        <div className="rc-table-wrap">
          <table className="rc-table">
            <thead>
              <tr>
                <th>Vị trí tuyển dụng</th>
                <th>Địa điểm</th>
                <th>Trạng thái</th>
                <th>Bảng xếp hạng AI</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((job) => {
                const jid = job.jobId || job.id;
                const city =
                  typeof job.location === 'string'
                    ? job.location
                    : job.location?.city || 'Toàn quốc';
                return (
                  <tr key={jid}>
                    <td>
                      <strong>{job.title}</strong>
                      <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
                        {job.companyName || user?.companyName || ''}
                      </div>
                    </td>
                    <td>{city}</td>
                    <td>
                      <span className={`rc-pill ${job.status === 'OPEN' ? 'rc-pill-positive' : ''}`}>
                        {job.status || 'OPEN'}
                      </span>
                    </td>
                    <td>
                      <Link
                        to={`/recruiter/jobs/${jid}/leaderboard`}
                        className="rc-btn rc-btn-primary"
                      >
                        Mở bảng xếp hạng AI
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

export const RecruiterDashboard: React.FC = () => {
  return (
    <Routes>
      <Route index element={<RecruiterOverview />} />
      <Route path="jobs/:jobId/leaderboard" element={<CandidateLeaderboard />} />
      <Route path="applications/:applicationId/review" element={<SideBySideReview />} />
      <Route path="talent-pool" element={<TalentPoolAnalytics />} />
    </Routes>
  );
};
