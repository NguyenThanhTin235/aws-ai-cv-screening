import React, { lazy, Suspense, useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useSiteConfig } from '../context/SiteConfigContext';
import { useNotifications } from '../context/NotificationContext';
import { NotificationCenterPanel } from '../components/common/NotificationCenterPanel';
import { AdminSkeleton } from '../components/admin/AdminSkeleton';
const AdminOverview = lazy(() => import('./admin/AdminOverview').then((module) => ({ default: module.AdminOverview })));
const TenantJobModeration = lazy(() => import('./admin/TenantJobModeration').then((module) => ({ default: module.TenantJobModeration })));
const StaticPagesManager = lazy(() => import('./admin/StaticPagesManager').then((module) => ({ default: module.StaticPagesManager })));
const SiteSettingsManager = lazy(() => import('./admin/SiteSettingsManager').then((module) => ({ default: module.SiteSettingsManager })));
const AccountManager = lazy(() => import('./admin/AccountManager').then((module) => ({ default: module.AccountManager })));
const RoleMatrixManager = lazy(() => import('./admin/RoleMatrixManager').then((module) => ({ default: module.RoleMatrixManager })));
const AuditLogViewer = lazy(() => import('./admin/AuditLogViewer').then((module) => ({ default: module.AuditLogViewer })));
const InfrastructureMonitor = lazy(() => import('./admin/InfrastructureMonitor').then((module) => ({ default: module.InfrastructureMonitor })));
import { Can } from '../components/common/Can';
import '../styles/rbac.css';
import '../styles/admin-portal.css';

const AccessDeniedCard: React.FC = () => (
  <section className="mon-panel mon-access-denied">
    <h2>Không có quyền truy cập</h2>
    <p>Tài khoản hiện tại chưa được cấp quyền cho phân hệ này. Nếu hệ thống mới cập nhật tính năng giám sát, hãy kiểm tra cấu hình vai trò hoặc triển khai phiên bản backend mới nhất.</p>
    <Link to="/admin" className="mon-button">Quay lại tổng quan</Link>
  </section>
);

