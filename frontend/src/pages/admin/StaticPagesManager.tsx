import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../services/api';
import { useSiteConfig } from '../../context/SiteConfigContext';
import type { CmsArticleCategory, CmsArticleItem, CmsContactData } from '../../types';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';

type CmsTab = 'contact' | 'blog' | 'handbook';
type ArticleStatusFilter = 'ALL' | 'PUBLISHED' | 'SCHEDULED' | 'DRAFT';

const PAGE_SIZE = 10;

const DEFAULT_CONTACT: CmsContactData = {
  title: 'Liên hệ CloudJob',
  subtitle: 'Đội ngũ hỗ trợ ứng viên và doanh nghiệp tuyển dụng',
  companyName: 'Nền tảng Tuyển dụng CloudJob',
  email: 'support@cloudjob.vn',
  hotline: '1900 6868',
  address: 'Tầng 12, Tòa nhà Công nghệ, Quận 1, TP. Hồ Chí Minh',
  workingHours: 'Thứ 2 - Thứ 6: 08:30 - 17:30',
  responseSla: '24h',
  note: 'Đối với yêu cầu doanh nghiệp hoặc hợp tác tích hợp, vui lòng gửi email kèm thông tin công ty.'
};

interface ArticleFormState {
  editingId: string | null;
  category: CmsArticleCategory;
  title: string;
  slug: string;
  summary: string;
  content: string;
  tagsText: string;
  status: 'PUBLISHED' | 'SCHEDULED' | 'DRAFT';
  publishAt: string;
  authorName: string;
}

const EMPTY_ARTICLE_FORM: ArticleFormState = {
  editingId: null,
  category: 'BLOG',
  title: '',
  slug: '',
  summary: '',
  content: '',
  tagsText: '',
  status: 'PUBLISHED',
  publishAt: '',
  authorName: 'Ban biên tập CloudJob'
};

