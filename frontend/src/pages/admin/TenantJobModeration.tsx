import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../services/api';
import type { AdminModerationCompany, AdminModerationJob } from '../../types';
import {
  formatJobStatus,
  formatModerationStatus,
  formatJobLevel,
  formatWorkplaceType
} from '../../utils/viLabels';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';

type ModerationFilter = 'ALL' | 'PENDING' | 'APPROVED' | 'SUSPENDED';

const PAGE_SIZE = 10;

const SUSPEND_REASON_PRESETS = [
  'Nội dung mô tả công việc chưa rõ ràng hoặc thiếu thông tin bắt buộc.',
  'Thông tin mức lương hoặc quyền lợi chưa phù hợp quy định.',
  'Cần rà soát lại tính xác thực của tin tuyển dụng.'
];

function formatSalaryValue(salary: AdminModerationJob['salary']): string {
  if (!salary) return 'Thỏa thuận';
  if (typeof salary === 'string') return salary;
  if (salary.salaryText) return salary.salaryText;
  if (salary.isNegotiable) return 'Thỏa thuận';
  if (salary.min !== undefined && salary.max !== undefined) {
    return `${salary.min} - ${salary.max} ${salary.unit || 'triệu / tháng'}`;
  }
  return 'Thỏa thuận';
}

function formatLocationValue(location: AdminModerationJob['location']): string {
  if (!location) return 'Chưa cập nhật';
  if (typeof location === 'string') return location;
  return location.fullAddress || location.address || location.city || location.province || 'Toàn quốc';
}

function formatExperienceValue(experience: AdminModerationJob['experience']): string {
  if (!experience) return 'Chưa cập nhật';
  if (typeof experience === 'string') return experience;
  if (experience.experienceText) return experience.experienceText;
  if (experience.yearsMin !== undefined && experience.yearsMax !== undefined) {
    return `${experience.yearsMin} - ${experience.yearsMax} năm`;
  }
  if (experience.yearsMin !== undefined) {
    return `Từ ${experience.yearsMin} năm`;
  }
  return 'Chưa cập nhật';
}

function formatTextItem(item: unknown): string {
  if (typeof item === 'string') return item;
  if (item && typeof item === 'object') {
    const obj = item as Record<string, unknown>;
    return String(obj.name || obj.label || obj.text || obj.title || obj.description || '');
  }
  return item ? String(item) : '';
}

