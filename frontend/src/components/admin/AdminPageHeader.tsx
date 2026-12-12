import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

export interface AdminPageHeaderProps {
  title: string;
  subtitle?: string;
  breadcrumbs?: string[];
  actions?: React.ReactNode;
}

export const AdminPageHeader: React.FC<AdminPageHeaderProps> = ({ actions }) => {
  const [actionTarget, setActionTarget] = useState<HTMLElement | null>(() =>
    typeof document !== 'undefined' ? document.getElementById('admin-context-actions') : null
  );

  useEffect(() => {
    if (!actionTarget) setActionTarget(document.getElementById('admin-context-actions'));
  }, [actionTarget]);

  if (!actions) return null;
  return actionTarget
    ? createPortal(actions, actionTarget)
    : <div className="ad-page-actions-bar">{actions}</div>;
};
