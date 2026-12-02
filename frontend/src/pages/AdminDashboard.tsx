import React from 'react';
import { NavLink, Route, Routes } from 'react-router-dom';
import { AdminOverview } from './admin/AdminOverview';
import { TenantJobModeration } from './admin/TenantJobModeration';
import { DlqIncidentManager } from './admin/DlqIncidentManager';
import { DsrComplianceManager } from './admin/DsrComplianceManager';
import '../styles/admin-portal.css';

export const AdminDashboard: React.FC = () => {
  return (
    <div className="ad-page">
      <nav className="ad-nav-bar" aria-label="Điều hướng quản trị hệ thống">
        <NavLink
          to="/admin"
          end
          className={({ isActive }) => `ad-nav-link ${isActive ? 'active' : ''}`}
        >
          Tổng quan Hệ thống
        </NavLink>
        <NavLink
          to="/admin/moderation"
          className={({ isActive }) => `ad-nav-link ${isActive ? 'active' : ''}`}
        >
          Kiểm duyệt JD và Doanh nghiệp
        </NavLink>
        <NavLink
          to="/admin/dlq"
          className={({ isActive }) => `ad-nav-link ${isActive ? 'active' : ''}`}
        >
          Giám sát DLQ
        </NavLink>
        <NavLink
          to="/admin/dsr"
          className={({ isActive }) => `ad-nav-link ${isActive ? 'active' : ''}`}
        >
          Phê duyệt DSR
        </NavLink>
      </nav>

      <Routes>
        <Route index element={<AdminOverview />} />
        <Route path="moderation" element={<TenantJobModeration />} />
        <Route path="dlq" element={<DlqIncidentManager />} />
        <Route path="dsr" element={<DsrComplianceManager />} />
      </Routes>
    </div>
  );
};
