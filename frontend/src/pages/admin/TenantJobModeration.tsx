import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../services/api';
import type { AdminModerationCompany, AdminModerationJob } from '../../types';

export const TenantJobModeration: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get('tab') === 'companies' ? 'companies' : 'jobs';

  const [jobs, setJobs] = useState<AdminModerationJob[]>([]);
  const [companies, setCompanies] = useState<AdminModerationCompany[]>([]);
  const [activeTab, setActiveTabState] = useState<'jobs' | 'companies'>(initialTab);

  useEffect(() => {
    const paramTab = searchParams.get('tab') === 'companies' ? 'companies' : 'jobs';
    setActiveTabState(paramTab);
  }, [searchParams]);

  const setActiveTab = (tab: 'jobs' | 'companies') => {
    setActiveTabState(tab);
    setSearchParams(tab === 'companies' ? { tab: 'companies' } : {}, { replace: true });
  };
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getAdminModerationJobs();
      setJobs(res.jobs || []);
      setCompanies(res.companies || []);
    } catch (err: any) {
      setError(err?.message || 'Không thể tải danh sách kiểm duyệt.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleModerate = async (jobId: string, nextStatus: 'APPROVED' | 'SUSPENDED') => {
    setUpdatingId(jobId);
    setError(null);
    setNotice(null);
    try {
      await api.moderateJob(jobId, nextStatus);
      setNotice(`Đã cập nhật trạng thái kiểm duyệt tin ${jobId} thành ${nextStatus}.`);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Cập nhật kiểm duyệt thất bại.');
    } finally {
      setUpdatingId(null);
    }
  };

  const q = search.trim().toLowerCase();
  const filteredJobs = jobs.filter((j) => {
    if (!q) return true;
    return (
      String(j.title || '').toLowerCase().includes(q) ||
      String(j.companyName || '').toLowerCase().includes(q)
    );
  });

  const filteredCompanies = companies.filter((c) => {
    if (!q) return true;
    return (
      String(c.name || c.companyName || '').toLowerCase().includes(q) ||
      String(c.industry || '').toLowerCase().includes(q)
    );
  });

  return (
    <div>
      <div className="ad-header">
        <div>
          <h1 className="ad-title">Kiểm duyệt Tin tuyển dụng và Doanh nghiệp</h1>
          <p className="ad-subtitle">
            Tổng số {jobs.length} tin tuyển dụng và {companies.length} doanh nghiệp trong DynamoDB
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <input
            type="text"
            placeholder="Tìm theo tiêu đề hoặc công ty..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '13px', minWidth: '240px' }}
          />
          <button type="button" className="ad-btn" onClick={loadData}>
            Làm mới
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: '8px', marginBottom: '16px' }}>
        <button
          type="button"
          className={`ad-btn ${activeTab === 'jobs' ? 'ad-btn-primary' : ''}`}
          onClick={() => setActiveTab('jobs')}
        >
          Tin tuyển dụng ({jobs.length})
        </button>
        <button
          type="button"
          className={`ad-btn ${activeTab === 'companies' ? 'ad-btn-primary' : ''}`}
          onClick={() => setActiveTab('companies')}
        >
          Doanh nghiệp ({companies.length})
        </button>
      </div>

      {notice && (
        <div className="ad-card" style={{ marginBottom: '16px', borderColor: '#095744', color: '#095744' }}>
          {notice}
        </div>
      )}
      {error && (
        <div className="ad-card" style={{ marginBottom: '16px', borderColor: '#dc2626', color: '#dc2626' }}>
          {error}
        </div>
      )}

      {loading && <div className="ad-card">Đang tải dữ liệu kiểm duyệt...</div>}

      {!loading && activeTab === 'jobs' && (
        <div className="ad-table-wrap">
          <table className="ad-table">
            <thead>
              <tr>
                <th>Tiêu đề tin tuyển dụng</th>
                <th>Doanh nghiệp</th>
                <th>Cấp bậc</th>
                <th>Trạng thái JD</th>
                <th>Kiểm duyệt</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {filteredJobs.map((j) => {
                const jid = j.jobId || j.id;
                const mod = j.moderationStatus || 'APPROVED';
                return (
                  <tr key={jid}>
                    <td>
                      <strong>{j.title}</strong>
                      <div style={{ fontSize: '11.5px', color: '#64748b' }}>{jid}</div>
                    </td>
                    <td>{j.companyName}</td>
                    <td>{j.level || '-'}</td>
                    <td>
                      <span className={`ad-badge ${j.status === 'OPEN' ? 'ad-badge-ok' : 'ad-badge-muted'}`}>
                        {j.status}
                      </span>
                    </td>
                    <td>
                      <span className={`ad-badge ${mod === 'APPROVED' ? 'ad-badge-ok' : 'ad-badge-danger'}`}>
                        {mod}
                      </span>
                    </td>
                    <td>
                      {mod === 'SUSPENDED' ? (
                        <button
                          type="button"
                          className="ad-btn ad-btn-primary"
                          disabled={updatingId === jid}
                          onClick={() => handleModerate(jid, 'APPROVED')}
                        >
                          Duyệt mở lại
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="ad-btn ad-btn-danger-outline"
                          disabled={updatingId === jid}
                          onClick={() => handleModerate(jid, 'SUSPENDED')}
                        >
                          Tạm khóa tin
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {!loading && activeTab === 'companies' && (
        <div className="ad-table-wrap">
          <table className="ad-table">
            <thead>
              <tr>
                <th>Doanh nghiệp</th>
                <th>Mã công ty</th>
                <th>Lĩnh vực</th>
                <th>Quy mô</th>
                <th>Xác thực</th>
              </tr>
            </thead>
            <tbody>
              {filteredCompanies.map((c, idx) => {
                const cid = c.companyId || c.id || `comp_${idx}`;
                return (
                  <tr key={cid}>
                    <td><strong>{c.name || c.companyName || 'Doanh nghiệp'}</strong></td>
                    <td style={{ fontFamily: 'monospace', fontSize: '12px' }}>{cid}</td>
                    <td>{c.industry || '-'}</td>
                    <td>{c.size || '-'}</td>
                    <td>
                      <span className={`ad-badge ${c.verified !== false ? 'ad-badge-ok' : 'ad-badge-warn'}`}>
                        {c.verified !== false ? 'VERIFIED' : 'PENDING'}
                      </span>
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
