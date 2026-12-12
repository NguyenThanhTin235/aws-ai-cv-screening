import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { UserRole } from '../../types';

interface ProtectedRouteProps {
  children: React.ReactElement;
  allowedRoles?: UserRole[];
  requiredPermissions?: string[];
  anyPermissions?: string[];
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ children, allowedRoles, requiredPermissions, anyPermissions }) => {
  const { isAuthenticated, role, isLoading, hasPermission, hasAnyPermission } = useAuth();

  if (isLoading) {
    return (
      <div
        style={{
          minHeight: '60vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--color-outline)'
        }}
      >
        Đang xác thực thông tin...
      </div>
    );
  }

  if (!isAuthenticated || !role) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles && !allowedRoles.includes(role)) {
    // Redirect to default dashboard for the user's role
    if (role === 'admin') return <Navigate to="/admin" replace />;
    if (role === 'recruiter') return <Navigate to="/recruiter" replace />;
    return <Navigate to="/candidate" replace />;
  }

  const missingRequired = requiredPermissions?.some((permission) => !hasPermission(permission)) || false;
  const missingAny = !!anyPermissions?.length && !hasAnyPermission(anyPermissions);
  if (missingRequired || missingAny) {
    return <div role="alert" style={{ maxWidth: '720px', margin: '48px auto', padding: '24px', color: '#111', background: '#fff', border: '1px solid #e8e8e8', borderRadius: '8px' }}>Bạn không có quyền truy cập chức năng này.</div>;
  }

  return children;
};

