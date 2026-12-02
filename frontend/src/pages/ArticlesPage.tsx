import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../services/api';
import type { CmsArticleCategory, CmsArticleItem } from '../types';
import '../styles/cms-pages.css';

interface ArticlesPageProps {
  category: CmsArticleCategory;
}

const PAGE_SIZE = 3;

function estimateReadingMinutes(content: string): number {
  const words = (content || '').trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 220));
}

export const ArticlesPage: React.FC<ArticlesPageProps> = ({ category }) => {
  const [articles, setArticles] = useState<CmsArticleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedTag, setSelectedTag] = useState<string>('ALL');
  const [currentPage, setCurrentPage] = useState(1);
  const [readingArticle, setReadingArticle] = useState<CmsArticleItem | null>(null);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    setSelectedTag('ALL');
    setSearch('');
    setCurrentPage(1);
    setReadingArticle(null);
    api
      .getPublicArticles(category)
      .then((items) => {
        if (mounted) setArticles(Array.isArray(items) ? items : []);
      })
      .catch(() => {
        if (mounted) setArticles([]);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [category]);

  useEffect(() => {
    if (!readingArticle) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setReadingArticle(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [readingArticle]);

  const handleOpenArticle = (art: CmsArticleItem) => {
    const optimisticCount = Number(art.viewCount || 0) + 1;
    setReadingArticle({ ...art, viewCount: optimisticCount });
    setArticles((prev) =>
      prev.map((item) =>
        item.articleId === art.articleId ? { ...item, viewCount: optimisticCount } : item
      )
    );

    api
      .incrementArticleView(art.articleId)
      .then((res) => {
        if (typeof res?.viewCount !== 'number') return;
        setArticles((prev) =>
          prev.map((item) =>
            item.articleId === art.articleId ? { ...item, viewCount: res.viewCount } : item
          )
        );
        setReadingArticle((prev) =>
          prev && prev.articleId === art.articleId ? { ...prev, viewCount: res.viewCount } : prev
        );
      })
      .catch(() => {
        // Keep optimistic count if view increment fails transiently
      });
  };

  const allTags = Array.from(
    new Set(articles.flatMap((a) => (Array.isArray(a.tags) ? a.tags : [])))
  ).slice(0, 12);

  const q = search.trim().toLowerCase();
  const filtered = articles.filter((a) => {
    if (selectedTag !== 'ALL' && !(a.tags || []).includes(selectedTag)) return false;
    if (!q) return true;
    return (
      a.title.toLowerCase().includes(q) ||
      (a.summary || '').toLowerCase().includes(q) ||
      (a.tags || []).some((t) => t.toLowerCase().includes(q))
    );
  });

  const isBlog = category === 'BLOG';
  const categoryName = isBlog ? 'Blog' : 'Cẩm nang';
  const pageTitle = isBlog ? 'Blog Công nghệ & Tuyển dụng' : 'Cẩm nang Nghề nghiệp & CV';
  const pageDesc = isBlog
    ? 'Phân tích xu hướng thị trường nhân sự IT, kiến trúc Cloud Serverless và ứng dụng AI trong tuyển dụng.'
    : 'Hướng dẫn viết CV chuẩn ATS, kinh nghiệm vượt qua đánh giá AI Rubric và bộ câu hỏi phỏng vấn thực chiến.';

  const showFeatured = !q && selectedTag === 'ALL' && filtered.length > 1;
  const featuredArticle = showFeatured ? filtered[0] : null;
  const gridArticles = showFeatured ? filtered.slice(1) : filtered;

  const totalPages = Math.max(1, Math.ceil(gridArticles.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;
  const paginatedGridArticles = gridArticles.slice(startIdx, startIdx + PAGE_SIZE);

  return (
    <div className="cms-page-root">
      <section className="cms-hero">
        <div className="cms-hero-inner">
          <div>
            <div className="cms-breadcrumb">
              <Link to="/">Trang chủ</Link>
              <span>/</span>
              <span>{categoryName}</span>
            </div>
            <h1 className="cms-hero-title">{pageTitle}</h1>
            <p className="cms-hero-desc">{pageDesc}</p>
          </div>

          <div className="cms-hero-search-wrap">
            <input
              type="text"
              className="cms-hero-search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setCurrentPage(1);
              }}
              placeholder={`Tìm bài viết ${categoryName.toLowerCase()} theo tiêu đề hoặc từ khóa...`}
            />
          </div>
        </div>
      </section>

      <main className="cms-container">
        <div className="cms-tags-bar">
          <div className="cms-tags-list">
            <button
              type="button"
              className={`cms-tag-btn ${selectedTag === 'ALL' ? 'active' : ''}`}
              onClick={() => {
                setSelectedTag('ALL');
                setCurrentPage(1);
              }}
            >
              Tất cả
            </button>
            {allTags.map((tag) => (
              <button
                key={tag}
                type="button"
                className={`cms-tag-btn ${selectedTag === tag ? 'active' : ''}`}
                onClick={() => {
                  setSelectedTag(tag);
                  setCurrentPage(1);
                }}
              >
                {tag}
              </button>
            ))}
          </div>
          {!loading && (
            <div className="cms-count-note">
              {filtered.length} bài viết
            </div>
          )}
        </div>

        {loading && (
          <div className="cms-card" style={{ textAlign: 'center', color: '#64748b' }}>
            Đang tải danh sách bài viết...
          </div>
        )}

        {!loading && filtered.length === 0 && (
          <div className="cms-card" style={{ textAlign: 'center', color: '#64748b', padding: '40px 24px' }}>
            <div style={{ fontWeight: 700, color: '#0f172a', marginBottom: '6px' }}>
              Không tìm thấy bài viết phù hợp
            </div>
            <div style={{ fontSize: '13.5px', marginBottom: '16px' }}>
              Thử thay đổi từ khóa tìm kiếm hoặc chọn lại chủ đề.
            </div>
            {(q || selectedTag !== 'ALL') && (
              <button
                type="button"
                className="cms-btn-secondary"
                onClick={() => {
                  setSearch('');
                  setSelectedTag('ALL');
                }}
              >
                Xóa bộ lọc
              </button>
            )}
          </div>
        )}

        {!loading && featuredArticle && (
          <article
            className="cms-featured-card"
            onClick={() => handleOpenArticle(featuredArticle)}
          >
            <div className="cms-featured-main">
              <div>
                <span className="cms-kicker">Bài viết nổi bật · {categoryName}</span>
                <h2 className="cms-featured-title">{featuredArticle.title}</h2>
                {featuredArticle.summary && (
                  <p className="cms-featured-summary">{featuredArticle.summary}</p>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                {Array.isArray(featuredArticle.tags) && featuredArticle.tags.length > 0 && (
                  <div className="cms-chip-row">
                    {featuredArticle.tags.slice(0, 4).map((t) => (
                      <span key={t} className="cms-chip">
                        {t}
                      </span>
                    ))}
                  </div>
                )}
                <button type="button" className="cms-featured-cta">
                  Đọc bài viết
                </button>
              </div>
            </div>

            <div className="cms-featured-aside">
              <div>
                <div style={{ fontSize: '11.5px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: '#acf1d7' }}>
                  Thông tin xuất bản
                </div>
                <div style={{ fontSize: '18px', fontWeight: 800, marginTop: '8px', lineHeight: 1.4 }}>
                  {featuredArticle.authorName || 'Ban biên tập CloudJob'}
                </div>
              </div>

              <div style={{ borderTop: '1px solid rgba(255, 255, 255, 0.16)', paddingTop: '14px', display: 'flex', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', fontSize: '13px', color: 'rgba(255, 255, 255, 0.9)' }}>
                <span>
                  {featuredArticle.updatedAt
                    ? new Date(featuredArticle.updatedAt).toLocaleDateString('vi-VN')
                    : ''}
                </span>
                <span>
                  {estimateReadingMinutes(featuredArticle.content)} phút đọc ·{' '}
                  {featuredArticle.viewCount ?? 0} lượt xem
                </span>
              </div>
            </div>
          </article>
        )}

        {!loading && paginatedGridArticles.length > 0 && (
          <>
            <div className="cms-article-grid">
              {paginatedGridArticles.map((art) => (
                <article
                  key={art.articleId}
                  className="cms-article-card"
                  onClick={() => handleOpenArticle(art)}
                >
                  <div>
                    <div className="cms-article-meta">
                      {categoryName} ·{' '}
                      {art.updatedAt ? new Date(art.updatedAt).toLocaleDateString('vi-VN') : ''} ·{' '}
                      {estimateReadingMinutes(art.content)} phút đọc · {art.viewCount ?? 0} lượt xem
                    </div>
                    <h2 className="cms-article-title">{art.title}</h2>
                    {art.summary && <p className="cms-article-summary">{art.summary}</p>}
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    {Array.isArray(art.tags) && art.tags.length > 0 && (
                      <div className="cms-chip-row">
                        {art.tags.slice(0, 3).map((t) => (
                          <span key={t} className="cms-chip">
                            {t}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="cms-read-more">Đọc chi tiết</div>
                  </div>
                </article>
              ))}
            </div>

            {gridArticles.length > PAGE_SIZE && (
              <div className="cms-pagination">
                <span>
                  Hiển thị {startIdx + 1}–{Math.min(startIdx + PAGE_SIZE, gridArticles.length)} trên tổng{' '}
                  {gridArticles.length} bài viết
                </span>
                <div className="cms-pagination-controls">
                  <button
                    type="button"
                    className="cms-page-btn"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  >
                    Trước
                  </button>
                  {Array.from({ length: totalPages }, (_, idx) => idx + 1).map((page) => (
                    <button
                      key={page}
                      type="button"
                      className={`cms-page-btn ${page === safePage ? 'active' : ''}`}
                      onClick={() => setCurrentPage(page)}
                    >
                      {page}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="cms-page-btn"
                    disabled={safePage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Sau
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </main>

      {readingArticle && (
        <div
          className="cms-reader-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setReadingArticle(null)}
        >
          <div className="cms-reader-modal" onClick={(e) => e.stopPropagation()}>
            <div className="cms-reader-header">
              <div>
                <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--color-primary, #095744)', marginBottom: '6px' }}>
                  {categoryName} · {readingArticle.authorName || 'Ban biên tập CloudJob'} ·{' '}
                  {readingArticle.updatedAt
                    ? new Date(readingArticle.updatedAt).toLocaleDateString('vi-VN')
                    : ''}{' '}
                  · {estimateReadingMinutes(readingArticle.content)} phút đọc ·{' '}
                  {readingArticle.viewCount ?? 0} lượt xem
                </div>
                <h2 style={{ margin: 0, fontSize: '21px', fontWeight: 800, color: '#0f172a', lineHeight: 1.35 }}>
                  {readingArticle.title}
                </h2>
              </div>
              <button
                type="button"
                className="cms-btn-secondary"
                onClick={() => setReadingArticle(null)}
              >
                Đóng
              </button>
            </div>

            <div className="cms-reader-body">
              {readingArticle.summary && (
                <div
                  style={{
                    padding: '14px 16px',
                    backgroundColor: '#f8fafc',
                    borderLeft: '3px solid var(--color-primary, #095744)',
                    borderRadius: '6px',
                    marginBottom: '18px',
                    fontWeight: 500,
                    color: '#334155',
                    fontSize: '14.5px'
                  }}
                >
                  {readingArticle.summary}
                </div>
              )}
              {readingArticle.content}
            </div>

            <div className="cms-reader-footer">
              <div className="cms-chip-row">
                {(readingArticle.tags || []).map((t) => (
                  <span key={t} className="cms-chip">
                    {t}
                  </span>
                ))}
              </div>
              <button
                type="button"
                className="cms-btn-secondary"
                onClick={() => setReadingArticle(null)}
              >
                Quay lại danh sách
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
