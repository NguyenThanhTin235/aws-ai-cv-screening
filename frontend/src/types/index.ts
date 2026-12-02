export type UserRole = 'candidate' | 'recruiter' | 'admin';

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  companyId?: string;
  companyName?: string;
  phone?: string;
  avatarUrl?: string;
  createdAt: string;
}

export interface Job {
  id: string;
  title: string;
  companyName: string;
  companyId: string;
  companyLogo?: string;
  location: string;
  workType: 'Toàn thời gian' | 'Bán thời gian' | 'Làm từ xa (Remote)' | 'Hybrid';
  level: 'Junior' | 'Middle' | 'Senior' | 'Lead / Architect';
  salaryMin: number;
  salaryMax: number;
  salaryCurrency: string;
  skills: string[];
  description: string;
  postedAt: string;
  isVerified: boolean;
  rubricWeights?: {
    skills: number;
    experience: number;
    education: number;
    presentation: number;
  };
}

export interface HealthStatus {
  status: 'UP' | 'DOWN' | 'CHECKING';
  stage?: string;
  region?: string;
  timestamp?: string;
  latencyMs?: number;
}

export interface ApiResponse<T> {
  success: boolean;
  data: T;
  meta?: {
    pageLimit?: number;
    nextCursor?: string | null;
    hasMore?: boolean;
    total?: number;
  };
  error?: {
    code: string;
    message: string;
    details?: Array<{ field?: string; issue: string }>;
    traceId?: string;
  };
}

export interface UploadUrlResponse {
  uploadUrl: string;
  s3Key: string;
  documentId: string;
  expiresInSeconds: number;
}

export type AiStatus =
  | 'PENDING'
  | 'EXTRACTING'
  | 'SCORING'
  | 'COMPLETED'
  | 'NEEDS_MANUAL_REVIEW'
  | 'FAILED';

export type MatchLevel = 'STRONG_MATCH' | 'POTENTIAL_MATCH' | 'NOT_MATCH' | 'PENDING';

export interface CriterionScore {
  score: number;
  maxScore: number;
  analysis: string;
}

export interface AIEvaluation {
  totalScore: number;
  matchLevel: MatchLevel;
  criteriaScores: {
    technicalSkills: CriterionScore;
    workExperience: CriterionScore;
    educationCertifications: CriterionScore;
    softSkillsPresentation: CriterionScore;
  };
  keyStrengths: string[];
  areasForImprovement: string[];
  executiveSummary: string;
  suggestedInterviewQuestions?: string[];
}

export interface EvalVersion {
  SK: string;
  version: number;
  totalScore: number;
  matchLevel: MatchLevel;
  modelUsed: string;
  scoredBy: 'AI' | 'HUMAN';
  evaluatedAt: string;
  evaluation: AIEvaluation;
}

export interface ApplicationReview {
  SK: string;
  reviewerId: string;
  reviewerName: string;
  rating: number;
  comment: string;
  decision: string;
  updatedAt: string;
}

export interface AuditTrailItem {
  SK: string;
  actorId: string;
  actorRole: string;
  action: string;
  details?: Record<string, unknown>;
  timestamp: string;
}

export interface SkillGapSummary {
  jobId: string;
  totalCompleted: number;
  averageCriteria: {
    technicalSkills: number;
    workExperience: number;
    educationCertifications: number;
    softSkillsPresentation: number;
  };
  topGaps: Array<{ gap: string; count: number; percentage: number }>;
}

export interface TalentPoolItem {
  companyId: string;
  candidateId: string;
  candidateName: string;
  candidateEmail?: string;
  sourceApplicationId?: string;
  pastRole?: string;
  aiScore: number;
  matchLevel: MatchLevel;
  keyStrengths?: string[];
  tags?: string[];
  addedAt: string;
}

export interface RediscoveryCandidate {
  candidateId: string;
  candidateName: string;
  rediscoveryMatchScore: number;
  matchReason: string;
  recommendedAction: string;
}

export interface WsApplicationStatusEvent {
  type: 'APPLICATION_AI_STATUS';
  applicationId: string;
  jobId?: string;
  aiStatus: AiStatus;
  aiScore?: number;
  matchLevel?: MatchLevel;
  at: string;
}

export interface ApplicationItem {
  applicationId: string;
  jobId: string;
  jobTitle: string;
  companyId: string;
  companyName: string;
  candidateId: string;
  candidateName: string;
  candidateEmail: string;
  candidatePhone?: string;
  documentId: string;
  s3Key: string;
  cvName?: string;
  status: string;
  aiStatus: AiStatus;
  aiScore: number;
  matchLevel: string;
  scoredBy?: 'AI' | 'HUMAN';
  aiEvaluation?: AIEvaluation;
  manualReviewReason?: string;
  failureReason?: string;
  reviewCount?: number;
  avgRating?: number;
  consentTalentPool?: boolean;
  submittedAt: string;
  updatedAt: string;
}

export interface PrivacyConsentsResponse {
  consents: {
    talentPool: boolean;
    emailNotifications: boolean;
    aiImprovement: boolean;
  };
  consentHistory: Array<{
    SK: string;
    purpose: string;
    status: string;
    termsVersion?: string;
    grantedAt: string;
  }>;
  dsrRequests: Array<{
    requestId: string;
    status: string;
    reason?: string;
    requestedAt: string;
    completedAt?: string;
    rejectionReason?: string;
  }>;
}

export interface DsrRequestItem {
  requestId: string;
  userId: string;
  userEmail: string;
  userName?: string;
  cognitoUsername?: string;
  reason?: string;
  status: 'PENDING_APPROVAL' | 'PROCESSING' | 'COMPLETED' | 'REJECTED';
  requestedAt: string;
  completedAt?: string;
  approvedBy?: string;
  rejectionReason?: string;
  summary?: {
    deletedS3Objects: number;
    anonymizedApplications: number;
    removedPoolEntries: number;
    deletedUserRecords: number;
    cognitoDisabled: boolean;
  };
}

export interface AdminOverviewData {
  counts: {
    totalJobs: number;
    openJobs: number;
    suspendedJobs: number;
    totalCompanies: number;
    totalApplications: number;
    aiCompleted: number;
    strongMatches: number;
    needsManualReview: number;
    pendingDsrRequests: number;
  };
  queues: {
    cvQueueVisible: number;
    cvQueueInFlight: number;
    dlqVisible: number;
  };
  recentExecutions: Array<{
    name: string;
    status: string;
    startDate?: string;
    stopDate?: string;
  }>;
  alarms: Array<{
    alarmName: string;
    stateValue: string;
    stateReason?: string;
  }>;
  finops: {
    monthlyBudgetUsd: number;
    architectureMode: string;
    networkSavingsMonthlyUsd: number;
  };
}

export interface AdminModerationJob {
  id: string;
  jobId?: string;
  title: string;
  companyName: string;
  level?: string;
  status: string;
  moderationStatus?: string;
  createdAt?: string;
}

export interface AdminModerationCompany {
  id?: string;
  companyId?: string;
  name?: string;
  companyName?: string;
  industry?: string;
  size?: string;
  verified?: boolean;
}

export interface DlqMessageItem {
  messageId: string;
  receiptHandle: string;
  body: string;
  attributes?: Record<string, string>;
}



