import React from 'react';

export type AdminSkeletonVariant = 'kpi' | 'table' | 'chart' | 'dashboard';

interface AdminSkeletonProps {
  variant?: AdminSkeletonVariant;
  rows?: number;
  label?: string;
}

export const AdminSkeleton: React.FC<AdminSkeletonProps> = ({ variant = 'dashboard', rows = 6, label = 'Đang tải nội dung' }) => (
  <div className={`ad-skeleton ad-skeleton-${variant}`} role="status" aria-label={label} aria-busy="true">
    {(variant === 'kpi' || variant === 'dashboard') && <div className="ad-skeleton-kpis">{Array.from({ length: 4 }, (_, index) => <div className="ad-skeleton-block" key={index} />)}</div>}
    {(variant === 'chart' || variant === 'dashboard') && <div className="ad-skeleton-block ad-skeleton-chart" />}
    {(variant === 'table' || variant === 'dashboard') && <div className="ad-skeleton-table">{Array.from({ length: rows }, (_, index) => <div className="ad-skeleton-block" key={index} />)}</div>}
  </div>
);