function toLocalDateTimeInput(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function slugifyVi(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

export const StaticPagesManager: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { applyLocalContact } = useSiteConfig();
  const rawTab = searchParams.get('tab');
  const initialTab: CmsTab = rawTab === 'blog' ? 'blog' : rawTab === 'handbook' ? 'handbook' : 'contact';

  const [activeTab, setActiveTabState] = useState<CmsTab>(initialTab);
  const [contact, setContact] = useState<CmsContactData>(DEFAULT_CONTACT);
  const [articles, setArticles] = useState<CmsArticleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<ArticleStatusFilter>('ALL');
  const [currentPage, setCurrentPage] = useState(1);

  const [isArticleModalOpen, setIsArticleModalOpen] = useState(false);
  const [articleForm, setArticleForm] = useState<ArticleFormState>(EMPTY_ARTICLE_FORM);
  const [previewArticle, setPreviewArticle] = useState<CmsArticleItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CmsArticleItem | null>(null);

  useEffect(() => {
    const t = searchParams.get('tab');
    const next: CmsTab = t === 'blog' ? 'blog' : t === 'handbook' ? 'handbook' : 'contact';
    setActiveTabState(next);
    setCurrentPage(1);
  }, [searchParams]);

  const setActiveTab = (tab: CmsTab) => {
    setActiveTabState(tab);
    setCurrentPage(1);
    setNotice(null);
    setError(null);
    setSearchParams(tab === 'contact' ? {} : { tab }, { replace: true });
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [c, a] = await Promise.all([api.getAdminContactPage(), api.getAdminArticles()]);
      if (c) setContact({ ...DEFAULT_CONTACT, ...c });
      setArticles(Array.isArray(a) ? a : []);
    } catch (err: any) {
      setError(err?.message || 'Không thể tải dữ liệu cấu hình trang tĩnh.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSaveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    setError(null);
    try {
      const saved = await api.updateAdminContactPage(contact);
      const next = { ...DEFAULT_CONTACT, ...saved };
      setContact(next);
      applyLocalContact(next);
      setNotice('Đã lưu nội dung trang Liên hệ thành công.');
    } catch (err: any) {
      setError(err?.message || 'Lưu thông tin Liên hệ thất bại.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaultContact = async () => {
    setSaving(true);
    setNotice(null);
    setError(null);
    try {
      const saved = await api.updateAdminContactPage(DEFAULT_CONTACT);
      const next = { ...DEFAULT_CONTACT, ...saved };
      setContact(next);
      applyLocalContact(next);
      setNotice('Đã khôi phục thông tin trang Liên hệ về mặc định.');
    } catch (err: any) {
      setError(err?.message || 'Không thể khôi phục thông tin trang Liên hệ.');
    } finally {
      setSaving(false);
    }
  };

  const openCreateModal = (cat: CmsArticleCategory) => {
    setArticleForm({
      ...EMPTY_ARTICLE_FORM,
      category: cat
    });
    setIsArticleModalOpen(true);
  };

  const openEditModal = (item: CmsArticleItem) => {
    setArticleForm({
      editingId: item.articleId,
      category: item.category,
      title: item.title,
      slug: item.slug,
      summary: item.summary || '',
      content: item.content,
      tagsText: Array.isArray(item.tags) ? item.tags.join(', ') : '',
      status: item.status,
      publishAt: toLocalDateTimeInput(item.publishAt),
      authorName: item.authorName || 'Ban biên tập CloudJob'
    });
    setIsArticleModalOpen(true);
  };

  const handleSaveArticle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!articleForm.title.trim() || !articleForm.content.trim()) {
      setError('Vui lòng nhập đầy đủ tiêu đề và nội dung bài viết.');
      return;
    }
    if (articleForm.status === 'SCHEDULED' && !articleForm.publishAt) {
      setError('Vui lòng chọn thời điểm hẹn giờ xuất bản.');
      return;
    }
    setSaving(true);
    setNotice(null);
    setError(null);
    const payload = {
      category: articleForm.category,
      title: articleForm.title.trim(),
      slug: articleForm.slug.trim() || slugifyVi(articleForm.title),
      summary: articleForm.summary.trim(),
      content: articleForm.content.trim(),
      tags: articleForm.tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      status: articleForm.status,
      publishAt:
        articleForm.status === 'SCHEDULED' && articleForm.publishAt
          ? new Date(articleForm.publishAt).toISOString()
          : '',
      authorName: articleForm.authorName.trim() || 'Ban biên tập CloudJob'
    };

    try {
      if (articleForm.editingId) {
        await api.updateAdminArticle(articleForm.editingId, payload);
        setNotice(`Đã cập nhật bài viết "${payload.title}".`);
      } else {
        await api.createAdminArticle(payload);
        setNotice(`Đã tạo bài viết mới "${payload.title}".`);
      }
      setIsArticleModalOpen(false);
      await loadAll();
    } catch (err: any) {
      setError(err?.message || 'Không thể lưu bài viết.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleArticleStatus = async (item: CmsArticleItem) => {
    const nextStatus = item.status === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED';
    setSaving(true);
    setNotice(null);
    setError(null);
    try {
      const updated = await api.updateAdminArticle(item.articleId, { status: nextStatus });
      setPreviewArticle((prev) => (prev && prev.articleId === item.articleId ? updated : prev));
      setNotice(
        `Đã chuyển bài viết "${item.title}" sang trạng thái ${
          nextStatus === 'PUBLISHED' ? 'Đã xuất bản' : 'Bản nháp'
        }.`
      );
      await loadAll();
    } catch (err: any) {
      setError(err?.message || 'Không thể đổi trạng thái bài viết.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    setNotice(null);
    setError(null);
    try {
      await api.deleteAdminArticle(deleteTarget.articleId);
      setNotice(`Đã xóa bài viết "${deleteTarget.title}".`);
      setDeleteTarget(null);
      await loadAll();
    } catch (err: any) {
      setError(err?.message || 'Không thể xóa bài viết.');
    } finally {
      setSaving(false);
    }
  };

  const currentCategory: CmsArticleCategory = activeTab === 'handbook' ? 'HANDBOOK' : 'BLOG';
  const blogCount = articles.filter((a) => a.category === 'BLOG').length;
  const handbookCount = articles.filter((a) => a.category === 'HANDBOOK').length;

  const q = search.trim().toLowerCase();
  const filteredArticles = articles.filter((a) => {
    if (a.category !== currentCategory) return false;
    if (statusFilter !== 'ALL' && a.status !== statusFilter) return false;
    if (!q) return true;
    return (
      a.title.toLowerCase().includes(q) ||
      (a.summary || '').toLowerCase().includes(q) ||
      (a.tags || []).some((t) => t.toLowerCase().includes(q))
    );
  });

  const totalPages = Math.max(1, Math.ceil(filteredArticles.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;
  const paginatedArticles = filteredArticles.slice(startIdx, startIdx + PAGE_SIZE);

  return (
    <div>
      <AdminPageHeader title="Cấu hình trang tĩnh" subtitle="Quản lý nội dung hiển thị tại các trang Liên hệ, Blog và Cẩm nang nghề nghiệp." breadcrumbs={['Quản trị', 'Cấu hình hệ thống', 'Cấu hình trang tĩnh']} />
      <div className="ad-topbar ad-cms-toolbar">
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          <div className="ad-segmented" role="tablist" aria-label="Chọn trang tĩnh">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'contact'}
              className={`ad-seg-btn ${activeTab === 'contact' ? 'active' : ''}`}
              onClick={() => setActiveTab('contact')}
            >
              Liên hệ
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'blog'}
              className={`ad-seg-btn ${activeTab === 'blog' ? 'active' : ''}`}
              onClick={() => setActiveTab('blog')}
            >
              Blog ({blogCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'handbook'}
              className={`ad-seg-btn ${activeTab === 'handbook' ? 'active' : ''}`}
              onClick={() => setActiveTab('handbook')}
            >
              Cẩm nang ({handbookCount})
            </button>
          </div>
          <button type="button" className="ad-btn" onClick={loadAll} disabled={loading}>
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

      {loading && <div className="ad-card">Đang tải dữ liệu trang tĩnh...</div>}

      {!loading && activeTab === 'contact' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(340px, 100%), 1fr))', gap: '20px' }}>
          <form className="ad-card" onSubmit={handleSaveContact}>
            <h2 style={{ margin: '0 0 16px 0', fontSize: '16px', fontWeight: 800 }}>
              Thông tin trang Liên hệ
            </h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: '14px' }}>
              <div>
                <label className="ad-form-label">Tiêu đề trang</label>
                <input
                  type="text"
                  className="ad-input"
                  style={{ width: '100%', minWidth: 'unset' }}
                  value={contact.title}
                  onChange={(e) => setContact({ ...contact, title: e.target.value })}
                  required
                />
              </div>
              <div>
                <label className="ad-form-label">Tên đơn vị</label>
                <input
                  type="text"
                  className="ad-input"
                  style={{ width: '100%', minWidth: 'unset' }}
                  value={contact.companyName}
                  onChange={(e) => setContact({ ...contact, companyName: e.target.value })}
                  required
                />
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <label className="ad-form-label">Mô tả ngắn</label>
                <input
                  type="text"
                  className="ad-input"
                  style={{ width: '100%', minWidth: 'unset' }}
                  value={contact.subtitle}
                  onChange={(e) => setContact({ ...contact, subtitle: e.target.value })}
                />
              </div>
              <div>
                <label className="ad-form-label">Email hỗ trợ</label>
                <input
                  type="email"
                  className="ad-input"
                  style={{ width: '100%', minWidth: 'unset' }}
                  value={contact.email}
                  onChange={(e) => setContact({ ...contact, email: e.target.value })}
                  required
                />
              </div>
              <div>
                <label className="ad-form-label">Hotline</label>
                <input
                  type="text"
                  className="ad-input"
                  style={{ width: '100%', minWidth: 'unset' }}
                  value={contact.hotline}
                  onChange={(e) => setContact({ ...contact, hotline: e.target.value })}
                  required
                />
              </div>
              <div>
                <label className="ad-form-label">Giờ làm việc</label>
                <input
                  type="text"
                  className="ad-input"
                  style={{ width: '100%', minWidth: 'unset' }}
                  value={contact.workingHours}
                  onChange={(e) => setContact({ ...contact, workingHours: e.target.value })}
                />
              </div>
              <div>
                <label className="ad-form-label">Thời gian phản hồi dự kiến</label>
                <input
                  type="text"
                  className="ad-input"
                  style={{ width: '100%', minWidth: 'unset' }}
                  value={contact.responseSla}
                  onChange={(e) => setContact({ ...contact, responseSla: e.target.value })}
                />
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <label className="ad-form-label">Địa chỉ văn phòng</label>
                <input
                  type="text"
                  className="ad-input"
                  style={{ width: '100%', minWidth: 'unset' }}
                  value={contact.address}
                  onChange={(e) => setContact({ ...contact, address: e.target.value })}
                />
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <label className="ad-form-label">Ghi chú bổ sung</label>
                <textarea
                  className="ad-input"
                  rows={3}
                  style={{ width: '100%', minWidth: 'unset', resize: 'vertical' }}
                  value={contact.note || ''}
                  onChange={(e) => setContact({ ...contact, note: e.target.value })}
                />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', marginTop: '18px' }}>
              <button
                type="button"
                className="ad-btn"
                disabled={saving}
                onClick={handleResetDefaultContact}
              >
                Khôi phục mặc định
              </button>
              <button type="submit" className="ad-btn ad-btn-primary" disabled={saving}>
                {saving ? 'Đang lưu...' : 'Lưu thay đổi'}
              </button>
            </div>
          </form>

          <div className="ad-card" style={{ alignSelf: 'start' }}>
            <div className="ad-stat-label" style={{ marginBottom: '12px' }}>
              Xem trước trang Liên hệ công khai (/lien-he)
            </div>
            <h3 style={{ margin: '0 0 6px 0', fontSize: '20px', fontWeight: 800, color: '#0f172a' }}>
              {contact.title}
            </h3>
            <p style={{ margin: '0 0 18px 0', fontSize: '13.5px', color: '#64748b' }}>
              {contact.subtitle}
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '13.5px', color: '#334155' }}>
              <div><strong>Đơn vị:</strong> {contact.companyName}</div>
              <div><strong>Email:</strong> {contact.email}</div>
              <div><strong>Hotline:</strong> {contact.hotline}</div>
              <div><strong>Địa chỉ:</strong> {contact.address}</div>
              <div><strong>Giờ làm việc:</strong> {contact.workingHours}</div>
              <div><strong>Cam kết phản hồi:</strong> {contact.responseSla}</div>
              {contact.note && (
                <div style={{ marginTop: '8px', padding: '12px', backgroundColor: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                  {contact.note}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {!loading && (activeTab === 'blog' || activeTab === 'handbook') && (
        <>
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
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                type="button"
                className={`ad-btn ${statusFilter === 'ALL' ? 'ad-btn-primary' : ''}`}
                style={{ padding: '6px 12px', fontSize: '12.5px' }}
                onClick={() => {
                  setStatusFilter('ALL');
                  setCurrentPage(1);
                }}
              >
                Tất cả
              </button>
              <button
                type="button"
                className={`ad-btn ${statusFilter === 'PUBLISHED' ? 'ad-btn-primary' : ''}`}
                style={{ padding: '6px 12px', fontSize: '12.5px' }}
                onClick={() => {
                  setStatusFilter('PUBLISHED');
                  setCurrentPage(1);
                }}
              >
                Đã xuất bản
              </button>
              <button
                type="button"
                className={`ad-btn ${statusFilter === 'SCHEDULED' ? 'ad-btn-primary' : ''}`}
                style={{ padding: '6px 12px', fontSize: '12.5px' }}
                onClick={() => {
                  setStatusFilter('SCHEDULED');
                  setCurrentPage(1);
                }}
              >
                Hẹn giờ xuất bản
              </button>
              <button
                type="button"
                className={`ad-btn ${statusFilter === 'DRAFT' ? 'ad-btn-primary' : ''}`}
                style={{ padding: '6px 12px', fontSize: '12.5px' }}
                onClick={() => {
                  setStatusFilter('DRAFT');
                  setCurrentPage(1);
                }}
              >
                Bản nháp
              </button>
            </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                type="text"
                className="ad-input"
                placeholder={activeTab === 'blog' ? 'Tìm bài viết Blog...' : 'Tìm bài viết Cẩm nang...'}
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setCurrentPage(1);
                }}
                style={{ minWidth: 0, width: 'min(280px, 100%)', flex: '1 1 220px' }}
              />
              <button
                type="button"
                className="ad-btn ad-btn-primary"
                onClick={() => openCreateModal(currentCategory)}
              >
                Thêm bài viết mới
              </button>
            </div>
          </div>

          <div className="ad-table-wrap">
            <table className="ad-table">
              <thead>
                <tr>
                  <th style={{ minWidth: '280px', maxWidth: '360px' }}>Tiêu đề bài viết</th>
                  <th style={{ whiteSpace: 'nowrap' }}>Tác giả</th>
                  <th style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>Lượt xem</th>
                  <th style={{ whiteSpace: 'nowrap' }}>Trạng thái</th>
                  <th style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>Cập nhật</th>
                  <th style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {paginatedArticles.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: '32px 16px', color: '#64748b' }}>
                      Chưa có bài viết nào trong mục này. Nhấn "Thêm bài viết mới" để bắt đầu.
                    </td>
                  </tr>
                ) : (
                  paginatedArticles.map((art) => {
                    const isScheduledPast =
                      art.status === 'SCHEDULED' &&
                      art.publishAt &&
                      !Number.isNaN(Date.parse(art.publishAt)) &&
                      Date.parse(art.publishAt) <= Date.now();
                    return (
                    <tr
                      key={art.articleId}
                      onClick={() => setPreviewArticle(art)}
                      style={{ cursor: 'pointer' }}
                    >
                      <td>
                        <div style={{ fontWeight: 700, color: '#095744', fontSize: '13.5px', lineHeight: 1.4 }}>
                          {art.title}
                        </div>
                        <div
                          title={`/${art.slug}`}
                          style={{
                            fontSize: '11.5px',
                            color: '#64748b',
                            fontFamily: 'monospace',
                            marginTop: '2px',
                            maxWidth: '320px',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap'
                          }}
                        >
                          /{art.slug}
                        </div>
                      </td>
                      <td style={{ color: '#334155', whiteSpace: 'nowrap' }}>
                        {art.authorName || 'Ban biên tập CloudJob'}
                      </td>
                      <td style={{ textAlign: 'center', fontWeight: 700, color: 'var(--color-primary)', fontVariantNumeric: 'tabular-nums' }}>
                        {art.viewCount ?? 0}
                      </td>
                      <td>
                        <span
                          className={`ad-badge ${
                            art.status === 'PUBLISHED' || isScheduledPast ? 'ad-badge-ok' : 'ad-badge-warn'
                          }`}
                        >
                          {art.status === 'PUBLISHED'
                            ? 'Đã xuất bản'
                            : art.status === 'SCHEDULED'
                            ? isScheduledPast
                              ? 'Đã xuất bản (theo lịch)'
                              : 'Hẹn giờ xuất bản'
                            : 'Bản nháp'}
                        </span>
                        {art.status === 'SCHEDULED' && art.publishAt && (
                          <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '4px', whiteSpace: 'nowrap' }}>
                            {new Date(art.publishAt).toLocaleString('vi-VN', {
                              hour: '2-digit',
                              minute: '2-digit',
                              day: '2-digit',
                              month: '2-digit',
                              year: 'numeric'
                            })}
                          </div>
                        )}
                      </td>
                      <td style={{ textAlign: 'center', fontSize: '12.5px', color: '#475569', whiteSpace: 'nowrap' }}>
                        {art.updatedAt ? new Date(art.updatedAt).toLocaleDateString('vi-VN') : '-'}
                      </td>
                      <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: 'inline-flex', gap: '6px', justifyContent: 'flex-end', alignItems: 'center' }}>
                          <button
                            type="button"
                            className="ad-btn"
                            style={{ minWidth: '84px', textAlign: 'center' }}
                            onClick={() => openEditModal(art)}
                          >
                            Chỉnh sửa
                          </button>
                          <button
                            type="button"
                            className="ad-btn"
                            style={{ minWidth: '104px', textAlign: 'center' }}
                            disabled={saving}
                            onClick={() => handleToggleArticleStatus(art)}
                          >
                            {art.status === 'PUBLISHED' ? 'Chuyển nháp' : 'Xuất bản'}
                          </button>
                          <button
                            type="button"
                            className="ad-btn ad-btn-danger-outline"
                            style={{ minWidth: '58px', textAlign: 'center' }}
                            disabled={saving}
                            onClick={() => setDeleteTarget(art)}
                          >
                            Xóa
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                  })
                )}
              </tbody>
            </table>

            {filteredArticles.length > 0 && (
              <div className="ad-pagination">
                <span>
                  Hiển thị {startIdx + 1}–{Math.min(startIdx + PAGE_SIZE, filteredArticles.length)} trên tổng{' '}
                  {filteredArticles.length} bài viết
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
            )}
          </div>
        </>
      )}

      {isArticleModalOpen && (
        <div
          className="ad-modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setIsArticleModalOpen(false)}
        >
          <form
            className="ad-job-modal"
            style={{ maxWidth: '720px' }}
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveArticle}
          >
            <div className="ad-job-modal-header">
              <div>
                <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 800 }}>
                  {articleForm.editingId ? 'Chỉnh sửa bài viết' : 'Thêm bài viết mới'}
                </h2>
                <div style={{ fontSize: '12.5px', color: '#64748b', marginTop: '2px' }}>
                  Danh mục: {articleForm.category === 'BLOG' ? 'Blog' : 'Cẩm nang nghề nghiệp'}
                </div>
              </div>
              <button type="button" className="ad-btn" onClick={() => setIsArticleModalOpen(false)}>
                Đóng
              </button>
            </div>

            <div className="ad-job-modal-body">
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: '12px' }}>
                <div style={{ gridColumn: '1 / -1' }}>
                  <label className="ad-form-label">Tiêu đề bài viết</label>
                  <input
                    type="text"
                    className="ad-input"
                    style={{ width: '100%', minWidth: 'unset' }}
                    value={articleForm.title}
                    onChange={(e) => {
                      const nextTitle = e.target.value;
                      setArticleForm((prev) => ({
                        ...prev,
                        title: nextTitle,
                        slug: prev.editingId ? prev.slug : slugifyVi(nextTitle)
                      }));
                    }}
                    required
                  />
                </div>
                <div>
                  <label className="ad-form-label">Đường dẫn (Slug)</label>
                  <input
                    type="text"
                    className="ad-input"
                    style={{ width: '100%', minWidth: 'unset', fontFamily: 'monospace' }}
                    value={articleForm.slug}
                    onChange={(e) => setArticleForm({ ...articleForm, slug: e.target.value })}
                  />
                </div>
                <div>
                  <label className="ad-form-label">Trạng thái hiển thị</label>
                  <select
                    className="ad-input"
                    style={{ width: '100%', minWidth: 'unset' }}
                    value={articleForm.status}
                    onChange={(e) =>
                      setArticleForm({
                        ...articleForm,
                        status: e.target.value as 'PUBLISHED' | 'SCHEDULED' | 'DRAFT'
                      })
                    }
                  >
                    <option value="PUBLISHED">Xuất bản ngay</option>
                    <option value="SCHEDULED">Hẹn giờ xuất bản</option>
                    <option value="DRAFT">Bản nháp</option>
                  </select>
                </div>
                {articleForm.status === 'SCHEDULED' && (
                  <div>
                    <label className="ad-form-label">Thời điểm xuất bản</label>
                    <input
                      type="datetime-local"
                      className="ad-input"
                      style={{ width: '100%', minWidth: 'unset' }}
                      value={articleForm.publishAt}
                      onChange={(e) => setArticleForm({ ...articleForm, publishAt: e.target.value })}
                      required
                    />
                  </div>
                )}
                <div>
                  <label className="ad-form-label">Tác giả</label>
                  <input
                    type="text"
                    className="ad-input"
                    style={{ width: '100%', minWidth: 'unset' }}
                    value={articleForm.authorName}
                    onChange={(e) => setArticleForm({ ...articleForm, authorName: e.target.value })}
                  />
                </div>
                <div>
                  <label className="ad-form-label">Thẻ từ khóa (phân cách bằng dấu phẩy)</label>
                  <input
                    type="text"
                    className="ad-input"
                    style={{ width: '100%', minWidth: 'unset' }}
                    placeholder="AWS, CV, Phỏng vấn"
                    value={articleForm.tagsText}
                    onChange={(e) => setArticleForm({ ...articleForm, tagsText: e.target.value })}
                  />
                </div>
                <div style={{ gridColumn: '1 / -1' }}>
                  <label className="ad-form-label">Tóm tắt ngắn</label>
                  <textarea
                    className="ad-input"
                    rows={2}
                    style={{ width: '100%', minWidth: 'unset', resize: 'vertical' }}
                    value={articleForm.summary}
                    onChange={(e) => setArticleForm({ ...articleForm, summary: e.target.value })}
                  />
                </div>
                <div style={{ gridColumn: '1 / -1' }}>
                  <label className="ad-form-label">Nội dung chi tiết</label>
                  <textarea
                    className="ad-input"
                    rows={8}
                    style={{ width: '100%', minWidth: 'unset', resize: 'vertical', lineHeight: 1.6 }}
                    value={articleForm.content}
                    onChange={(e) => setArticleForm({ ...articleForm, content: e.target.value })}
                    required
                  />
                </div>
              </div>
            </div>

            <div className="ad-job-modal-footer">
              <button type="button" className="ad-btn" onClick={() => setIsArticleModalOpen(false)}>
                Hủy
              </button>
              <button type="submit" className="ad-btn ad-btn-primary" disabled={saving}>
                {saving ? 'Đang lưu...' : articleForm.editingId ? 'Lưu cập nhật' : 'Tạo bài viết'}
              </button>
            </div>
          </form>
        </div>
      )}

      {previewArticle && (() => {
        const isScheduledPast =
          previewArticle.status === 'SCHEDULED' &&
          previewArticle.publishAt &&
          !Number.isNaN(Date.parse(previewArticle.publishAt)) &&
          Date.parse(previewArticle.publishAt) <= Date.now();
        return (
          <div
            className="ad-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Chi tiết bài viết"
            onClick={() => setPreviewArticle(null)}
          >
            <div className="ad-job-modal" onClick={(e) => e.stopPropagation()}>
              <div className="ad-job-modal-header">
                <div>
                  <h2 style={{ margin: 0, fontSize: '19px', fontWeight: 800, color: '#0f172a', lineHeight: 1.35 }}>
                    {previewArticle.title}
                  </h2>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', marginTop: '10px' }}>
                    <span className="ad-badge ad-badge-muted">
                      {previewArticle.category === 'BLOG' ? 'Blog' : 'Cẩm nang nghề nghiệp'}
                    </span>
                    <span
                      className={`ad-badge ${
                        previewArticle.status === 'PUBLISHED' || isScheduledPast ? 'ad-badge-ok' : 'ad-badge-warn'
                      }`}
                    >
                      {previewArticle.status === 'PUBLISHED'
                        ? 'Đã xuất bản'
                        : previewArticle.status === 'SCHEDULED'
                        ? isScheduledPast
                          ? 'Đã xuất bản (theo lịch)'
                          : 'Hẹn giờ xuất bản'
                        : 'Bản nháp'}
                    </span>
                  </div>
                </div>
                <button type="button" className="ad-btn" onClick={() => setPreviewArticle(null)}>
                  Đóng
                </button>
              </div>

              <div className="ad-job-modal-body">
                <div className="ad-job-meta-grid">
                  <div className="ad-job-meta-item">
                    <div className="ad-job-meta-label">Tác giả</div>
                    <div className="ad-job-meta-value">
                      {previewArticle.authorName || 'Ban biên tập CloudJob'}
                    </div>
                  </div>
                  <div className="ad-job-meta-item">
                    <div className="ad-job-meta-label">Lượt xem</div>
                    <div className="ad-job-meta-value" style={{ color: '#095744', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                      {previewArticle.viewCount ?? 0} lượt xem
                    </div>
                  </div>
                  <div className="ad-job-meta-item">
                    <div className="ad-job-meta-label">Cập nhật gần nhất</div>
                    <div className="ad-job-meta-value" style={{ fontVariantNumeric: 'tabular-nums' }}>
                      {previewArticle.updatedAt
                        ? new Date(previewArticle.updatedAt).toLocaleString('vi-VN')
                        : '-'}
                    </div>
                  </div>
                  <div className="ad-job-meta-item">
                    <div className="ad-job-meta-label">Lịch xuất bản</div>
                    <div className="ad-job-meta-value" style={{ fontVariantNumeric: 'tabular-nums' }}>
                      {previewArticle.status === 'SCHEDULED' && previewArticle.publishAt
                        ? new Date(previewArticle.publishAt).toLocaleString('vi-VN')
                        : previewArticle.status === 'PUBLISHED'
                        ? 'Xuất bản ngay'
                        : 'Chưa xuất bản'}
                    </div>
                  </div>
                  <div className="ad-job-meta-item">
                    <div className="ad-job-meta-label">Đường dẫn (Slug)</div>
                    <div className="ad-job-meta-value" style={{ fontFamily: 'monospace', fontSize: '12.5px' }}>
                      /{previewArticle.slug}
                    </div>
                  </div>
                  <div className="ad-job-meta-item">
                    <div className="ad-job-meta-label">Mã bài viết</div>
                    <div className="ad-job-meta-value" style={{ fontFamily: 'monospace', fontSize: '12.5px' }}>
                      {previewArticle.articleId}
                    </div>
                  </div>
                </div>

                {Array.isArray(previewArticle.tags) && previewArticle.tags.length > 0 && (
                  <div>
                    <div className="ad-job-section-title">Thẻ từ khóa</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                      {previewArticle.tags.map((tag, idx) => (
                        <span key={idx} className="ad-job-skill-chip">
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {previewArticle.summary && (
                  <div>
                    <div className="ad-job-section-title">Tóm tắt</div>
                    <div style={{ fontSize: '13.5px', color: '#334155', lineHeight: 1.65 }}>
                      {previewArticle.summary}
                    </div>
                  </div>
                )}

                <div>
                  <div className="ad-job-section-title">Nội dung bài viết</div>
                  <div style={{ fontSize: '13.5px', color: '#1e293b', lineHeight: 1.75, whiteSpace: 'pre-line' }}>
                    {previewArticle.content}
                  </div>
                </div>
              </div>

              <div className="ad-job-modal-footer">
                <button type="button" className="ad-btn" onClick={() => setPreviewArticle(null)}>
                  Đóng
                </button>
                <button
                  type="button"
                  className="ad-btn"
                  disabled={saving}
                  onClick={() => handleToggleArticleStatus(previewArticle)}
                >
                  {previewArticle.status === 'PUBLISHED' ? 'Chuyển nháp' : 'Xuất bản ngay'}
                </button>
                <button
                  type="button"
                  className="ad-btn ad-btn-primary"
                  onClick={() => {
                    const target = previewArticle;
                    setPreviewArticle(null);
                    openEditModal(target);
                  }}
                >
                  Chỉnh sửa bài viết
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {deleteTarget && (
        <div
          className="ad-modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setDeleteTarget(null)}
        >
          <div className="ad-modal" style={{ maxWidth: '460px' }} onClick={(e) => e.stopPropagation()}>
            <h2 style={{ margin: '0 0 8px 0', fontSize: '18px', fontWeight: 800 }}>Xác nhận xóa bài viết</h2>
            <p style={{ margin: '0 0 18px 0', fontSize: '13.5px', color: '#475569', lineHeight: 1.5 }}>
              Bạn có chắc chắn muốn xóa bài viết <strong>{deleteTarget.title}</strong>? Thao tác này không thể hoàn tác.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button type="button" className="ad-btn" onClick={() => setDeleteTarget(null)}>
                Hủy
              </button>
              <button
                type="button"
                className="ad-btn ad-btn-danger"
                disabled={saving}
                onClick={handleConfirmDelete}
              >
                {saving ? 'Đang xóa...' : 'Xác nhận xóa'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
