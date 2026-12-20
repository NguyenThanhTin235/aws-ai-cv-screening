import {
  HealthStatus,
  UserProfile,
  UserRole,
  ManagedAccount,
  RoleMatrixData,
  AccountAuditItem,
  CompanyMember,
  CompanyInvitation,
  ApiResponse,
  AIEvaluation,
  EvalVersion,
  ApplicationReview,
  AuditTrailItem,
  SkillGapSummary,
  TalentPoolItem,
  RediscoveryCandidate,
  PrivacyConsentsResponse,
  DsrRequestItem,
  AdminOverviewData,
  AdminModerationJob,
  AdminModerationCompany,
  DlqMessageItem,
  SiteConfigData,
  CmsContactData,
  CmsArticleItem,
  CmsArticleCategory,
  NotificationItem,
  NotificationPreferences,
  NotificationsListResponse,
  CvVaultItem,
  CvVersionItem,
  CvVersionType,
  StructuredCvDocument,
  GeneralCvAnalysisResult,
  CandidateJobMatchResult,
  JobSpecificOptimizationResult,
  RecommendationItem,
  RecommendationDecisionState,
  CvVersionComparison,
  MonitoringRange,
  MonitoringInfrastructureData,
  MonitoringAlarm,
  MonitoringIncident,
  AiPipelineSummary,
  MonitoringExecution,
  CloudTrailMonitorEvent,
  FinOpsSummary
} from '../types';

const API_BASE_URL = import.meta.env.VITE_API_URL || '';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

type GeneralCvAnalysisResponse = {
  cvId: string;
  versionId: string;
  analysisId: string;
  status: string;
  cached: boolean;
  decisionMap: Record<string, RecommendationDecisionState>;
  structuredDocument?: StructuredCvDocument;
  analysis: GeneralCvAnalysisResult;
};

class ApiService {
  private token: string | null = null;
  private generalCvAnalysisRequests = new Map<string, Promise<GeneralCvAnalysisResponse>>();

  constructor() {
    this.token = localStorage.getItem('auth_token');
  }

  public setToken(token: string | null) {
    this.token = token;
    if (token) {
      localStorage.setItem('auth_token', token);
    } else {
      localStorage.removeItem('auth_token');
    }
  }

  public getToken(): string | null {
    return this.token || localStorage.getItem('auth_token');
  }

