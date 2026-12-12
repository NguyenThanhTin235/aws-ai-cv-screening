import React from 'react';
import { useAuth } from '../../context/AuthContext';
import type { Permission } from '../../types';

export const Can: React.FC<{ permission?: Permission; anyOf?: Permission[]; children: React.ReactNode; fallback?: React.ReactNode }> = ({ permission, anyOf, children, fallback = null }) => {
  const { hasPermission, hasAnyPermission } = useAuth();
  const allowed = permission ? hasPermission(permission) : anyOf ? hasAnyPermission(anyOf) : false;
  return <>{allowed ? children : fallback}</>;
};
