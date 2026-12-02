import React, { useState } from 'react';
import { Link, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useSiteConfig } from '../context/SiteConfigContext';
import { useNotifications } from '../context/NotificationContext';
import { NotificationCenterPanel } from '../components/common/NotificationCenterPanel';
import { AdminOverview } from './admin/AdminOverview';
import { TenantJobModeration } from './admin/TenantJobModeration';
import { StaticPagesManager } from './admin/StaticPagesManager';
import { SiteSettingsManager } from './admin/SiteSettingsManager';
import '../styles/admin-portal.css';

export const AdminDashboard: React.FC = () => {
  const { user, logout } = useAuth();
  const { config } = useSiteConfig();
  const { unreadCount } = useNotifications();
  const navigate = useNavigate();
  const location = useLocation();
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [isModerationOpen, setIsModerationOpen] = useState(true);
  const [isSystemOpen, setIsSystemOpen] = useState(true);

  const isCompaniesTab =
    location.pathname.startsWith('/admin/moderation') &&
    new URLSearchParams(location.search).get('tab') === 'companies';

  const isJobsTab =
    location.pathname.startsWith('/admin/moderation') && !isCompaniesTab;

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <div className="ad-shell">
      {isMobileOpen && (
        <div
          className="ad-backdrop-mobile"
          onClick={() => setIsMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside className={`ad-sidebar ${isMobileOpen ? 'open' : ''}`} aria-label="Điều hướng quản trị hệ thống">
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

          <div>
            <button
              type="button"
              className="ad-side-group-btn"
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
        <div className="ad-mobile-bar">
          <strong>Quản trị CloudJob</strong>
          <button
            type="button"
            className="ad-btn"
            onClick={() => setIsMobileOpen((prev) => !prev)}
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

        <Routes>
          <Route index element={<AdminOverview />} />
          <Route path="moderation" element={<TenantJobModeration />} />
          <Route path="cms" element={<StaticPagesManager />} />
          <Route path="settings" element={<SiteSettingsManager />} />
          <Route
            path="notifications"
            element={
              <NotificationCenterPanel
                title="Thông báo hệ thống"
                subtitle="Theo dõi toàn bộ thông báo vận hành, kiểm duyệt và bảo mật của hệ thống"
                hidePreferences
              />
            }
          />
        </Routes>
      </main>
    </div>
  );
};
