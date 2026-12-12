import React from 'react';

export type StatusTone = 'good' | 'warn' | 'bad' | 'neutral' | 'info';

interface StatusBadgeProps {
  tone?: StatusTone;
  children: React.ReactNode;
  className?: string;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ tone = 'neutral', children, className = '' }) => (
  <span className={`ad-status-badge is-${tone} ${className}`.trim()}>{children}</span>
);