export const AdminDashboard: React.FC = () => {
  const { user, logout } = useAuth();
  const { config } = useSiteConfig();
  const { unreadCount } = useNotifications();
  const navigate = useNavigate();
  const location = useLocation();
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [isSidebarHidden, setIsSidebarHidden] = useState(() => typeof window !== 'undefined' && window.localStorage.getItem('cloudjob-admin-sidebar-hidden') === 'true');
  const [isModerationOpen, setIsModerationOpen] = useState(location.pathname.startsWith('/admin/moderation'));
  const [isSystemOpen, setIsSystemOpen] = useState(location.pathname.startsWith('/admin/settings') || location.pathname.startsWith('/admin/cms'));
  const [isComplianceOpen, setIsComplianceOpen] = useState(['/admin/accounts', '/admin/roles', '/admin/audit-logs'].some((path) => location.pathname.startsWith(path)));

  useEffect(() => {
    if (['/admin/accounts', '/admin/roles', '/admin/audit-logs'].some((path) => location.pathname.startsWith(path))) setIsComplianceOpen(true);
    if (location.pathname.startsWith('/admin/moderation')) setIsModerationOpen(true);
    if (location.pathname.startsWith('/admin/settings') || location.pathname.startsWith('/admin/cms')) setIsSystemOpen(true);
  }, [location.pathname]);

  const toggleSidebar = () => setIsSidebarHidden((hidden) => {
    const next = !hidden;
    window.localStorage.setItem('cloudjob-admin-sidebar-hidden', String(next));
    return next;
  });

  const isCompaniesTab = location.pathname.startsWith('/admin/moderation') && new URLSearchParams(location.search).get('tab') === 'companies';
  const isJobsTab = location.pathname.startsWith('/admin/moderation') && !isCompaniesTab;

  const monitoringTab = location.pathname.startsWith('/admin/monitoring') ? new URLSearchParams(location.search).get('tab') : null;
  const routeLabels: Record<string, string> = {
    '/admin': 'Tổng quan', '/admin/accounts': 'Tài khoản quản trị', '/admin/roles': 'Ma trận vai trò',
    '/admin/audit-logs': 'Nhật ký kiểm toán',
    '/admin/monitoring/infrastructure': monitoringTab === 'alerts' ? 'Cảnh báo và sự cố' : monitoringTab === 'ai-pipeline' ? 'AI Pipeline' : 'Hạ tầng AWS',
    '/admin/moderation': isCompaniesTab ? 'Doanh nghiệp' : 'Tin tuyển dụng', '/admin/cms': 'Cấu hình trang tĩnh',
    '/admin/settings': 'Cấu hình website', '/admin/notifications': 'Thông báo hệ thống'
  };
  const currentLabel = routeLabels[location.pathname] || 'Quản trị';
  const contextGroup = location.pathname.startsWith('/admin/monitoring') ? 'Giám sát hệ thống' :
    ['/admin/accounts', '/admin/roles', '/admin/audit-logs'].some((path) => location.pathname.startsWith(path)) ? 'Quản trị và tuân thủ' :
    location.pathname.startsWith('/admin/moderation') ? 'Kiểm duyệt nội dung' :
    location.pathname.startsWith('/admin/settings') || location.pathname.startsWith('/admin/cms') ? 'Cấu hình hệ thống' : 'Quản trị';

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <div className={`ad-shell ${isSidebarHidden ? 'is-sidebar-hidden' : ''}`}>
      {isMobileOpen && (
        <div
          className="ad-backdrop-mobile"
          onClick={() => setIsMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside className={`ad-sidebar ${isMobileOpen ? 'open' : ''}`} aria-label="Điều hướng quản trị hệ thống">
        {isMobileOpen && <button type="button" className="ad-mobile-close" onClick={() => setIsMobileOpen(false)}>Đóng</button>}
        <div className="ad-sidebar-top">
          <button
            type="button"
            className="ad-sidebar-toggle"
            onClick={toggleSidebar}
            aria-expanded={!isSidebarHidden}
            aria-label={isSidebarHidden ? 'Mở rộng điều hướng' : 'Thu gọn điều hướng'}
            title={isSidebarHidden ? 'Mở rộng điều hướng' : 'Thu gọn điều hướng'}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 6h16" />
              <path d="M4 12h16" />
              <path d="M4 18h16" />
            </svg>
          </button>
        </div>
        <div className="ad-brand">
          <div className="ad-brand-avatar" aria-hidden="true">QT</div>
          <div className="ad-brand-name">Quản trị CloudJob</div>
          <span className="ad-brand-badge">Quản trị viên hệ thống</span>
          <div className="ad-brand-sub">Hạ tầng Serverless v12.0</div>
        </div>

        <div className="ad-nav-section">Phân hệ quản trị</div>

        <nav className="ad-side-nav">
          <NavLink
            to="/admin"
            end
            onClick={() => setIsMobileOpen(false)}
            className={({ isActive }) => `ad-side-link ${isActive ? 'active' : ''}`}
          >
            <span>Tổng quan hệ thống</span>
          </NavLink>

          <NavLink
            to="/admin/notifications"
            onClick={() => setIsMobileOpen(false)}
            className={({ isActive }) => `ad-side-link ${isActive ? 'active' : ''}`}
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
          >
            <span>Thông báo hệ thống</span>
            {unreadCount > 0 && (
              <span
                style={{
                  backgroundColor: 'var(--color-error, #dc2626)',
                  color: '#ffffff',
                  borderRadius: '999px',
                  padding: '1px 7px',
                  fontSize: '11px',
                  fontWeight: 700
                }}
              >
                {unreadCount}
              </span>
            )}
          </NavLink>

          <Can permission="monitoring:read">
            <NavLink
              to="/admin/monitoring/infrastructure"
              onClick={() => setIsMobileOpen(false)}
              className={({ isActive }) => `ad-side-link ${isActive || location.pathname.startsWith('/admin/monitoring') ? 'active' : ''}`}
            >
              <span>Giám sát hệ thống</span>
            </NavLink>
          </Can>

          <Can anyOf={['accounts:read', 'accounts:create_admin', 'roles:read', 'audit:read']}>
            <div>
              <button type="button" className="ad-side-group-btn" aria-expanded={isComplianceOpen} onClick={() => setIsComplianceOpen((previous) => !previous)}><span>Quản trị và tuân thủ</span><span>{isComplianceOpen ? 'Thu gọn' : 'Mở rộng'}</span></button>
              {isComplianceOpen && <div className="ad-side-sublist">
                <Can anyOf={['accounts:read', 'accounts:create_admin']}><NavLink to="/admin/accounts" onClick={() => setIsMobileOpen(false)} className={({ isActive }) => `ad-side-sublink ${isActive ? 'active' : ''}`}>Tài khoản quản trị</NavLink></Can>
                <Can permission="roles:read"><NavLink to="/admin/roles" onClick={() => setIsMobileOpen(false)} className={({ isActive }) => `ad-side-sublink ${isActive ? 'active' : ''}`}>Ma trận vai trò</NavLink></Can>
                <Can permission="audit:read"><NavLink to="/admin/audit-logs" onClick={() => setIsMobileOpen(false)} className={({ isActive }) => `ad-side-sublink ${isActive ? 'active' : ''}`}>Nhật ký kiểm toán</NavLink></Can>
              </div>}
            </div>
          </Can>

          <div>
            <button
              type="button"
              className="ad-side-group-btn"
              aria-expanded={isModerationOpen}
              onClick={() => setIsModerationOpen((prev) => !prev)}
            >
              <span>Kiểm duyệt nội dung</span>
              <span style={{ fontSize: '11px' }}>{isModerationOpen ? 'Thu gọn' : 'Mở rộng'}</span>
            </button>
            {isModerationOpen && (
              <div className="ad-side-sublist">
                <Link
                  to="/admin/moderation"
                  onClick={() => setIsMobileOpen(false)}
                  className={`ad-side-sublink ${isJobsTab ? 'active' : ''}`}
                >
                  Tin tuyển dụng
                </Link>
                <Link
                  to="/admin/moderation?tab=companies"
                  onClick={() => setIsMobileOpen(false)}
                  className={`ad-side-sublink ${isCompaniesTab ? 'active' : ''}`}
                >
                  Doanh nghiệp
                </Link>
              </div>
            )}
          </div>

          <div>
            <button
              type="button"
              className="ad-side-group-btn"
              aria-expanded={isSystemOpen}
              onClick={() => setIsSystemOpen((prev) => !prev)}
            >
              <span>Cấu hình hệ thống</span>
              <span style={{ fontSize: '11px' }}>{isSystemOpen ? 'Thu gọn' : 'Mở rộng'}</span>
            </button>
            {isSystemOpen && (
              <div className="ad-side-sublist">
                <NavLink
                  to="/admin/cms"
                  onClick={() => setIsMobileOpen(false)}
                  className={({ isActive }) => `ad-side-sublink ${isActive ? 'active' : ''}`}
                >
                  Cấu hình trang tĩnh
                </NavLink>
                <NavLink
                  to="/admin/settings"
                  onClick={() => setIsMobileOpen(false)}
                  className={({ isActive }) => `ad-side-sublink ${isActive ? 'active' : ''}`}
                >
                  Cấu hình website
                </NavLink>
              </div>
            )}
          </div>
        </nav>

        <div className="ad-sidebar-footer">
          <div className="ad-admin-email">{user?.email || 'Quản trị viên'}</div>
          <Link to="/" className="ad-footer-link">
            Về cổng việc làm
          </Link>
          <button type="button" className="ad-footer-logout" onClick={handleLogout}>
            Đăng xuất
          </button>
        </div>
      </aside>

      <main className="ad-main">
        <div className="ad-context-bar">
          <nav className="ad-context-path" aria-label="Vị trí hiện tại"><span>Quản trị</span>{contextGroup !== 'Quản trị' && <><span aria-hidden="true">/</span><span>{contextGroup}</span></>}<span aria-hidden="true">/</span><span aria-current="page">{currentLabel}</span></nav>
          <div id="admin-context-actions" className="ad-context-actions" />
        </div>
        <div className="ad-mobile-bar">
          <strong>Quản trị CloudJob</strong>
          <button
            type="button"
            className="ad-btn"
            onClick={() => { setIsSidebarHidden(false); setIsMobileOpen((prev) => !prev); }}
          >
            Danh mục
          </button>
        </div>

        {config.maintenance.enabled && (
          <div className="ad-maintenance-banner">
            <span>
              Website hiện đang ở chế độ Bảo trì — người dùng bên ngoài không thể truy cập.
            </span>
            <Link to="/admin/settings" className="ad-btn" style={{ padding: '5px 10px', fontSize: '12px' }}>
              Quản lý bảo trì
            </Link>
          </div>
        )}

        <Suspense fallback={<AdminSkeleton variant="dashboard" />}>
          <Routes>
            <Route index element={<Can permission="ops:overview" fallback={<AccessDeniedCard />}><AdminOverview /></Can>} />
            <Route path="accounts" element={<Can anyOf={['accounts:read', 'accounts:create_admin']} fallback={<AccessDeniedCard />}><AccountManager /></Can>} />
            <Route path="roles" element={<Can permission="roles:read" fallback={<AccessDeniedCard />}><RoleMatrixManager /></Can>} />
            <Route path="audit-logs" element={<Can permission="audit:read" fallback={<AccessDeniedCard />}><AuditLogViewer /></Can>} />
            <Route path="dsr" element={<Navigate to="/admin" replace />} />
            <Route path="monitoring" element={<Navigate to="/admin/monitoring/infrastructure" replace />} />
            <Route path="monitoring/infrastructure" element={<Can permission="monitoring:read" fallback={<AccessDeniedCard />}><InfrastructureMonitor /></Can>} />
            <Route path="monitoring/alerts" element={<Navigate to="/admin/monitoring/infrastructure?tab=alerts" replace />} />
            <Route path="monitoring/ai-pipeline" element={<Navigate to="/admin/monitoring/infrastructure?tab=ai-pipeline" replace />} />
            <Route path="moderation" element={<TenantJobModeration />} />
            <Route path="cms" element={<StaticPagesManager />} />
            <Route path="settings" element={<SiteSettingsManager />} />
            <Route path="notifications" element={<NotificationCenterPanel title="Thông báo hệ thống" subtitle="Theo dõi toàn bộ thông báo vận hành, kiểm duyệt và bảo mật của hệ thống" hidePreferences hideHeader />} />
          </Routes>
        </Suspense>
      </main>
    </div>
  );
};
