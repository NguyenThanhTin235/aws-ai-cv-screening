import React from 'react';
import { Link } from 'react-router-dom';
import type { SiteMaintenanceConfig } from '../types';

interface MaintenancePageProps {
  maintenance: SiteMaintenanceConfig;
}

export const MaintenancePage: React.FC<MaintenancePageProps> = ({ maintenance }) => {
  const formattedEta = maintenance.expectedEndAt
    ? (() => {
        const d = new Date(maintenance.expectedEndAt);
        return Number.isNaN(d.getTime()) ? maintenance.expectedEndAt : d.toLocaleString('vi-VN');
      })()
    : null;

  return (
    <div
      style={{
        minHeight: '100vh',
        backgroundColor: '#f8fafc',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
        fontFamily: 'var(--font-family)'
      }}
    >
      <div
        style={{
          maxWidth: '540px',
          width: '100%',
          backgroundColor: '#ffffff',
          border: '1px solid #e2e8f0',
          borderTop: '4px solid var(--color-primary, #095744)',
          borderRadius: '14px',
          padding: '36px 32px',
          boxShadow: '0 4px 16px rgba(15, 23, 42, 0.06)',
          textAlign: 'center'
        }}
      >
        <div
          style={{
            display: 'inline-block',
            padding: '4px 12px',
            borderRadius: '999px',
            backgroundColor: '#fffbeb',
            border: '1px solid #fde68a',
            color: '#92400e',
            fontSize: '12px',
            fontWeight: 700,
            marginBottom: '16px'
          }}
        >
          Thông báo bảo trì hệ thống
        </div>

        <h1
          style={{
            margin: '0 0 12px 0',
            fontSize: '24px',
            fontWeight: 800,
            color: '#0f172a',
            lineHeight: 1.3
          }}
        >
          {maintenance.title || 'Hệ thống đang bảo trì định kỳ'}
        </h1>

        <p
          style={{
            margin: '0 0 20px 0',
            fontSize: '14.5px',
            color: '#475569',
            lineHeight: 1.65
          }}
        >
          {maintenance.message ||
            'Chúng tôi đang nâng cấp hệ thống để phục vụ tốt hơn. Vui lòng quay lại sau.'}
        </p>

        <div
          style={{
            backgroundColor: '#f8fafc',
            border: '1px solid #e2e8f0',
            borderRadius: '10px',
            padding: '14px 16px',
            fontSize: '13px',
            color: '#334155',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            marginBottom: '22px'
          }}
        >
          {formattedEta && (
            <div>
              <strong>Thời gian dự kiến hoạt động lại:</strong> {formattedEta}
            </div>
          )}
          <div>
            <strong>Email hỗ trợ:</strong> {maintenance.contactEmail || 'support@cloudjob.vn'}
          </div>
        </div>

        <Link
          to="/login"
          style={{
            fontSize: '13px',
            fontWeight: 600,
            color: 'var(--color-primary, #095744)',
            textDecoration: 'underline'
          }}
        >
          Đăng nhập quản trị viên
        </Link>
      </div>
    </div>
  );
};