  private async request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const cleanBase = API_BASE_URL.replace(/\/+$/, '');
    const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
    const url = cleanBase ? `${cleanBase}${cleanEndpoint}` : endpoint;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(options.headers as Record<string, string>)
    };

    const token = this.getToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const response = await fetch(url, {
      ...options,
      headers
    });

    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      const msg = errorBody?.error?.message || errorBody?.message || `API Error: ${response.status} ${response.statusText}`;
      const code = errorBody?.error?.code;
      throw new ApiError(msg, response.status, code);
    }

    return response.json() as Promise<T>;
  }

  /**
   * Health check endpoint: GET /api/v1/health
   */
  public async checkHealth(): Promise<HealthStatus> {
    const start = performance.now();
    try {
      if (!API_BASE_URL) {
        // Local preview simulation
        return {
          status: 'UP',
          stage: 'dev',
          region: 'us-east-1',
          timestamp: new Date().toISOString(),
          latencyMs: Math.round(performance.now() - start)
        };
      }

      const res = await fetch(`${API_BASE_URL}/api/v1/health`, {
        method: 'GET',
        headers: { 'Accept': 'application/json' }
      });

      const latencyMs = Math.round(performance.now() - start);
      if (res.ok) {
        const data = await res.json();
        return {
          status: 'UP',
          stage: data.stage || 'dev',
          region: data.region || 'us-east-1',
          timestamp: data.timestamp,
          latencyMs
        };
      }
      return { status: 'DOWN', latencyMs };
    } catch {
      return {
        status: 'UP', // Graceful fallback in development environment
        stage: 'dev-local',
        region: 'us-east-1',
        timestamp: new Date().toISOString(),
        latencyMs: Math.round(performance.now() - start)
      };
    }
  }

  /**
   * Protected verification: GET /api/v1/auth/me
   */
  public async getCurrentUser(): Promise<UserProfile | null> {
    try {
      const res = await this.request<ApiResponse<UserProfile>>('/api/v1/auth/me');
      return res.data;
    } catch {
      return null;
    }
  }

  /**
   * Jobs: GET /api/v1/jobs (Search, filter, paginate)
   */
  public async getJobs(params?: {
    keyword?: string;
    level?: string;
    workplaceType?: string;
    provinceId?: string;
    limit?: number;
    cursor?: string;
  }): Promise<{ items: any[]; meta?: ApiResponse<any>['meta'] }> {
    const searchParams = new URLSearchParams();
    if (params?.keyword) searchParams.set('keyword', params.keyword);
    if (params?.level && params.level !== 'ALL') searchParams.set('level', params.level);
    if (params?.workplaceType && params.workplaceType !== 'ALL') searchParams.set('workplaceType', params.workplaceType);
    if (params?.provinceId && params.provinceId !== 'all') searchParams.set('provinceId', params.provinceId);
    if (params?.limit) searchParams.set('limit', String(params.limit));
    if (params?.cursor) searchParams.set('cursor', params.cursor);

    const query = searchParams.toString();
    const endpoint = query ? `/api/v1/jobs?${query}` : '/api/v1/jobs';
    const res = await this.request<ApiResponse<any[]>>(endpoint);
    return { items: res.data || [], meta: res.meta };
  }

  /**
   * Jobs: GET /api/v1/jobs/{id}
   */
  public async getJobById(id: string): Promise<any> {
    const res = await this.request<ApiResponse<any>>(`/api/v1/jobs/${id}`);
    return res.data;
  }

  /**
   * Jobs: GET /api/v1/jobs/my (Recruiter: list strictly own jobs)
   */
  public async getMyJobs(): Promise<any[]> {
    const res = await this.request<ApiResponse<any[]>>('/api/v1/jobs/my');
    return res.data || [];
  }

  /**
   * Jobs: POST /api/v1/jobs (Create new Job with Rubric)
   */
  public async createJob(payload: any): Promise<any> {
    const res = await this.request<ApiResponse<any>>('/api/v1/jobs', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return res.data;
  }

  /**
   * Jobs: PUT /api/v1/jobs/{id} (Update Job & Rubric)
   */
  public async updateJob(jobId: string, payload: any): Promise<any> {
    const res = await this.request<ApiResponse<any>>(`/api/v1/jobs/${jobId}`, {
      method: 'PUT',
      body: JSON.stringify(payload)
    });
    return res.data;
  }

  /**
   * Jobs: DELETE /api/v1/jobs/{id} (Delete own Job)
   */
  public async deleteJob(jobId: string): Promise<any> {
    const res = await this.request<ApiResponse<any>>(`/api/v1/jobs/${jobId}`, {
      method: 'DELETE'
    });
    return res.data;
  }

  /**
   * Jobs: PATCH /api/v1/jobs/{id}/status (Toggle OPEN / CLOSED)
   */
  public async updateJobStatus(jobId: string, status: 'OPEN' | 'CLOSED'): Promise<any> {
    const res = await this.request<ApiResponse<any>>(`/api/v1/jobs/${jobId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status })
    });
    return res.data;
  }

  /**
   * Companies: POST /api/v1/companies (Create company and attach the recruiter as owner)
   */
  public async createCompany(payload: { companyName: string; companyScale?: string; website?: string; logoUrl?: string; description?: string; address?: string }): Promise<any> {
    const res = await this.request<ApiResponse<any>>('/api/v1/companies', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return res.data;
  }

  /**
   * Companies: GET /api/v1/companies/{id}/jobs
   */
  public async getCompanyJobs(companyId: string): Promise<any[]> {
    const res = await this.request<ApiResponse<any[]>>(`/api/v1/companies/${companyId}/jobs`);
    return res.data || [];
  }

  /**
   * Step 2: POST /api/v1/applications/upload-url (Get Presigned S3 PUT URL)
   */
  public async requestUploadUrl(payload: {
    jobId: string;
    fileName: string;
    fileType: string;
    fileSize: number;
  }): Promise<{ uploadUrl: string; s3Key: string; documentId: string; expiresInSeconds: number }> {
    const res = await this.request<ApiResponse<any>>('/api/v1/applications/upload-url', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return res.data;
  }

  /**
   * Step 3a: Upload file directly to S3 Quarantine via Presigned URL
   */
  public async uploadFileToS3(uploadUrl: string, file: File): Promise<boolean> {
    const response = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/pdf'
      },
      body: file
    });

    if (!response.ok) {
      throw new Error(`Tải tệp lên S3 thất bại (HTTP ${response.status}: ${response.statusText})`);
    }
    return true;
  }

  /**
   * Step 3a: Upload file directly to S3 Quarantine via Presigned URL (with optional progress callback)
   */
  public async uploadFileToS3WithProgress(
    uploadUrl: string,
    file: File,
    onProgress?: (percent: number) => void
  ): Promise<boolean> {
    if (!onProgress) {
      return this.uploadFileToS3(uploadUrl, file);
    }
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', uploadUrl);
      xhr.setRequestHeader('Content-Type', 'application/pdf');
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          onProgress(Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
        }
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          onProgress(100);
          resolve(true);
        } else {
          reject(new Error(`Tải tệp lên S3 thất bại (HTTP ${xhr.status}: ${xhr.statusText})`));
        }
      };
      xhr.onerror = () => reject(new Error('Lỗi kết nối khi tải tệp CV lên S3.'));
      xhr.send(file);
    });
  }

  /**
   * Step 3b: POST /api/v1/applications (Submit application with DynamoDB TransactWriteItems)
   */
  public async submitApplication(payload: {
    jobId: string;
    cvSource?: 'VAULT_VERSION' | 'DIRECT_UPLOAD';
    cvId?: string;
    versionId?: string;
    documentId?: string;
    s3Key?: string;
    candidateName?: string;
    candidateEmail?: string;
    candidatePhone?: string;
    consentAi: boolean;
    consentTalentPool?: boolean;
    cvName?: string;
    status?: string;
    statusMessage?: string;
    statusDate?: string;
  }): Promise<any> {
    const res = await this.request<ApiResponse<any>>('/api/v1/applications', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return res.data;
  }

  /**
   * Applications: POST /api/v1/applications/{id}/withdraw
   */
  public async withdrawApplication(applicationId: string): Promise<any> {
    const res = await this.request<ApiResponse<any>>(`/api/v1/applications/${applicationId}/withdraw`, {
      method: 'POST'
    });
    return res.data;
  }

  /**
   * Applications: PATCH /api/v1/applications/{id}/status (Update status in DynamoDB)
   */
  public async updateApplicationStatus(
    applicationId: string,
    payload: { status: string; statusMessage?: string; statusDate?: string }
  ): Promise<any> {
    const res = await this.request<ApiResponse<any>>(`/api/v1/applications/${applicationId}/status`, {
      method: 'PATCH',
      body: JSON.stringify(payload)
    });
    return res.data;
  }

  /**
   * Applications: GET /api/v1/applications/my
   */
  public async getMyApplications(): Promise<any[]> {
    const res = await this.request<ApiResponse<any[]>>('/api/v1/applications/my');
    return res.data || [];
  }

  /**
   * Applications: GET /api/v1/jobs/{id}/applications
   */
  public async getJobApplications(jobId: string): Promise<any[]> {
    const res = await this.request<ApiResponse<any[]>>(`/api/v1/jobs/${jobId}/applications`);
    return res.data || [];
  }

  /**
   * Applications: POST /api/v1/applications/{id}/cv-access-url (Recruiter view CV)
   */
  public async getCvAccessUrl(applicationId: string): Promise<{ downloadUrl: string; fileName: string; expiresInSeconds: number; grantId: string }> {
    const res = await this.request<ApiResponse<any>>(`/api/v1/applications/${applicationId}/cv-access-url`, {
      method: 'POST'
    });
    return res.data;
  }

  public async getCandidateCvDownloadUrl(applicationId: string): Promise<{ downloadUrl: string; fileName?: string }> {
    const res = await this.request<ApiResponse<any>>(`/api/v1/applications/${applicationId}/cv-url`, {
      method: 'GET'
    });
    return res.data;
  }

  /**
   * Profile: GET /api/v1/candidate/profile
   */
  public async getCandidateProfile(): Promise<any> {
    const res = await this.request<ApiResponse<any>>('/api/v1/candidate/profile');
    return res.data;
  }

  /**
   * Profile: PUT /api/v1/candidate/profile
   */
  public async updateCandidateProfile(profile: any): Promise<any> {
    const res = await this.request<ApiResponse<any>>('/api/v1/candidate/profile', {
      method: 'PUT',
      body: JSON.stringify(profile)
    });
    return res.data;
  }

  /**
   * CV Vault: GET /api/v1/users/me/cvs
   */
  public async getMyCvs(): Promise<any[]> {
    const res = await this.request<ApiResponse<any[]>>('/api/v1/users/me/cvs');
    return res.data || [];
  }

  /**
   * CV Vault: POST /api/v1/users/me/cvs/upload-url
   */
  public async requestVaultCvUploadUrl(payload: {
    fileName: string;
    fileType: 'PDF';
    fileSize: number;
  }): Promise<{ uploadUrl: string; s3Key: string; documentId: string; expiresInSeconds: number }> {
    const res = await this.request<ApiResponse<any>>('/api/v1/users/me/cvs/upload-url', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return res.data;
  }

  /**
   * CV Vault: POST /api/v1/users/me/cvs
   */
  public async saveCvToVault(payload: {
    fileName: string;
    fileSize: number;
    s3Key: string;
    documentId?: string;
    isDefault?: boolean;
  }): Promise<CvVaultItem> {
    const res = await this.request<ApiResponse<CvVaultItem>>('/api/v1/users/me/cvs', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return res.data;
  }

  /**
   * CV Vault: PATCH /api/v1/users/me/cvs/{cvId}/default
   */
  public async setDefaultVaultCv(cvId: string): Promise<{ cvId: string; isDefault: boolean }> {
    const res = await this.request<ApiResponse<{ cvId: string; isDefault: boolean }>>(
      `/api/v1/users/me/cvs/${encodeURIComponent(cvId)}/default`,
      { method: 'PATCH' }
    );
    return res.data;
  }

  /**
   * CV Vault: DELETE /api/v1/users/me/cvs/{cvId}
   */
  public async deleteCvFromVault(cvId: string): Promise<any> {
    const res = await this.request<ApiResponse<any>>(`/api/v1/users/me/cvs/${encodeURIComponent(cvId)}`, {
      method: 'DELETE'
    });
    return res.data;
  }

  // --- AI CV Improvement, Job Matching & Versioning APIs ---

  public async getCvDetail(cvId: string): Promise<{
    cv: CvVaultItem;
    versions: CvVersionItem[];
    downloadUrl: string | null;
  }> {
    const res = await this.request<ApiResponse<any>>(`/api/v1/cvs/${encodeURIComponent(cvId)}`);
    return res.data;
  }

  public async parseVaultCv(cvId: string, versionId = 'v0001'): Promise<{
    cv: CvVaultItem;
    version: CvVersionItem;
    structuredDocument: StructuredCvDocument;
  }> {
    const res = await this.request<ApiResponse<any>>(`/api/v1/cvs/${encodeURIComponent(cvId)}/parse`, {
      method: 'POST',
      body: JSON.stringify({ versionId })
    });
    return res.data;
  }

  public analyzeGeneralCv(
    cvId: string,
    payload: { versionId?: string; forceRefresh?: boolean } = {}
  ): Promise<GeneralCvAnalysisResponse> {
    const versionId = payload.versionId || 'v0001';
    const requestKey = `${cvId}:${versionId}:${Boolean(payload.forceRefresh)}`;
    const activeRequest = this.generalCvAnalysisRequests.get(requestKey);
    if (activeRequest) return activeRequest;

    const request = this.startGeneralCvAnalysis(cvId, { ...payload, versionId });
    this.generalCvAnalysisRequests.set(requestKey, request);
    void request.then(
      () => this.generalCvAnalysisRequests.delete(requestKey),
      () => this.generalCvAnalysisRequests.delete(requestKey)
    );
    return request;
  }

  private async startGeneralCvAnalysis(
    cvId: string,
    payload: { versionId: string; forceRefresh?: boolean }
  ): Promise<GeneralCvAnalysisResponse> {
    const res = await this.request<ApiResponse<GeneralCvAnalysisResponse & { analysis: GeneralCvAnalysisResult | null }>>(
      `/api/v1/cvs/${encodeURIComponent(cvId)}/analyze`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
    if (res.data.status === 'COMPLETED' && res.data.analysis) {
      return res.data as GeneralCvAnalysisResponse;
    }
    if (res.data.status !== 'PROCESSING') {
      throw new ApiError('Không nhận được trạng thái hợp lệ cho tác vụ phân tích CV.', 500, 'CV_ANALYSIS_INVALID_STATE');
    }

    const deadline = Date.now() + 5 * 60 * 1000;
    while (Date.now() < deadline) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 2000));
      const status = await this.getGeneralCvAnalysis(cvId, payload.versionId);
      if (status.status === 'FAILED') {
        throw new ApiError(status.errorMessage || 'Không thể phân tích CV lúc này. Vui lòng thử lại.', 500, 'CV_ANALYSIS_FAILED');
      }
      if (status.status === 'COMPLETED' && status.analysis) {
        return {
          cvId,
          versionId: payload.versionId,
          analysisId: status.analysisId,
          status: 'COMPLETED',
          cached: false,
          decisionMap: status.decisionMap || {},
          analysis: status.analysis
        };
      }
    }
    throw new ApiError('Yêu cầu vẫn đang được xử lý. Hãy mở lại CV sau ít phút để xem kết quả.', 408, 'CV_ANALYSIS_PENDING');
  }

  public async getGeneralCvAnalysis(cvId: string, versionId = 'v0001'): Promise<{
    analysisId: string;
    cvId: string;
    versionId: string;
    status: string;
    errorMessage?: string | null;
    decisionMap: Record<string, RecommendationDecisionState>;
    analysis: GeneralCvAnalysisResult | null;
  }> {
    const res = await this.request<ApiResponse<any>>(
      `/api/v1/cvs/${encodeURIComponent(cvId)}/analysis?versionId=${encodeURIComponent(versionId)}`
    );
    return res.data;
  }

  public async actOnRecommendation(
    cvId: string,
    recId: string,
    payload: {
      sessionType: 'GENERAL_ANALYSIS' | 'JOB_OPTIMIZATION';
      versionId?: string;
      jobId?: string;
      optId?: string;
      action: 'ACCEPT' | 'REJECT' | 'MANUAL_EDIT' | 'REQUEST_REWRITE';
      editedContent?: string;
      candidateFactConfirmed?: boolean;
      rewriteInstruction?: string;
    }
  ): Promise<{
    recommendation?: RecommendationItem;
    decision: RecommendationDecisionState;
    remainingRewrites?: number;
  }> {
    const res = await this.request<ApiResponse<any>>(
      `/api/v1/cvs/${encodeURIComponent(cvId)}/recommendations/${encodeURIComponent(recId)}/action`,
      {
        method: 'POST',
        body: JSON.stringify(payload)
      }
    );
    return res.data;
  }

  public async getCvDraft(cvId: string, contextKey = 'general'): Promise<{
    draftDocument?: StructuredCvDocument;
    baseVersionId?: string;
    updatedAt?: string;
  } | null> {
    const res = await this.request<ApiResponse<any>>(
      `/api/v1/cvs/${encodeURIComponent(cvId)}/drafts?contextKey=${encodeURIComponent(contextKey)}`
    );
    return res.data;
  }

  public async saveCvDraft(
    cvId: string,
    payload: { contextKey: string; baseVersionId: string; structuredDocument: StructuredCvDocument }
  ): Promise<any> {
    const res = await this.request<ApiResponse<any>>(`/api/v1/cvs/${encodeURIComponent(cvId)}/drafts`, {
      method: 'PUT',
      body: JSON.stringify(payload)
    });
    return res.data;
  }

  public async getCvVersions(
    cvId: string,
    previewVersionId?: string
  ): Promise<{
    cv: CvVaultItem;
    versions: CvVersionItem[];
    preview: {
      versionId: string;
      downloadUrl: string | null;
      structuredDocument: StructuredCvDocument | null;
    } | null;
  }> {
    const qs = previewVersionId ? `?previewVersionId=${encodeURIComponent(previewVersionId)}` : '';
    const res = await this.request<ApiResponse<any>>(
      `/api/v1/cvs/${encodeURIComponent(cvId)}/versions${qs}`
    );
    return res.data;
  }

  public async saveCvVersion(
    cvId: string,
    payload: {
      baseVersionId: string;
      versionType: Extract<CvVersionType, 'GENERAL_IMPROVED' | 'JOB_OPTIMIZED'>;
      targetJobId?: string;
      targetJobTitle?: string;
      sourceSessionId?: string;
      expectedLatestVersion: number;
      changeSummary: string;
      structuredDocument: StructuredCvDocument;
    }
  ): Promise<CvVersionItem> {
    const res = await this.request<ApiResponse<CvVersionItem>>(
      `/api/v1/cvs/${encodeURIComponent(cvId)}/versions`,
      {
        method: 'POST',
        body: JSON.stringify(payload)
      }
    );
    return res.data;
  }

  public async compareCvVersions(
    cvId: string,
    fromVersionId: string,
    toVersionId: string
  ): Promise<CvVersionComparison> {
    const res = await this.request<ApiResponse<CvVersionComparison>>(
      `/api/v1/cvs/${encodeURIComponent(cvId)}/versions/compare?from=${encodeURIComponent(fromVersionId)}&to=${encodeURIComponent(toVersionId)}`
    );
    return res.data;
  }

  public async restoreCvVersion(cvId: string, versionId: string): Promise<CvVersionItem> {
    const res = await this.request<ApiResponse<CvVersionItem>>(
      `/api/v1/cvs/${encodeURIComponent(cvId)}/versions/${encodeURIComponent(versionId)}/restore`,
      { method: 'POST' }
    );
    return res.data;
  }

  public async getJobCvMatch(
    jobId: string,
    params?: { cvId?: string; versionId?: string }
  ): Promise<{
    match: {
      matchId: string;
      cvId: string;
      versionId: string;
      evaluatedAt: string;
      matchResult: CandidateJobMatchResult | null;
    } | null;
    isStale: boolean;
    optimizedVersions: CvVersionItem[];
  }> {
    const qs = new URLSearchParams();
    if (params?.cvId) qs.set('cvId', params.cvId);
    if (params?.versionId) qs.set('versionId', params.versionId);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const res = await this.request<ApiResponse<any>>(
      `/api/v1/jobs/${encodeURIComponent(jobId)}/cv-match${suffix}`
    );
    return res.data;
  }

  public async matchCvWithJob(
    jobId: string,
    payload: { cvId: string; versionId?: string; forceRefresh?: boolean }
  ): Promise<{
    matchId: string;
    cvId: string;
    versionId: string;
    jobId: string;
    status: string;
    cached: boolean;
    isStale: boolean;
    matchResult: CandidateJobMatchResult;
  }> {
    const res = await this.request<ApiResponse<any>>(
      `/api/v1/jobs/${encodeURIComponent(jobId)}/cv-match`,
      {
        method: 'POST',
        body: JSON.stringify(payload)
      }
    );
    return res.data;
  }

  public async optimizeCvForJob(
    jobId: string,
    payload: { cvId: string; versionId?: string }
  ): Promise<{
    optId: string;
    cvId: string;
    versionId: string;
    jobId: string;
    targetJobTitle: string;
    status: string;
    decisionMap: Record<string, RecommendationDecisionState>;
    structuredDocument: StructuredCvDocument;
    optimization: JobSpecificOptimizationResult;
  }> {
    const res = await this.request<ApiResponse<any>>(
      `/api/v1/jobs/${encodeURIComponent(jobId)}/cv-optimize`,
      {
        method: 'POST',
        body: JSON.stringify(payload)
      }
    );
    if (res.data.status === 'COMPLETED' && res.data.optimization) {
      return res.data;
    }
    if (res.data.status !== 'PROCESSING' || !res.data.optId) {
      throw new ApiError('Không nhận được trạng thái hợp lệ cho tác vụ tối ưu CV.', 500, 'CV_OPTIMIZE_INVALID_STATE');
    }

    const optId = String(res.data.optId);
    const cvId = String(res.data.cvId || payload.cvId);
    const deadline = Date.now() + 5 * 60 * 1000;
    while (Date.now() < deadline) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 2000));
      const status = await this.getJobCvOptimization(jobId, cvId, optId);
      if (status.status === 'FAILED') {
        throw new ApiError(
          status.errorMessage || 'Không thể tạo đề xuất tối ưu CV lúc này. Vui lòng thử lại.',
          500,
          'CV_OPTIMIZE_FAILED'
        );
      }
      if (status.status === 'COMPLETED' && status.optimization) {
        return {
          optId: status.optId,
          cvId: status.cvId,
          versionId: status.versionId,
          jobId: status.jobId,
          targetJobTitle: status.targetJobTitle,
          status: 'COMPLETED',
          decisionMap: status.decisionMap || {},
          structuredDocument: status.structuredDocument || res.data.structuredDocument,
          optimization: status.optimization
        };
      }
    }
    throw new ApiError(
      'Yêu cầu tối ưu CV vẫn đang được xử lý. Vui lòng thử lại sau ít phút.',
      408,
      'CV_OPTIMIZE_PENDING'
    );
  }

  public async getJobCvOptimization(
    jobId: string,
    cvId: string,
    optId: string
  ): Promise<{
    optId: string;
    cvId: string;
    versionId: string;
    jobId: string;
    targetJobTitle: string;
    status: string;
    errorMessage?: string | null;
    decisionMap: Record<string, RecommendationDecisionState>;
    structuredDocument: StructuredCvDocument | null;
    optimization: JobSpecificOptimizationResult | null;
  }> {
    const res = await this.request<ApiResponse<any>>(
      `/api/v1/jobs/${encodeURIComponent(jobId)}/cv-optimize?cvId=${encodeURIComponent(cvId)}&optId=${encodeURIComponent(optId)}`
    );
    return res.data;
  }

  // --- Phase 3 AI Review, Rescore & Talent Pool APIs ---

  public async getAiReport(applicationId: string): Promise<{
    applicationId: string;
    aiStatus: string;
    aiScore: number;
    matchLevel: string;
    scoredBy?: 'AI' | 'HUMAN';
    manualReviewReason?: string;
    failureReason?: string;
    evaluatedAt?: string;
    aiEvaluation: AIEvaluation | null;
    versions: EvalVersion[];
  }> {
    const res = await this.request<ApiResponse<any>>(`/api/v1/applications/${applicationId}/ai-report`);
    return res.data;
  }

  public async getReviews(applicationId: string): Promise<{
    applicationId: string;
    reviews: ApplicationReview[];
    auditTrail: AuditTrailItem[];
  }> {
    const res = await this.request<ApiResponse<any>>(`/api/v1/applications/${applicationId}/reviews`);
    return res.data;
  }

  public async submitReview(
    applicationId: string,
    payload: {
      rating: number;
      comment: string;
      decision: string;
      manualScores?: {
        technicalSkills: number;
        workExperience: number;
        educationCertifications: number;
        softSkillsPresentation: number;
        technicalAnalysis?: string;
        experienceAnalysis?: string;
        educationAnalysis?: string;
        softSkillsAnalysis?: string;
      };
    }
  ): Promise<any> {
    const res = await this.request<ApiResponse<any>>(`/api/v1/applications/${applicationId}/reviews`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return res.data;
  }

  public async rescore(applicationId: string): Promise<{
    applicationId: string;
    aiStatus: string;
    remainingRescoresThisHour: number;
    message: string;
  }> {
    const res = await this.request<ApiResponse<any>>(`/api/v1/applications/${applicationId}/rescore`, {
      method: 'POST'
    });
    return res.data;
  }

  public async getSkillGapAnalytics(jobId: string): Promise<SkillGapSummary> {
    const res = await this.request<ApiResponse<SkillGapSummary>>(`/api/v1/jobs/${jobId}/skill-gap-analytics`);
    return res.data!;
  }

  public async getTalentPool(companyId?: string): Promise<TalentPoolItem[]> {
    const qs = companyId ? `?companyId=${encodeURIComponent(companyId)}` : '';
    const res = await this.request<ApiResponse<TalentPoolItem[]>>(`/api/v1/talent-pool${qs}`);
    return res.data || [];
  }

  public async addToTalentPool(applicationId: string, tags: string[] = []): Promise<any> {
    const res = await this.request<ApiResponse<any>>('/api/v1/talent-pool', {
      method: 'POST',
      body: JSON.stringify({ applicationId, tags })
    });
    return res.data;
  }

  public async removeFromTalentPool(candidateId: string, companyId?: string): Promise<any> {
    const qs = companyId ? `?companyId=${encodeURIComponent(companyId)}` : '';
    const res = await this.request<ApiResponse<any>>(`/api/v1/talent-pool/${candidateId}${qs}`, {
      method: 'DELETE'
    });
    return res.data;
  }

  public async getTalentRediscovery(jobId: string): Promise<{
    jobId: string;
    recommendations: RediscoveryCandidate[];
  }> {
    const res = await this.request<ApiResponse<any>>(`/api/v1/jobs/${jobId}/talent-rediscovery`);
    return res.data;
  }

  public async inviteFromTalentPool(
    candidateId: string,
    payload: { companyId?: string; jobId?: string; jobTitle?: string; message?: string }
  ): Promise<{ candidateId: string; emailSent: boolean; reason?: string }> {
    const res = await this.request<ApiResponse<any>>(`/api/v1/talent-pool/${candidateId}/invite`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return res.data;
  }

  // --- Phase 4 Privacy, DSR & Admin Portal APIs ---

  public async getPrivacyConsents(): Promise<PrivacyConsentsResponse> {
    const res = await this.request<ApiResponse<PrivacyConsentsResponse>>('/api/v1/privacy/consents');
    return res.data;
  }

  public async updatePrivacyConsent(payload: {
    purpose: 'TALENT_POOL' | 'EMAIL_NOTIFICATIONS' | 'AI_IMPROVEMENT';
    status: 'GRANTED' | 'REVOKED';
    termsVersion?: string;
  }): Promise<{ purpose: string; status: string; removedFromPools?: number; message: string }> {
    const res = await this.request<ApiResponse<any>>('/api/v1/privacy/consent', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return res.data;
  }

  public async exportMyData(): Promise<Record<string, unknown>> {
    const res = await this.request<ApiResponse<Record<string, unknown>>>('/api/v1/privacy/export-data');
    return res.data;
  }

  public async requestAccountDeletion(payload: {
    confirmationText: string;
    reason?: string;
  }): Promise<{ requestId: string; status: string; message: string }> {
    const res = await this.request<ApiResponse<any>>('/api/v1/privacy/delete-account', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return res.data;
  }

  public async getAdminOverview(range?: MonitoringRange): Promise<AdminOverviewData> {
    const query = range ? `?range=${range}` : '';
    const res = await this.request<ApiResponse<AdminOverviewData>>(`/api/v1/admin/overview${query}`);
    return res.data;
  }

  private monitoringQuery(values: Record<string, string | undefined>): string {
    const query = new URLSearchParams();
    Object.entries(values).forEach(([key, value]) => { if (value) query.set(key, value); });
    const text = query.toString();
    return text ? `?${text}` : '';
  }

  public async getMonitoringInfrastructure(params: { range: MonitoringRange; service?: string; functionName?: string }): Promise<MonitoringInfrastructureData> {
    const res = await this.request<ApiResponse<MonitoringInfrastructureData>>(`/api/v1/admin/monitoring/infrastructure${this.monitoringQuery(params)}`);
    return res.data;
  }

  public async getMonitoringAlarms(state?: string): Promise<{ alarms: MonitoringAlarm[]; cachedAt?: string; stale?: boolean; warnings?: string[] }> {
    const res = await this.request<ApiResponse<{ alarms: MonitoringAlarm[]; cachedAt?: string; stale?: boolean; warnings?: string[] }>>(`/api/v1/admin/monitoring/alarms${this.monitoringQuery({ state })}`);
    return res.data;
  }

  public async getMonitoringAlarmHistory(alarmName: string): Promise<{ history: Array<Record<string, unknown>>; cachedAt?: string; stale?: boolean }> {
    const res = await this.request<ApiResponse<{ history: Array<Record<string, unknown>>; cachedAt?: string; stale?: boolean }>>(`/api/v1/admin/monitoring/alarms/${encodeURIComponent(alarmName)}/history`);
    return res.data;
  }

  public async getMonitoringIncidents(params: { status?: string; severity?: string } = {}): Promise<MonitoringIncident[]> {
    const res = await this.request<ApiResponse<MonitoringIncident[]>>(`/api/v1/admin/monitoring/incidents${this.monitoringQuery(params)}`);
    return res.data || [];
  }

  public async updateMonitoringIncident(incidentId: string, payload: { status: string; assignee?: string; resolutionNote?: string }): Promise<{ incidentId: string; status: string; updatedAt: string }> {
    const res = await this.request<ApiResponse<{ incidentId: string; status: string; updatedAt: string }>>(`/api/v1/admin/monitoring/incidents/${encodeURIComponent(incidentId)}`, { method: 'PATCH', body: JSON.stringify(payload) });
    return res.data;
  }

  public async getMonitoringDlqHistory(): Promise<{ history: Array<Record<string, unknown>>; moveTasks: Array<Record<string, unknown>> }> {
    const res = await this.request<ApiResponse<{ history: Array<Record<string, unknown>>; moveTasks: Array<Record<string, unknown>> }>>('/api/v1/admin/monitoring/dlq/history');
    return res.data;
  }

  public async getAiPipelineSummary(range: MonitoringRange): Promise<AiPipelineSummary> {
    const res = await this.request<ApiResponse<AiPipelineSummary>>(`/api/v1/admin/monitoring/ai-pipeline/summary${this.monitoringQuery({ range })}`);
    return res.data;
  }

  public async getAiPipelineExecutions(statusFilter?: string): Promise<{ executions: MonitoringExecution[]; cachedAt?: string; stale?: boolean }> {
    const res = await this.request<ApiResponse<{ executions: MonitoringExecution[]; cachedAt?: string; stale?: boolean }>>(`/api/v1/admin/monitoring/ai-pipeline/executions${this.monitoringQuery({ statusFilter })}`);
    return res.data;
  }

  public async getAiPipelineTrace(params: { executionArn?: string; applicationId?: string }): Promise<Record<string, unknown>> {
    const res = await this.request<ApiResponse<Record<string, unknown>>>(`/api/v1/admin/monitoring/ai-pipeline/trace${this.monitoringQuery(params)}`);
    return res.data;
  }

  public async getCloudTrailEvents(params: { startTime?: string; endTime?: string; filterType?: string; filterValue?: string; nextToken?: string }): Promise<{ events: CloudTrailMonitorEvent[]; nextToken: string | null; cachedAt?: string; stale?: boolean }> {
    const res = await this.request<ApiResponse<{ events: CloudTrailMonitorEvent[]; nextToken: string | null; cachedAt?: string; stale?: boolean }>>(`/api/v1/admin/monitoring/security/cloudtrail${this.monitoringQuery(params)}`);
    return res.data;
  }

  public async getMonitoringOpsAudit(params: { actorId?: string; action?: string } = {}): Promise<Array<Record<string, unknown>>> {
    const res = await this.request<ApiResponse<Array<Record<string, unknown>>>>(`/api/v1/admin/monitoring/ops-audit${this.monitoringQuery(params)}`);
    return res.data || [];
  }

  public async getFinOpsSummary(forceRefresh = false): Promise<FinOpsSummary> {
    const res = await this.request<ApiResponse<FinOpsSummary>>(`/api/v1/admin/monitoring/finops${this.monitoringQuery({ forceRefresh: forceRefresh ? 'true' : undefined })}`);
    return res.data;
  }

  public async getAdminModerationJobs(): Promise<{
    jobs: AdminModerationJob[];
    companies: AdminModerationCompany[];
  }> {
    const res = await this.request<ApiResponse<any>>('/api/v1/admin/moderation/jobs');
    return res.data;
  }

  public async moderateJob(
    jobId: string,
    moderationStatus: 'APPROVED' | 'SUSPENDED',
    reason?: string
  ): Promise<{ jobId: string; moderationStatus: string; moderationReason?: string; status: string }> {
    const res = await this.request<ApiResponse<any>>(`/api/v1/admin/moderation/jobs/${jobId}`, {
      method: 'PATCH',
      body: JSON.stringify({ moderationStatus, ...(reason ? { reason } : {}) })
    });
    return res.data;
  }

  public async getAdminDlqMessages(queue: 'cv' | 'notification' = 'cv'): Promise<{
    queueKey: 'cv' | 'notification';
    queueName: string;
    approximateCount: number;
    inFlightCount: number;
    visibilityTimeoutSec: number;
    messages: DlqMessageItem[];
  }> {
    const res = await this.request<ApiResponse<any>>(`/api/v1/admin/dlq/messages?queue=${queue}`);
    return res.data;
  }

  public async redriveDlq(payload: {
    mode?: 'ALL';
    queue?: 'cv' | 'notification';
    reason?: string;
    messageId?: string;
    receiptHandle?: string;
    body?: string;
  }): Promise<{ message: string; movedCount?: number; taskHandle?: string; auditId?: string }> {
    const res = await this.request<ApiResponse<any>>('/api/v1/admin/dlq/redrive', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return res.data;
  }

  public async deleteDlqMessage(payload: {
    queue?: 'cv' | 'notification';
    receiptHandle?: string;
    messageId?: string;
    reason?: string;
    purgeAll?: boolean;
    confirmQueueName?: string;
  }): Promise<{ deleted?: boolean; purged?: boolean; auditId?: string }> {
    const res = await this.request<ApiResponse<any>>('/api/v1/admin/dlq/messages', {
      method: 'DELETE',
      body: JSON.stringify(payload)
    });
    return res.data;
  }

  public async getAdminDsrRequests(): Promise<DsrRequestItem[]> {
    const res = await this.request<ApiResponse<DsrRequestItem[]>>('/api/v1/admin/dsr-requests');
    return res.data || [];
  }

  public async approveDsrRequest(requestId: string): Promise<any> {
    const res = await this.request<ApiResponse<any>>(`/api/v1/admin/dsr-requests/${requestId}/approve`, {
      method: 'POST'
    });
    return res.data;
  }

  public async rejectDsrRequest(requestId: string, reason: string): Promise<any> {
    const res = await this.request<ApiResponse<any>>(`/api/v1/admin/dsr-requests/${requestId}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason })
    });
    return res.data;
  }

  // Public Site Config & CMS
  public async getPublicSiteConfig(): Promise<SiteConfigData> {
    const res = await this.request<ApiResponse<SiteConfigData>>('/api/v1/public/site-config');
    return res.data;
  }

  public async getPublicContactPage(): Promise<CmsContactData> {
    const res = await this.request<ApiResponse<CmsContactData>>('/api/v1/public/cms/contact');
    return res.data;
  }

  public async getPublicArticles(category?: CmsArticleCategory): Promise<CmsArticleItem[]> {
    const query = category ? `?category=${encodeURIComponent(category)}` : '';
    const res = await this.request<ApiResponse<CmsArticleItem[]>>(`/api/v1/public/cms/articles${query}`);
    return res.data || [];
  }

  public async getPublicArticleById(id: string): Promise<CmsArticleItem> {
    const res = await this.request<ApiResponse<CmsArticleItem>>(`/api/v1/public/cms/articles/${encodeURIComponent(id)}`);
    return res.data;
  }

  public async incrementArticleView(articleId: string): Promise<{ articleId: string; viewCount: number }> {
    const res = await this.request<ApiResponse<{ articleId: string; viewCount: number }>>(
      `/api/v1/public/cms/articles/${encodeURIComponent(articleId)}/view`,
      { method: 'POST' }
    );
    return res.data;
  }

  // Admin System Configuration & CMS
  public async getAdminSiteConfig(): Promise<SiteConfigData> {
    const res = await this.request<ApiResponse<SiteConfigData>>('/api/v1/admin/system/site-config');
    return res.data;
  }

  public async updateAdminSiteConfig(payload: Pick<SiteConfigData, 'theme' | 'maintenance'>): Promise<SiteConfigData> {
    const res = await this.request<ApiResponse<SiteConfigData>>('/api/v1/admin/system/site-config', {
      method: 'PUT',
      body: JSON.stringify(payload)
    });
    return res.data;
  }

  public async getAdminContactPage(): Promise<CmsContactData> {
    const res = await this.request<ApiResponse<CmsContactData>>('/api/v1/admin/system/cms/contact');
    return res.data;
  }

  public async updateAdminContactPage(payload: CmsContactData): Promise<CmsContactData> {
    const res = await this.request<ApiResponse<CmsContactData>>('/api/v1/admin/system/cms/contact', {
      method: 'PUT',
      body: JSON.stringify(payload)
    });
    return res.data;
  }

  public async getAdminArticles(category?: CmsArticleCategory): Promise<CmsArticleItem[]> {
    const query = category ? `?category=${encodeURIComponent(category)}` : '';
    const res = await this.request<ApiResponse<CmsArticleItem[]>>(`/api/v1/admin/system/cms/articles${query}`);
    return res.data || [];
  }

  public async createAdminArticle(payload: {
    category: CmsArticleCategory;
    title: string;
    slug?: string;
    summary?: string;
    content: string;
    tags?: string[];
    status: 'PUBLISHED' | 'SCHEDULED' | 'DRAFT';
    publishAt?: string;
    authorName?: string;
  }): Promise<CmsArticleItem> {
    const res = await this.request<ApiResponse<CmsArticleItem>>('/api/v1/admin/system/cms/articles', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return res.data;
  }

  public async updateAdminArticle(
    articleId: string,
    payload: Partial<CmsArticleItem>
  ): Promise<CmsArticleItem> {
    const res = await this.request<ApiResponse<CmsArticleItem>>(
      `/api/v1/admin/system/cms/articles/${encodeURIComponent(articleId)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload)
      }
    );
    return res.data;
  }

  public async deleteAdminArticle(articleId: string): Promise<{ deleted: boolean; articleId: string }> {
    const res = await this.request<ApiResponse<{ deleted: boolean; articleId: string }>>(
      `/api/v1/admin/system/cms/articles/${encodeURIComponent(articleId)}`,
      {
        method: 'DELETE'
      }
    );
    return res.data;
  }

  public async getMyPermissions(): Promise<{
    userId: string; email: string; fullName: string; companyName?: string; role: UserRole; platformRole: string;
    companyId?: string; companyRole?: string; accountStatus: string; permissions: string[]; tokenVersion: number;
  }> {
    const res = await this.request<ApiResponse<any>>('/api/v1/users/me/permissions');
    return res.data;
  }

  public async logoutAllDevices(): Promise<{ loggedOutEverywhere: boolean }> {
    const res = await this.request<ApiResponse<{ loggedOutEverywhere: boolean }>>('/api/v1/users/me/logout-all', { method: 'POST' });
    return res.data;
  }

  public async getAccounts(params: { role?: string; status?: string; q?: string } = {}): Promise<ManagedAccount[]> {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => { if (value) query.set(key, value); });
    const suffix = query.toString() ? `?${query.toString()}` : '';
    const res = await this.request<ApiResponse<ManagedAccount[]>>(`/api/v1/admin/accounts${suffix}`);
    return res.data || [];
  }

  public async getAccount(userId: string): Promise<ManagedAccount & { memberships?: unknown[]; auditLogs?: AccountAuditItem[] }> {
    const res = await this.request<ApiResponse<any>>(`/api/v1/admin/accounts/${encodeURIComponent(userId)}`);
    return res.data;
  }

  public async createAdminAccount(payload: { email: string; fullName: string; platformRole: string; reason: string }): Promise<ManagedAccount> {
    const res = await this.request<ApiResponse<ManagedAccount>>('/api/v1/admin/accounts/admin', { method: 'POST', body: JSON.stringify(payload) });
    return res.data;
  }

  public async updateAccountStatus(userId: string, status: 'ACTIVE' | 'SUSPENDED', reason: string): Promise<unknown> {
    const res = await this.request<ApiResponse<unknown>>(`/api/v1/admin/accounts/${encodeURIComponent(userId)}/status`, { method: 'PATCH', body: JSON.stringify({ status, reason }) });
    return res.data;
  }

  public async updateAccountRole(userId: string, platformRole: string, reason: string): Promise<unknown> {
    const res = await this.request<ApiResponse<unknown>>(`/api/v1/admin/accounts/${encodeURIComponent(userId)}/role`, { method: 'PATCH', body: JSON.stringify({ platformRole, reason }) });
    return res.data;
  }

  public async forceLogoutAccount(userId: string, reason: string): Promise<unknown> {
    const res = await this.request<ApiResponse<unknown>>(`/api/v1/admin/accounts/${encodeURIComponent(userId)}/force-logout`, { method: 'POST', body: JSON.stringify({ reason }) });
    return res.data;
  }

  public async requestAccountPasswordReset(userId: string, reason: string): Promise<unknown> {
    const res = await this.request<ApiResponse<unknown>>(`/api/v1/admin/accounts/${encodeURIComponent(userId)}/reset-password`, { method: 'POST', body: JSON.stringify({ reason }) });
    return res.data;
  }

  public async getRoleMatrix(): Promise<RoleMatrixData> {
    const res = await this.request<ApiResponse<RoleMatrixData>>('/api/v1/admin/roles');
    return res.data;
  }

  public async updateRolePermissions(roleCode: string, permissions: string[], reason: string): Promise<unknown> {
    const res = await this.request<ApiResponse<unknown>>(`/api/v1/admin/roles/${encodeURIComponent(roleCode)}/permissions`, { method: 'PUT', body: JSON.stringify({ permissions, reason }) });
    return res.data;
  }

  public async getAccountAuditLogs(params: { targetUserId?: string; actorId?: string } = {}): Promise<AccountAuditItem[]> {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => { if (value) query.set(key, value); });
    const suffix = query.toString() ? `?${query.toString()}` : '';
    const res = await this.request<ApiResponse<AccountAuditItem[]>>(`/api/v1/admin/audit-logs${suffix}`);
    return res.data || [];
  }

  public async getCompanyMembers(companyId: string): Promise<CompanyMember[]> {
    const res = await this.request<ApiResponse<CompanyMember[]>>(`/api/v1/companies/${encodeURIComponent(companyId)}/members`);
    return res.data || [];
  }

  public async getCompanyInvitations(companyId: string): Promise<CompanyInvitation[]> {
    const res = await this.request<ApiResponse<CompanyInvitation[]>>(`/api/v1/companies/${encodeURIComponent(companyId)}/invitations`);
    return res.data || [];
  }

  public async inviteCompanyMember(companyId: string, payload: { email: string; companyRole: string; reason: string }): Promise<CompanyInvitation> {
    const res = await this.request<ApiResponse<CompanyInvitation>>(`/api/v1/companies/${encodeURIComponent(companyId)}/invitations`, { method: 'POST', body: JSON.stringify(payload) });
    return res.data;
  }

  public async acceptCompanyInvitation(inviteId: string): Promise<unknown> {
    const res = await this.request<ApiResponse<unknown>>(`/api/v1/companies/invitations/${encodeURIComponent(inviteId)}/accept`, { method: 'POST', body: JSON.stringify({}) });
    return res.data;
  }

  public async updateCompanyMemberRole(companyId: string, userId: string, companyRole: string, reason: string): Promise<unknown> {
    const res = await this.request<ApiResponse<unknown>>(`/api/v1/companies/${encodeURIComponent(companyId)}/members/${encodeURIComponent(userId)}`, { method: 'PATCH', body: JSON.stringify({ companyRole, reason }) });
    return res.data;
  }

  public async removeCompanyMember(companyId: string, userId: string, reason: string): Promise<unknown> {
    const res = await this.request<ApiResponse<unknown>>(`/api/v1/companies/${encodeURIComponent(companyId)}/members/${encodeURIComponent(userId)}`, { method: 'DELETE', body: JSON.stringify({ reason }) });
    return res.data;
  }

  public async updateCompanyProfile(companyId: string, payload: Record<string, string>): Promise<unknown> {
    const res = await this.request<ApiResponse<unknown>>(`/api/v1/companies/${encodeURIComponent(companyId)}`, { method: 'PUT', body: JSON.stringify(payload) });
    return res.data;
  }

  // Notifications & Preferences
  public async getNotifications(params?: {
    limit?: number;
    unreadOnly?: boolean;
    category?: string;
    cursor?: string;
  }): Promise<NotificationsListResponse> {
    const qs = new URLSearchParams();
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.unreadOnly) qs.set('unreadOnly', 'true');
    if (params?.category && params.category !== 'ALL') qs.set('category', params.category);
    if (params?.cursor) qs.set('cursor', params.cursor);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const res = await this.request<ApiResponse<NotificationsListResponse>>(`/api/v1/notifications${suffix}`);
    return res.data || { items: [], unreadCount: 0, nextCursor: null };
  }

  public async getNotificationById(notificationId: string): Promise<NotificationItem> {
    const res = await this.request<ApiResponse<NotificationItem>>(
      `/api/v1/notifications/${encodeURIComponent(notificationId)}`
    );
    return res.data;
  }

  public async markNotificationRead(notificationId: string): Promise<{ notificationId: string; isRead: boolean; readAt: string }> {
    const res = await this.request<ApiResponse<{ notificationId: string; isRead: boolean; readAt: string }>>(
      `/api/v1/notifications/${encodeURIComponent(notificationId)}/read`,
      { method: 'PATCH' }
    );
    return res.data;
  }

  public async markAllNotificationsRead(): Promise<{ markedCount: number; readAt: string }> {
    const res = await this.request<ApiResponse<{ markedCount: number; readAt: string }>>(
      '/api/v1/notifications/read-all',
      { method: 'PATCH' }
    );
    return res.data;
  }

  public async getNotificationPreferences(): Promise<NotificationPreferences> {
    const res = await this.request<ApiResponse<NotificationPreferences>>('/api/v1/notifications/preferences');
    return res.data;
  }

  public async updateNotificationPreferences(
    payload: Omit<NotificationPreferences, 'updatedAt'>
  ): Promise<NotificationPreferences> {
    const res = await this.request<ApiResponse<NotificationPreferences>>('/api/v1/notifications/preferences', {
      method: 'PUT',
      body: JSON.stringify(payload)
    });
    return res.data;
  }
}

export const api = new ApiService();

