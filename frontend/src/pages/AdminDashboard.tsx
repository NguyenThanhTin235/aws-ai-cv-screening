import React, { useState } from 'react';
import { Link, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { AdminOverview } from './admin/AdminOverview';
import { TenantJobModeration } from './admin/TenantJobModeration';
import { DlqIncidentManager } from './admin/DlqIncidentManager';
import { DsrComplianceManager } from './admin/DsrComplianceManager';
import '../styles/admin-portal.css';

export const AdminDashboard: React.FC = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [isModerationOpen, setIsModerationOpen] = useState(true);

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
          <div className="ad-brand-name">CloudJob Admin</div>
          <div className="ad-brand-sub">AWS Pure Serverless v12.0</div>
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

          <div>
            <button
              type="button"
              className="ad-side-group-btn"
              onClick={() => setIsModerationOpen((prev) => !prev)}
            >
              <span>Kiểm duyệt nội dung</span>
              <span style={{ fontSize: '11px' }}>{isModerationOpen ? 'Thu gọn' : 'Mở'}</span>
            </button>
            {isModerationOpen && (
              <div className="ad-side-sublist">
                <Link
                  to="/admin/moderation"
                  onClick={() => setIsMobileOpen(false)}
                  className={`ad-side-sublink ${isJobsTab ? 'active' : ''}`}
                >
                  Tin tuyển dụng (JD)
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

          <NavLink
            to="/admin/dlq"
            onClick={() => setIsMobileOpen(false)}
            className={({ isActive }) => `ad-side-link ${isActive ? 'active' : ''}`}
          >
            <span>Giám sát DLQ</span>
          </NavLink>

          <NavLink
            to="/admin/dsr"
            onClick={() => setIsMobileOpen(false)}
            className={({ isActive }) => `ad-side-link ${isActive ? 'active' : ''}`}
          >
            <span>Phê duyệt DSR</span>
          </NavLink>
        </nav>

        <div className="ad-sidebar-footer">
          <div className="ad-admin-email">{user?.email || 'Admin'}</div>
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
          <strong>CloudJob Admin Console</strong>
          <button
            type="button"
            className="ad-btn"
            onClick={() => setIsMobileOpen((prev) => !prev)}
          >
            Menu
          </button>
        </div>

        <Routes>
          <Route index element={<AdminOverview />} />
          <Route path="moderation" element={<TenantJobModeration />} />
          <Route path="dlq" element={<DlqIncidentManager />} />
          <Route path="dsr" element={<DsrComplianceManager />} />
        </Routes>
      </main>
    </div>
  );
};