export const TenantJobModeration: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get('tab') === 'companies' ? 'companies' : 'jobs';

  const [jobs, setJobs] = useState<AdminModerationJob[]>([]);
  const [companies, setCompanies] = useState<AdminModerationCompany[]>([]);
  const [activeTab, setActiveTabState] = useState<'jobs' | 'companies'>(initialTab);
  const [modFilter, setModFilter] = useState<ModerationFilter>('ALL');
  const [currentPage, setCurrentPage] = useState(1);

  useEffect(() => {
    const paramTab = searchParams.get('tab') === 'companies' ? 'companies' : 'jobs';
    setActiveTabState(paramTab);
    setCurrentPage(1);
  }, [searchParams]);

  const setActiveTab = (tab: 'jobs' | 'companies') => {
    setActiveTabState(tab);
    setCurrentPage(1);
    setSearchParams(tab === 'companies' ? { tab: 'companies' } : {}, { replace: true });
  };

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [selectedJob, setSelectedJob] = useState<AdminModerationJob | null>(null);
  const [suspendTarget, setSuspendTarget] = useState<AdminModerationJob | null>(null);
  const [suspendReason, setSuspendReason] = useState('');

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

  const handleModerate = async (
    jobId: string,
    nextStatus: 'APPROVED' | 'SUSPENDED',
    reason?: string
  ) => {
    setUpdatingId(jobId);
    setError(null);
    setNotice(null);
    try {
      const res = await api.moderateJob(jobId, nextStatus, reason);
      setNotice(`Đã cập nhật trạng thái kiểm duyệt tin ${jobId} thành "${formatModerationStatus(nextStatus)}".`);
      setSelectedJob((prev) =>
        prev && (prev.jobId || prev.id) === jobId
          ? {
              ...prev,
              moderationStatus: nextStatus,
              moderationReason: res.moderationReason ?? (nextStatus === 'APPROVED' ? '' : reason),
              status: nextStatus === 'SUSPENDED' ? 'CLOSED' : 'OPEN'
            }
          : prev
      );
      setSuspendTarget(null);
      setSuspendReason('');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Cập nhật kiểm duyệt thất bại.');
    } finally {
      setUpdatingId(null);
    }
  };

  const openSuspendModal = (job: AdminModerationJob) => {
    setSuspendTarget(job);
    setSuspendReason(job.moderationReason || SUSPEND_REASON_PRESETS[0]);
  };

  const pendingCount = jobs.filter((j) => j.moderationStatus === 'PENDING').length;
  const approvedCount = jobs.filter((j) => (j.moderationStatus || 'APPROVED') === 'APPROVED').length;
  const suspendedCount = jobs.filter((j) => j.moderationStatus === 'SUSPENDED').length;

  const q = search.trim().toLowerCase();
  const filteredJobs = jobs.filter((j) => {
    const mod = j.moderationStatus || 'APPROVED';
    if (modFilter !== 'ALL' && mod !== modFilter) return false;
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

  const activeTotal = activeTab === 'jobs' ? filteredJobs.length : filteredCompanies.length;
  const totalPages = Math.max(1, Math.ceil(activeTotal / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;
  const paginatedJobs = filteredJobs.slice(startIdx, startIdx + PAGE_SIZE);
  const paginatedCompanies = filteredCompanies.slice(startIdx, startIdx + PAGE_SIZE);

  const renderPagination = () => {
    if (activeTotal === 0) return null;
    const from = startIdx + 1;
    const to = Math.min(startIdx + PAGE_SIZE, activeTotal);

    return (
      <div className="ad-pagination">
        <span>
          Hiển thị {from}–{to} trên tổng {activeTotal} mục
        </span>
        <div className="ad-pagination-controls">
          <button
            type="button"
            className="ad-page-btn"
            disabled={safePage <= 1}
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
          >
            Trước
          </button>
          {Array.from({ length: totalPages }, (_, idx) => idx + 1).map((page) => (
            <button
              key={page}
              type="button"
              className={`ad-page-btn ${page === safePage ? 'active' : ''}`}
              onClick={() => setCurrentPage(page)}
            >
              {page}
            </button>
          ))}
          <button
            type="button"
            className="ad-page-btn"
            disabled={safePage >= totalPages}
            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
          >
            Sau
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="rbac-page">
      <AdminPageHeader title="Kiểm duyệt nội dung" subtitle="Rà soát tin tuyển dụng và doanh nghiệp trước khi hiển thị trên CloudJob." breadcrumbs={['Quản trị', 'Kiểm duyệt nội dung', activeTab === 'jobs' ? 'Tin tuyển dụng' : 'Doanh nghiệp']} actions={<button className="ad-btn" type="button" onClick={() => void loadData()} disabled={loading}>Làm mới</button>} />
      {/* KPI Summary Strip */}
      <div className="ad-stats-grid" style={{ marginBottom: '18px' }}>
        <div className="ad-card">
          <div className="ad-stat-label">Tin chờ duyệt</div>
          <div className="ad-stat-value" style={{ color: pendingCount > 0 ? '#92400e' : '#0f172a' }}>
            {pendingCount}
          </div>
          <div className="ad-stat-sub">Tổng tin: {jobs.length} · Đã duyệt: {approvedCount}</div>
        </div>
        <div className="ad-card">
          <div className="ad-stat-label">Tin đã duyệt</div>
          <div className="ad-stat-value" style={{ color: 'var(--color-primary)' }}>{approvedCount}</div>
          <div className="ad-stat-sub">Hiển thị công khai trên cổng việc làm</div>
        </div>
        <div className="ad-card">
          <div className="ad-stat-label">Tin đang tạm khóa</div>
          <div className="ad-stat-value" style={{ color: suspendedCount > 0 ? '#b42318' : '#0f172a' }}>
            {suspendedCount}
          </div>
          <div className="ad-stat-sub">Cần rà soát hoặc mở lại</div>
        </div>
        <div className="ad-card">
          <div className="ad-stat-label">Doanh nghiệp đối tác</div>
          <div className="ad-stat-value">{companies.length}</div>
          <div className="ad-stat-sub">Đã xác thực: {companies.filter((c) => c.verified !== false).length}</div>
        </div>
      </div>

      {/* Toolbar: Tabs, Filter & Search */}
      <div
        className="ad-card"
        style={{
          padding: '14px 18px',
          marginBottom: '16px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '12px',
          flexWrap: 'wrap'
        }}
      >
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
          <div className="ad-segmented" role="tablist" aria-label="Phân loại kiểm duyệt">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'jobs'}
              className={`ad-seg-btn ${activeTab === 'jobs' ? 'active' : ''}`}
              onClick={() => setActiveTab('jobs')}
            >
              Tin tuyển dụng ({jobs.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'companies'}
              className={`ad-seg-btn ${activeTab === 'companies' ? 'active' : ''}`}
              onClick={() => setActiveTab('companies')}
            >
              Doanh nghiệp ({companies.length})
            </button>
          </div>

          {activeTab === 'jobs' && (
            <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`ad-btn ${modFilter === 'ALL' ? 'ad-btn-primary' : ''}`}
                style={{ padding: '6px 12px', fontSize: '12.5px' }}
                onClick={() => {
                  setModFilter('ALL');
                  setCurrentPage(1);
                }}
              >
                Tất cả
              </button>
              <button
                type="button"
                className={`ad-btn ${modFilter === 'PENDING' ? 'ad-btn-primary' : ''}`}
                style={{ padding: '6px 12px', fontSize: '12.5px' }}
                onClick={() => {
                  setModFilter('PENDING');
                  setCurrentPage(1);
                }}
              >
                Chờ duyệt ({pendingCount})
              </button>
              <button
                type="button"
                className={`ad-btn ${modFilter === 'APPROVED' ? 'ad-btn-primary' : ''}`}
                style={{ padding: '6px 12px', fontSize: '12.5px' }}
                onClick={() => {
                  setModFilter('APPROVED');
                  setCurrentPage(1);
                }}
              >
                Đã duyệt
              </button>
              <button
                type="button"
                className={`ad-btn ${modFilter === 'SUSPENDED' ? 'ad-btn-primary' : ''}`}
                style={{ padding: '6px 12px', fontSize: '12.5px' }}
                onClick={() => {
                  setModFilter('SUSPENDED');
                  setCurrentPage(1);
                }}
              >
                Tạm khóa
              </button>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            type="text"
            className="ad-input"
            placeholder={
              activeTab === 'jobs'
                ? 'Tìm theo tiêu đề hoặc công ty...'
                : 'Tìm theo tên doanh nghiệp hoặc lĩnh vực...'
            }
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setCurrentPage(1);
            }}
            style={{ minWidth: 0, width: 'min(280px, 100%)', flex: '1 1 220px' }}
          />
          <button type="button" className="ad-btn" onClick={loadData}>
            Làm mới
          </button>
        </div>
      </div>

      {notice && (
        <div className="ad-card" style={{ marginBottom: '16px', borderColor: 'var(--color-primary)', color: 'var(--color-primary)' }}>
          {notice}
        </div>
      )}
      {error && (
        <div className="ad-card" style={{ marginBottom: '16px', borderColor: '#b42318', color: '#b42318' }}>
          {error}
        </div>
      )}

      {loading && <div className="ad-card">Đang tải dữ liệu kiểm duyệt...</div>}

      {!loading && activeTab === 'jobs' && (
        <div className="ad-table-wrap">
          <table className="ad-table">
            <thead>
              <tr>
                <th style={{ minWidth: '280px' }}>Tiêu đề tin tuyển dụng</th>
                <th style={{ minWidth: '200px' }}>Doanh nghiệp</th>
                <th>Cấp bậc</th>
                <th>Trạng thái tin</th>
                <th>Kiểm duyệt</th>
                <th style={{ textAlign: 'right' }}>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {paginatedJobs.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: '32px 16px', color: '#64748b' }}>
                    Không tìm thấy tin tuyển dụng phù hợp với bộ lọc hiện tại.
                  </td>
                </tr>
              ) : (
                paginatedJobs.map((j) => {
                  const jid = j.jobId || j.id;
                  const mod = j.moderationStatus || 'APPROVED';
                  return (
                    <tr
                      key={jid}
                      onClick={() => setSelectedJob(j)}
                      style={{ cursor: 'pointer' }}
                    >
                      <td>
                        <div style={{ fontWeight: 700, color: 'var(--color-primary)', fontSize: '0.84375rem', lineHeight: 1.4 }}>
                          {j.title}
                        </div>
                        <div style={{ fontSize: '11.5px', color: '#64748b', fontFamily: 'monospace', marginTop: '2px' }}>
                          {jid}
                        </div>
                      </td>
                      <td style={{ color: '#334155', fontWeight: 500 }}>{j.companyName}</td>
                      <td>
                        <span className="ad-badge ad-badge-muted">
                          {j.level ? formatJobLevel(j.level) : 'Chưa cập nhật'}
                        </span>
                      </td>
                      <td>
                        <span className={`ad-badge ${j.status === 'OPEN' ? 'ad-badge-ok' : 'ad-badge-muted'}`}>
                          {formatJobStatus(j.status)}
                        </span>
                      </td>
                      <td>
                        <span
                          className={`ad-badge ${
                            mod === 'APPROVED'
                              ? 'ad-badge-ok'
                              : mod === 'PENDING'
                              ? 'ad-badge-warn'
                              : 'ad-badge-danger'
                          }`}
                        >
                          {formatModerationStatus(mod)}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: 'inline-flex', gap: '6px', justifyContent: 'flex-end' }}>
                          {mod === 'PENDING' && (
                            <button
                              type="button"
                              className="ad-btn ad-btn-primary"
                              disabled={updatingId === jid}
                              onClick={() => handleModerate(jid, 'APPROVED')}
                            >
                              {updatingId === jid ? 'Đang xử lý...' : 'Duyệt tin'}
                            </button>
                          )}
                          {mod === 'SUSPENDED' ? (
                            <button
                              type="button"
                              className="ad-btn ad-btn-primary"
                              disabled={updatingId === jid}
                              onClick={() => handleModerate(jid, 'APPROVED')}
                            >
                              {updatingId === jid ? 'Đang xử lý...' : 'Duyệt mở lại'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="ad-btn ad-btn-danger-outline"
                              disabled={updatingId === jid}
                              onClick={() => openSuspendModal(j)}
                            >
                              Tạm khóa tin
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
          {renderPagination()}
        </div>
      )}

      {!loading && activeTab === 'companies' && (
        <div className="ad-table-wrap">
          <table className="ad-table">
            <thead>
              <tr>
                <th style={{ minWidth: '240px' }}>Doanh nghiệp</th>
                <th>Lĩnh vực</th>
                <th>Quy mô</th>
                <th style={{ textAlign: 'right' }}>Xác thực</th>
              </tr>
            </thead>
            <tbody>
              {paginatedCompanies.length === 0 ? (
                <tr>
                  <td colSpan={4} style={{ textAlign: 'center', padding: '32px 16px', color: '#64748b' }}>
                    Không tìm thấy doanh nghiệp phù hợp với từ khóa tìm kiếm.
                  </td>
                </tr>
              ) : (
                paginatedCompanies.map((c, idx) => {
                  const cid = c.companyId || c.id || `comp_${idx}`;
                  return (
                    <tr key={cid}>
                      <td>
                        <div style={{ fontWeight: 700, color: '#0f172a', fontSize: '13.5px' }}>
                          {c.name || c.companyName || 'Doanh nghiệp đối tác'}
                        </div>
                        <div style={{ fontSize: '11.5px', color: '#64748b', fontFamily: 'monospace', marginTop: '2px' }}>
                          {cid}
                        </div>
                      </td>
                      <td style={{ color: '#334155' }}>{c.industry || 'Chưa cập nhật'}</td>
                      <td style={{ color: '#334155' }}>{c.size || 'Chưa cập nhật'}</td>
                      <td style={{ textAlign: 'right' }}>
                        <span className={`ad-badge ${c.verified !== false ? 'ad-badge-ok' : 'ad-badge-warn'}`}>
                          {c.verified !== false ? 'Đã xác thực' : 'Chờ xác thực'}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
          {renderPagination()}
        </div>
      )}

      {selectedJob && (() => {
        const jid = selectedJob.jobId || selectedJob.id;
        const mod = selectedJob.moderationStatus || 'APPROVED';
        return (
          <div
            className="ad-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Chi tiết tin tuyển dụng"
            onClick={() => setSelectedJob(null)}
          >
            <div className="ad-job-modal" onClick={(e) => e.stopPropagation()}>
              <div className="ad-job-modal-header">
                <div>
                  <h2 style={{ margin: 0, fontSize: '19px', fontWeight: 800, color: '#0f172a', lineHeight: 1.35 }}>
                    {selectedJob.title}
                  </h2>
                  <div style={{ fontSize: '13.5px', color: '#475569', fontWeight: 600, marginTop: '4px' }}>
                    {selectedJob.companyName}
                  </div>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '10px' }}>
                    <span className={`ad-badge ${selectedJob.status === 'OPEN' ? 'ad-badge-ok' : 'ad-badge-muted'}`}>
                      {formatJobStatus(selectedJob.status)}
                    </span>
                    <span className={`ad-badge ${mod === 'APPROVED' ? 'ad-badge-ok' : 'ad-badge-danger'}`}>
                      {formatModerationStatus(mod)}
                    </span>
                    {selectedJob.level && (
                      <span className="ad-badge ad-badge-muted">{formatJobLevel(selectedJob.level)}</span>
                    )}
                    {selectedJob.workplaceType && (
                      <span className="ad-badge ad-badge-muted">
                        {formatWorkplaceType(selectedJob.workplaceType)}
                      </span>
                    )}
                  </div>
                </div>
                <button type="button" className="ad-btn" onClick={() => setSelectedJob(null)}>
                  Đóng
                </button>
              </div>

                <div className="ad-job-modal-body">
                {mod === 'SUSPENDED' && selectedJob.moderationReason && (
                  <div
                    style={{
                      padding: '12px 14px',
                      borderRadius: '10px',
                      backgroundColor: '#fef2f2',
                      border: '1px solid #fecaca',
                      color: '#991b1b',
                      fontSize: '13px',
                      lineHeight: 1.5
                    }}
                  >
                    <strong>Lý do tạm khóa:</strong> {selectedJob.moderationReason}
                  </div>
                )}

                <div className="ad-job-meta-grid">
                  <div className="ad-job-meta-item">
                    <div className="ad-job-meta-label">Mức lương</div>
                    <div className="ad-job-meta-value" style={{ color: 'var(--color-primary)', fontWeight: 700 }}>
                      {formatSalaryValue(selectedJob.salary)}
                    </div>
                  </div>
                  <div className="ad-job-meta-item">
                    <div className="ad-job-meta-label">Hình thức làm việc</div>
                    <div className="ad-job-meta-value">
                      {formatWorkplaceType(selectedJob.workplaceType)}
                    </div>
                  </div>
                  <div className="ad-job-meta-item">
                    <div className="ad-job-meta-label">Ngày đăng</div>
                    <div className="ad-job-meta-value" style={{ fontVariantNumeric: 'tabular-nums' }}>
                      {selectedJob.createdAt ? new Date(selectedJob.createdAt).toLocaleDateString('vi-VN') : '-'}
                    </div>
                  </div>
                  <div className="ad-job-meta-item">
                    <div className="ad-job-meta-label">Địa điểm</div>
                    <div className="ad-job-meta-value">
                      {formatLocationValue(selectedJob.location)}
                    </div>
                  </div>
                  <div className="ad-job-meta-item">
                    <div className="ad-job-meta-label">Kinh nghiệm</div>
                    <div className="ad-job-meta-value">
                      {formatExperienceValue(selectedJob.experience)}
                    </div>
                  </div>
                  <div className="ad-job-meta-item">
                    <div className="ad-job-meta-label">Mã tin</div>
                    <div className="ad-job-meta-value" style={{ fontFamily: 'monospace', fontSize: '12.5px' }}>
                      {jid}
                    </div>
                  </div>
                </div>

                {Array.isArray(selectedJob.skills) && selectedJob.skills.length > 0 && (
                  <div>
                    <div className="ad-job-section-title">Kỹ năng yêu cầu</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                      {selectedJob.skills.map((skill, idx) => (
                        <span key={idx} className="ad-job-skill-chip">
                          {formatTextItem(skill)}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {selectedJob.description && (
                  <div>
                    <div className="ad-job-section-title">Mô tả công việc</div>
                    <div style={{ fontSize: '13.5px', color: '#334155', lineHeight: 1.65, whiteSpace: 'pre-line' }}>
                      {typeof selectedJob.description === 'string'
                        ? selectedJob.description
                        : formatTextItem(selectedJob.description)}
                    </div>
                  </div>
                )}

                {Array.isArray(selectedJob.requirements) && selectedJob.requirements.length > 0 && (
                  <div>
                    <div className="ad-job-section-title">Yêu cầu ứng viên</div>
                    <ul style={{ margin: 0, paddingLeft: '20px', fontSize: '13.5px', color: '#334155', lineHeight: 1.7 }}>
                      {selectedJob.requirements.map((req, idx) => (
                        <li key={idx}>{formatTextItem(req)}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {Array.isArray(selectedJob.benefits) && selectedJob.benefits.length > 0 && (
                  <div>
                    <div className="ad-job-section-title">Quyền lợi</div>
                    <ul style={{ margin: 0, paddingLeft: '20px', fontSize: '13.5px', color: '#334155', lineHeight: 1.7 }}>
                      {selectedJob.benefits.map((b, idx) => (
                        <li key={idx}>{formatTextItem(b)}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <div className="ad-job-modal-footer">
                <button type="button" className="ad-btn" onClick={() => setSelectedJob(null)}>
                  Đóng
                </button>
                {mod === 'PENDING' && (
                  <button
                    type="button"
                    className="ad-btn ad-btn-primary"
                    disabled={updatingId === jid}
                    onClick={() => handleModerate(jid, 'APPROVED')}
                  >
                    {updatingId === jid ? 'Đang xử lý...' : 'Duyệt tin'}
                  </button>
                )}
                {mod === 'SUSPENDED' ? (
                  <button
                    type="button"
                    className="ad-btn ad-btn-primary"
                    disabled={updatingId === jid}
                    onClick={() => handleModerate(jid, 'APPROVED')}
                  >
                    {updatingId === jid ? 'Đang xử lý...' : 'Duyệt mở lại'}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="ad-btn ad-btn-danger-outline"
                    disabled={updatingId === jid}
                    onClick={() => openSuspendModal(selectedJob)}
                  >
                    Tạm khóa tin
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {suspendTarget && (() => {
        const jid = suspendTarget.jobId || suspendTarget.id;
        return (
          <div
            className="ad-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Xác nhận tạm khóa tin tuyển dụng"
            onClick={() => setSuspendTarget(null)}
          >
            <div className="ad-modal" style={{ maxWidth: '540px' }} onClick={(e) => e.stopPropagation()}>
              <h2 style={{ margin: '0 0 8px 0', fontSize: '18px', fontWeight: 800, color: '#0f172a' }}>
                Tạm khóa tin tuyển dụng
              </h2>
              <p style={{ margin: '0 0 14px 0', fontSize: '13.5px', color: '#475569', lineHeight: 1.5 }}>
                Tin <strong>{suspendTarget.title}</strong> ({suspendTarget.companyName}) sẽ bị ẩn khỏi cổng việc làm và nhà tuyển dụng sẽ nhận được lý do tạm khóa bên dưới.
              </p>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '12px' }}>
                {SUSPEND_REASON_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className="ad-btn"
                    style={{ fontSize: '12px', padding: '5px 10px' }}
                    onClick={() => setSuspendReason(preset)}
                  >
                    {preset}
                  </button>
                ))}
              </div>

              <label
                htmlFor="ad-suspend-reason"
                style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: '#0f172a', marginBottom: '6px' }}
              >
                Lý do tạm khóa
              </label>
              <textarea
                id="ad-suspend-reason"
                className="ad-input"
                rows={3}
                value={suspendReason}
                onChange={(e) => setSuspendReason(e.target.value)}
                placeholder="Nhập lý do tạm khóa để nhà tuyển dụng nắm thông tin chỉnh sửa..."
                style={{ width: '100%', minWidth: 'unset', resize: 'vertical', lineHeight: 1.5 }}
              />

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '18px' }}>
                <button
                  type="button"
                  className="ad-btn"
                  disabled={updatingId === jid}
                  onClick={() => setSuspendTarget(null)}
                >
                  Hủy
                </button>
                <button
                  type="button"
                  className="ad-btn ad-btn-danger"
                  disabled={updatingId === jid || !suspendReason.trim()}
                  onClick={() => handleModerate(jid, 'SUSPENDED', suspendReason.trim())}
                >
                  {updatingId === jid ? 'Đang xử lý...' : 'Xác nhận tạm khóa'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
