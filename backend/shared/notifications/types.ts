export type NotificationRole = 'candidate' | 'recruiter' | 'admin';

export type NotificationCategory = 'APPLICATION' | 'INTERVIEW' | 'JOB_MODERATION' | 'SYSTEM';

export type NotificationSeverity = 'INFO' | 'SUCCESS' | 'WARNING' | 'CRITICAL';

export type NotificationEventType =
  | 'APPLICATION_SUBMITTED'
  | 'APPLICATION_AI_COMPLETED'
  | 'APPLICATION_STATUS_CHANGED'
  | 'INTERVIEW_INVITED'
  | 'TALENT_POOL_INVITED'
  | 'COMPANY_MEMBER_JOINED'
  | 'DSR_REQUEST_RESOLVED'
  | 'NEW_APPLICATION_RECEIVED'
  | 'AI_SCORING_READY_FOR_REVIEW'
  | 'APPLICATION_WITHDRAWN'
  | 'JOB_MODERATION_APPROVED'
  | 'JOB_MODERATION_SUSPENDED'
  | 'JOB_PENDING_APPROVAL'
  | 'DSR_REQUEST_CREATED'
  | 'SYSTEM_MAINTENANCE_CHANGED'
  | 'SYSTEM_PIPELINE_DLQ_ALERT';

export interface NotificationEventPayload {
  eventType: NotificationEventType;
  idempotencyKey: string;
  recipientUserId?: string;
  recipientRole: NotificationRole;
  recipientEmail?: string;
  recipientName?: string;
  companyId?: string;
  title: string;
  summary: string;
  body: string;
  category: NotificationCategory;
  severity: NotificationSeverity;
  sendEmail?: boolean;
  mandatory?: boolean;
  actionUrl?: string;
  metadata?: Record<string, unknown>;
  traceId?: string;
}

export interface NotificationPreferences {
  emailEnabled: boolean;
  inAppEnabled: boolean;
  channels: {
    applicationUpdates: boolean;
    interviewAlerts: boolean;
    jobModeration: boolean;
    systemAlerts: boolean;
  };
  updatedAt?: string;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  emailEnabled: true,
  inAppEnabled: true,
  channels: {
    applicationUpdates: true,
    interviewAlerts: true,
    jobModeration: true,
    systemAlerts: true
  }
};
