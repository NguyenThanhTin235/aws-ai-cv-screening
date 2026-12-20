import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { UserProfile, UserRole } from '../types';
import { hasPermission as hasOne } from '../utils/permissions';
import { api } from '../services/api';

interface RegisterData {
  role: UserRole;
  email: string;
  password: string;
  fullName: string;
  phone?: string;
  companyName?: string;
}

interface AuthContextType {
  user: UserProfile | null;
  role: UserRole | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, pass: string) => Promise<{ success: boolean; role: UserRole }>;
  register: (data: RegisterData) => Promise<{ success: boolean; email: string }>;
  verifyOtp: (email: string, otp: string) => Promise<boolean>;
  resendOtp: (email: string) => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  confirmPasswordReset: (email: string, code: string, newPassword: string) => Promise<void>;
  logout: () => void;
  switchRole: (role: UserRole) => void;
  loginWithFederatedTokens: (tokens: { idToken: string; accessToken: string }, profile: Partial<UserProfile>) => void;
  hasPermission: (permission: string) => boolean;
  hasAnyPermission: (permissions: string[]) => boolean;
  refreshPermissions: () => Promise<void>;
  ensureCompanyAssociation: (companyName: string) => Promise<UserProfile>;
  logoutAllDevices: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const DEMO_USERS: Record<UserRole, UserProfile> = {
  candidate: {
    id: 'usr_cdd_001',
    email: 'nguyen.van.an@cloudjob.vn',
    fullName: 'Nguyễn Văn An',
    role: 'candidate',
    platformRole: 'candidate',
    accountStatus: 'ACTIVE',
    permissions: ['candidate:cv_vault', 'candidate:apply', 'candidate:privacy'],
    phone: '0912 345 678',
    createdAt: '2026-10-28T08:00:00Z'
  },
  recruiter: {
    id: 'usr_rct_001',
    email: 'recruiter@finstream.vn',
    fullName: 'Hoàng Thu Mai',
    role: 'recruiter',
    platformRole: 'recruiter',
    companyRole: 'company_owner',
    accountStatus: 'ACTIVE',
    permissions: ['company:read', 'company:update_profile', 'company_members:read', 'company_members:manage', 'jobs:create', 'jobs:manage_own', 'jobs:manage_company', 'applications:read', 'applications:decide', 'applications:review', 'applications:rescore', 'talent_pool:manage'],
    companyId: 'comp_finstream_001',
    companyName: 'FinStream Digital Bank',
    phone: '0988 765 432',
    createdAt: '2026-10-28T09:30:00Z'
  },
  admin: {
    id: 'usr_adm_001',
    email: 'portal-dev-admin@screening.aws.internal',
    fullName: 'AWS Portal Administrator',
    role: 'admin',
    platformRole: 'super_admin',
    accountStatus: 'ACTIVE',
    permissions: ['accounts:read', 'accounts:create_admin', 'accounts:update_status', 'accounts:assign_role', 'accounts:force_logout', 'accounts:reset_password', 'roles:read', 'roles:write', 'audit:read', 'moderation:jobs', 'moderation:companies', 'dsr:read', 'dsr:approve', 'ops:overview', 'ops:dlq', 'ops:dlq_destructive', 'monitoring:read', 'monitoring:incidents_manage', 'monitoring:security_read', 'monitoring:finops_read', 'system:site_config', 'cms:manage', 'company:read', 'company:update_profile', 'company_members:read', 'company_members:manage', 'jobs:create', 'jobs:manage_own', 'jobs:manage_company', 'applications:read', 'applications:decide', 'applications:review', 'applications:rescore', 'talent_pool:manage', 'candidate:cv_vault', 'candidate:apply', 'candidate:privacy'],
    createdAt: '2026-10-27T00:00:00Z'
  }
};

const USERS_REGISTRY_KEY = 'cloudjob_registered_users';
const ENABLE_DEMO_AUTH = import.meta.env.DEV && import.meta.env.VITE_ENABLE_DEMO_AUTH === 'true';
const DEMO_PASSWORD = import.meta.env.VITE_DEMO_PASSWORD || '';

// UX fallback for existing admin sessions created before the RBAC permissions endpoint was deployed.
// Backend authorization remains authoritative for every mutation and protected API request.
const ADMIN_NAV_PERMISSIONS = [
  'accounts:read', 'accounts:create_admin', 'accounts:update_status', 'accounts:assign_role',
  'accounts:force_logout', 'accounts:reset_password', 'roles:read', 'roles:write', 'audit:read',
  'ops:overview', 'ops:dlq', 'ops:dlq_destructive', 'dsr:read', 'monitoring:read',
  'monitoring:incidents_manage', 'monitoring:security_read', 'monitoring:finops_read'
];

const getRegisteredUsersMap = (): Record<string, UserProfile> => {
  try {
    const raw = localStorage.getItem(USERS_REGISTRY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, UserProfile & { password?: string }>;
      const sanitized: Record<string, UserProfile> = {};
      for (const [email, profile] of Object.entries(parsed)) {
        const safeProfile = { ...profile };
        delete (safeProfile as UserProfile & { password?: string }).password;
        sanitized[email] = safeProfile;
      }
      localStorage.setItem(USERS_REGISTRY_KEY, JSON.stringify(sanitized));
      return sanitized;
    }
  } catch (err) {
    console.error('Failed to parse registered users:', err);
  }
  const initial: Record<string, UserProfile> = {};
  Object.values(DEMO_USERS).forEach((demo) => {
    initial[demo.email.toLowerCase()] = { ...demo };
  });
  return initial;
};

const saveUserToRegistry = (profile: UserProfile) => {
  try {
    const registry = getRegisteredUsersMap();
    registry[profile.email.trim().toLowerCase()] = profile;
    localStorage.setItem(USERS_REGISTRY_KEY, JSON.stringify(registry));
  } catch (err) {
    console.error('Failed to save user in local registry:', err);
  }
};

const hydrateLocalCompanyName = (profile: UserProfile): UserProfile => {
  if (profile.companyName) return profile;
  const registeredProfile = getRegisteredUsersMap()[profile.email.trim().toLowerCase()];
  return registeredProfile?.companyName
    ? { ...profile, companyName: registeredProfile.companyName }
    : profile;
};

// Helper to format fallback display name nicely if user never registered
const formatDisplayName = (email: string): string => {
  const prefix = email.split('@')[0] || '';
  if (!prefix) return 'Ứng viên CloudJob';
  const parts = prefix.replace(/[._-]+/g, ' ').trim().split(/\s+/);
  return parts
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
};

const COGNITO_CLIENT_ID =
  import.meta.env.VITE_COGNITO_CLIENT_ID || '7tlfcur7qimvia9lmdjfj6t061';
const COGNITO_REGION = import.meta.env.VITE_REGION || 'us-east-1';

const decodeJwtPayload = (jwt: string): Record<string, any> | null => {
  try {
    const parts = jwt.split('.');
    if (parts.length !== 3) return null;
    const base64Url = parts[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    return JSON.parse(jsonPayload);
  } catch {
    return null;
  }
};

const isJwtExpired = (token: string): boolean => {
  if (token.split('.').length !== 3) return false;
  const payload = decodeJwtPayload(token);
  if (!payload || typeof payload.exp !== 'number') return false;
  return payload.exp * 1000 <= Date.now() + 30_000;
};

const cognitoInitiateAuth = async (
  authFlow: 'USER_PASSWORD_AUTH' | 'REFRESH_TOKEN_AUTH',
  authParameters: Record<string, string>
): Promise<{ IdToken?: string; AccessToken?: string; RefreshToken?: string }> => {
  const res = await fetch(`https://cognito-idp.${COGNITO_REGION}.amazonaws.com/`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-amz-json-1.1',
      'X-Amz-Target': 'AWSCognitoIdentityProviderService.InitiateAuth'
    },
    body: JSON.stringify({
      AuthFlow: authFlow,
      ClientId: COGNITO_CLIENT_ID,
      AuthParameters: authParameters
    })
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.AuthenticationResult) {
    throw new Error(data?.message || data?.__type || 'Cognito InitiateAuth failed');
  }
  return data.AuthenticationResult;
};

const cognitoRequest = async (target: string, body: Record<string, unknown>) => {
  const res = await fetch(`https://cognito-idp.${COGNITO_REGION}.amazonaws.com/`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-amz-json-1.1',
      'X-Amz-Target': `AWSCognitoIdentityProviderService.${target}`
    },
    body: JSON.stringify(body)
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const type = String(data?.__type || '');
    if (type.includes('UsernameExistsException')) {
      throw new Error('Email này đã được đăng ký. Vui lòng đăng nhập hoặc sử dụng Quên mật khẩu.');
    }
    if (type.includes('InvalidPasswordException')) {
      throw new Error('Mật khẩu chưa đạt yêu cầu bảo mật (tối thiểu 8 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt).');
    }
    if (type.includes('CodeMismatchException')) {
      throw new Error('Mã OTP không chính xác. Vui lòng kiểm tra lại email.');
    }
    if (type.includes('ExpiredCodeException')) {
      throw new Error('Mã OTP đã hết hạn. Vui lòng nhấn Gửi lại mã xác thực.');
    }
    if (type.includes('LimitExceededException') || type.includes('TooManyRequestsException')) {
      throw new Error('Bạn thao tác quá nhiều lần. Vui lòng đợi một lát rồi thử lại.');
    }
    throw new Error(data?.message || type || `Cognito ${target} failed`);
  }
  return data;
};

const resolveRoleFromCognitoPayload = (payload: Record<string, any> | null): UserRole => {
  const groups = Array.isArray(payload?.['cognito:groups']) ? payload['cognito:groups'] : [];
  const platformRole = payload?.['custom:platform_role'];
  if (platformRole === 'super_admin' || platformRole === 'ops_admin' || platformRole === 'moderator' || groups.includes('admin') || groups.includes('super_admin') || groups.includes('ops_admin') || groups.includes('moderator')) return 'admin';
  if (platformRole === 'recruiter' || groups.includes('recruiter')) return 'recruiter';
  return 'candidate';
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const userRef = useRef<UserProfile | null>(null);
  userRef.current = user;

  const logout = useCallback(() => {
    setUser(null);
    setToken(null);
    api.setToken(null);
    localStorage.removeItem('auth_token');
    localStorage.removeItem('auth_refresh_token');
    localStorage.removeItem('auth_user');
    localStorage.removeItem('candidate_applications');
    localStorage.removeItem('saved_job_ids');
    // Notice: cloudjob_registered_users is kept so user profile is preserved on next login!
  }, []);

  const refreshPermissions = useCallback(async () => {
    const activeToken = token || localStorage.getItem('auth_token');
    if (!activeToken || activeToken.startsWith('mock-jwt-token-')) return;
    api.setToken(activeToken);
    const permissionData = await api.getMyPermissions();
    const stored = localStorage.getItem('auth_user');
    const base = stored ? (JSON.parse(stored) as UserProfile) : userRef.current;
    if (!base) return;
    const updated: UserProfile = {
      ...base,
      id: permissionData.userId || base.id,
      email: permissionData.email || base.email,
      fullName: permissionData.fullName || base.fullName,
      companyName: permissionData.companyName || base.companyName,
      role: permissionData.role || base.role,
      platformRole: permissionData.platformRole as UserProfile['platformRole'],
      companyId: permissionData.companyId,
      companyRole: permissionData.companyRole as UserProfile['companyRole'],
      accountStatus: permissionData.accountStatus as UserProfile['accountStatus'],
      tokenVersion: permissionData.tokenVersion,
      permissions: permissionData.permissions || []
    };
    setUser(updated);
    localStorage.setItem('auth_user', JSON.stringify(updated));
    saveUserToRegistry(updated);
  }, [token]);

  const ensureCompanyAssociation = useCallback(async (companyName: string): Promise<UserProfile> => {
    const currentUser = userRef.current;
    if (!currentUser || currentUser.role !== 'recruiter') {
      throw new Error('Chỉ tài khoản nhà tuyển dụng mới có thể tạo hồ sơ doanh nghiệp.');
    }
    if (currentUser.companyId) return currentUser;

    const cleanCompanyName = companyName.trim() || currentUser.companyName?.trim() || '';
    if (!cleanCompanyName) {
      throw new Error('Tài khoản chưa có tên doanh nghiệp. Vui lòng hoàn tất thông tin doanh nghiệp trước khi đăng tin.');
    }

    const company = await api.createCompany({ companyName: cleanCompanyName });
    if (!company?.companyId) {
      throw new Error('Không thể tạo hồ sơ doanh nghiệp. Vui lòng thử lại.');
    }

    let updatedUser: UserProfile = {
      ...currentUser,
      companyName: cleanCompanyName,
      companyId: company.companyId,
      companyRole: 'company_owner'
    };

    const activeToken = token || localStorage.getItem('auth_token');
    if (activeToken && !activeToken.startsWith('mock-jwt-token-')) {
      const refreshToken = localStorage.getItem('auth_refresh_token');
      if (!refreshToken) {
        logout();
        throw new Error('Đã tạo hồ sơ doanh nghiệp. Vui lòng đăng nhập lại để tiếp tục đăng tin.');
      }

      try {
        const refreshed = await cognitoInitiateAuth('REFRESH_TOKEN_AUTH', {
          REFRESH_TOKEN: refreshToken
        });
        const newIdToken = refreshed.IdToken;
        if (!newIdToken) throw new Error('Cognito did not return a refreshed ID token.');
        const claims = decodeJwtPayload(newIdToken);
        updatedUser = {
          ...updatedUser,
          companyId: String(claims?.['custom:company_id'] || company.companyId),
          companyRole: (claims?.['custom:company_role'] as UserProfile['companyRole']) || 'company_owner',
          tokenVersion: Number(claims?.['custom:token_version']) || currentUser.tokenVersion
        };
        setToken(newIdToken);
        api.setToken(newIdToken);
        localStorage.setItem('auth_token', newIdToken);
      } catch {
        logout();
        throw new Error('Đã tạo hồ sơ doanh nghiệp. Vui lòng đăng nhập lại để tiếp tục đăng tin.');
      }
    }

    setUser(updatedUser);
    localStorage.setItem('auth_user', JSON.stringify(updatedUser));
    saveUserToRegistry(updatedUser);
    return updatedUser;
  }, [logout, token]);

  const logoutAllDevices = useCallback(async () => {
    await api.logoutAllDevices();
    logout();
  }, [logout]);

  const permissions = user?.permissions;
  const userRole = user?.role;

  const hasPermission = useCallback(
    (permission: string) => {
      const currentPermissions = permissions || [];
      if (hasOne(currentPermissions, permission)) return true;
      // Existing Cognito admin profiles may not have the newly added permission payload yet.
      // Show the management entry points while the API remains the final authorization gate.
      return userRole === 'admin' && currentPermissions.length === 0 && ADMIN_NAV_PERMISSIONS.includes(permission);
    },
    [permissions, userRole]
  );

  const hasAnyPermission = useCallback(
    (required: string[]) => required.some((permission) => hasPermission(permission)),
    [hasPermission]
  );

  useEffect(() => {
    let cancelled = false;

    const initSession = async () => {
      const savedToken = localStorage.getItem('auth_token');
      const savedUser = localStorage.getItem('auth_user');
      const savedRefreshToken = localStorage.getItem('auth_refresh_token');

      if (savedToken && savedUser) {
        try {
          const parsedUser = hydrateLocalCompanyName(JSON.parse(savedUser) as UserProfile);
          if (savedToken.startsWith('mock-jwt-token-') && !ENABLE_DEMO_AUTH) {
            throw new Error('Demo session is disabled outside local development.');
          }

          if (savedToken.split('.').length === 3 && isJwtExpired(savedToken)) {
            if (savedRefreshToken) {
              try {
                const refreshed = await cognitoInitiateAuth('REFRESH_TOKEN_AUTH', {
                  REFRESH_TOKEN: savedRefreshToken
                });
                const newIdToken = refreshed.IdToken;
                if (newIdToken && !cancelled) {
                  setUser(parsedUser);
                  setToken(newIdToken);
                  api.setToken(newIdToken);
                  localStorage.setItem('auth_token', newIdToken);
                  saveUserToRegistry(parsedUser);
                  setIsLoading(false);
                  return;
                }
              } catch {
                // Refresh failed; clear stale session below
              }
            }
            localStorage.removeItem('auth_token');
            localStorage.removeItem('auth_refresh_token');
            localStorage.removeItem('auth_user');
            api.setToken(null);
          } else {
            setUser(parsedUser);
            setToken(savedToken);
            api.setToken(savedToken);
            saveUserToRegistry(parsedUser);
          }
        } catch {
          localStorage.removeItem('auth_token');
          localStorage.removeItem('auth_refresh_token');
          localStorage.removeItem('auth_user');
          api.setToken(null);
        }
      }

      // Also migrate pending_registration if user registered previously
      const pending = localStorage.getItem('pending_registration');
      if (pending) {
        try {
          const parsedPending = JSON.parse(pending) as UserProfile;
          if (parsedPending && parsedPending.email) {
            saveUserToRegistry(parsedPending);
          }
        } catch {
          // ignore
        }
      }

      if (!cancelled) {
        setIsLoading(false);
      }
    };

    initSession();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!token || token.startsWith('mock-jwt-token-')) return;
    api.setToken(token);
    refreshPermissions().catch((error) => {
      console.warn('Could not refresh account permissions:', error);
    });
  }, [token, refreshPermissions]);

  const login = useCallback(async (email: string, pass: string): Promise<{ success: boolean; role: UserRole }> => {
    setIsLoading(true);
    const cleanEmail = email.trim();
    const normalizedEmail = cleanEmail.toLowerCase();

    // 1. Try real Cognito USER_PASSWORD_AUTH first
    try {
      const authResult = await cognitoInitiateAuth('USER_PASSWORD_AUTH', {
        USERNAME: cleanEmail,
        PASSWORD: pass
      });

      if (authResult.IdToken) {
        const idToken = authResult.IdToken;
        const payload = decodeJwtPayload(idToken);
        const role = resolveRoleFromCognitoPayload(payload);
        const registeredProfile = getRegisteredUsersMap()[normalizedEmail];
        const profile: UserProfile = hydrateLocalCompanyName({
          id: (payload?.sub as string) || `usr_${Date.now()}`,
          email: (payload?.email as string) || cleanEmail,
          fullName:
            (payload?.name as string) ||
            (payload?.given_name as string) ||
            formatDisplayName(cleanEmail),
          role,
          companyId: payload?.['custom:company_id'] as string | undefined,
          companyName: registeredProfile?.companyName,
          createdAt: new Date().toISOString()
        });

        setUser(profile);
        setToken(idToken);
        api.setToken(idToken);
        localStorage.setItem('auth_token', idToken);
        if (authResult.RefreshToken) {
          localStorage.setItem('auth_refresh_token', authResult.RefreshToken);
        } else {
          localStorage.removeItem('auth_refresh_token');
        }
        localStorage.setItem('auth_user', JSON.stringify(profile));
        saveUserToRegistry(profile);
        setIsLoading(false);

        return { success: true, role: profile.role };
      }
    } catch (err) {
      if (!ENABLE_DEMO_AUTH) {
        setIsLoading(false);
        throw err;
      }
    }

    if (!ENABLE_DEMO_AUTH || !DEMO_PASSWORD || pass !== DEMO_PASSWORD) {
      setIsLoading(false);
      throw new Error('Đăng nhập thất bại. Tài khoản demo chỉ khả dụng trong môi trường phát triển được bật rõ ràng.');
    }

    const registry = getRegisteredUsersMap();
    const registeredUser = registry[normalizedEmail];
    const matchedDemo = Object.values(DEMO_USERS).find(
      (d) => d.email.toLowerCase() === normalizedEmail
    );

    if (!registeredUser && !matchedDemo) {
      setIsLoading(false);
      throw new Error('Email hoặc mật khẩu không chính xác. Vui lòng kiểm tra lại.');
    }

    let profile: UserProfile;

    if (registeredUser && registeredUser.fullName) {
      profile = {
        ...registeredUser,
        email: cleanEmail
      };
    } else if (matchedDemo) {
      profile = {
        ...matchedDemo,
        email: cleanEmail
      };
      saveUserToRegistry(profile);
    } else {
      setIsLoading(false);
      throw new Error('Email hoặc mật khẩu không chính xác. Vui lòng kiểm tra lại.');
    }

    const mockToken = `mock-jwt-token-${profile.role}-${Date.now()}`;
    setUser(profile);
    setToken(mockToken);
    api.setToken(mockToken);

    localStorage.setItem('auth_token', mockToken);
    localStorage.removeItem('auth_refresh_token');
    localStorage.setItem('auth_user', JSON.stringify(profile));
    setIsLoading(false);

    return { success: true, role: profile.role };
  }, []);

  const register = useCallback(async (data: RegisterData): Promise<{ success: boolean; email: string }> => {
    setIsLoading(true);
    const cleanEmail = data.email.trim();
    const cleanFullName = data.fullName.trim();

    try {
      await cognitoRequest('SignUp', {
        ClientId: COGNITO_CLIENT_ID,
        Username: cleanEmail,
        Password: data.password,
        UserAttributes: [
          { Name: 'email', Value: cleanEmail },
          { Name: 'name', Value: cleanFullName }
        ]
      });

      const registeredProfile: UserProfile = {
        id: `usr_${Date.now()}`,
        email: cleanEmail,
        fullName: cleanFullName,
        role: data.role,
        companyName: data.companyName,
        phone: data.phone,
        createdAt: new Date().toISOString()
      };

      saveUserToRegistry(registeredProfile);
      localStorage.setItem('pending_registration', JSON.stringify(registeredProfile));

      setIsLoading(false);
      return { success: true, email: cleanEmail };
    } catch (err) {
      setIsLoading(false);
      throw err;
    }
  }, []);

  const resendOtp = useCallback(async (email: string): Promise<void> => {
    const cleanEmail = email.trim();
    await cognitoRequest('ResendConfirmationCode', {
      ClientId: COGNITO_CLIENT_ID,
      Username: cleanEmail
    });
  }, []);

  const verifyOtp = useCallback(async (email: string, otp: string): Promise<boolean> => {
    setIsLoading(true);
    const cleanEmail = email.trim();
    const cleanOtp = otp.trim();

    try {
      const pendingStr = localStorage.getItem('pending_registration');
      let pendingProfile: Partial<UserProfile> = {};
      if (pendingStr) {
        try {
          pendingProfile = JSON.parse(pendingStr) as UserProfile;
        } catch {
          // ignore
        }
      }

      await cognitoRequest('ConfirmSignUp', {
        ClientId: COGNITO_CLIENT_ID,
        Username: cleanEmail,
        ConfirmationCode: cleanOtp,
        ClientMetadata: {
          role: pendingProfile.role === 'recruiter' ? 'recruiter' : 'candidate',
          companyName: String(pendingProfile.companyName || '').trim()
        }
      });

      localStorage.removeItem('pending_registration');
      sessionStorage.removeItem('pending_auth_password');
      setIsLoading(false);
      return true;
    } catch (err) {
      setIsLoading(false);
      throw err;
    }
  }, []);

  const requestPasswordReset = useCallback(async (email: string): Promise<void> => {
    const cleanEmail = email.trim();
    await cognitoRequest('ForgotPassword', { ClientId: COGNITO_CLIENT_ID, Username: cleanEmail });
  }, []);

  const confirmPasswordReset = useCallback(async (email: string, code: string, newPassword: string): Promise<void> => {
    const cleanEmail = email.trim();
    await cognitoRequest('ConfirmForgotPassword', {
      ClientId: COGNITO_CLIENT_ID,
      Username: cleanEmail,
      ConfirmationCode: code.trim(),
      Password: newPassword
    });
  }, []);

  const switchRole = useCallback((newRole: UserRole) => {
    if (!ENABLE_DEMO_AUTH) return;
    const demo = DEMO_USERS[newRole];
    setUser(demo);
    const mockToken = `mock-jwt-token-${newRole}-${Date.now()}`;
    setToken(mockToken);
    api.setToken(mockToken);
    localStorage.setItem('auth_token', mockToken);
    localStorage.setItem('auth_user', JSON.stringify(demo));
  }, []);

  const loginWithFederatedTokens = useCallback((
    tokens: { idToken: string; accessToken: string },
    profileData: Partial<UserProfile>
  ) => {
    const detectedRole: UserRole = profileData.role || 'candidate';
    const profile: UserProfile = {
      id: profileData.id || `usr_google_${Date.now()}`,
      email: profileData.email || 'user@gmail.com',
      fullName: profileData.fullName || profileData.email?.split('@')[0] || 'Google User',
      role: detectedRole,
      avatarUrl: profileData.avatarUrl,
      createdAt: profileData.createdAt || new Date().toISOString()
    };

    setUser(profile);
    setToken(tokens.idToken);
    api.setToken(tokens.idToken);

    localStorage.setItem('auth_token', tokens.idToken);
    localStorage.setItem('auth_user', JSON.stringify(profile));
    saveUserToRegistry(profile);
  }, []);

  const contextValue = useMemo<AuthContextType>(
    () => ({
      user,
      role: user?.role || null,
      token,
      isAuthenticated: !!user,
      isLoading,
      login,
      register,
      verifyOtp,
      resendOtp,
      requestPasswordReset,
      confirmPasswordReset,
      logout,
      switchRole,
      loginWithFederatedTokens,
      hasPermission,
      hasAnyPermission,
      refreshPermissions,
      ensureCompanyAssociation,
      logoutAllDevices
    }),
    [
      user,
      token,
      isLoading,
      login,
      register,
      verifyOtp,
      resendOtp,
      requestPasswordReset,
      confirmPasswordReset,
      logout,
      switchRole,
      loginWithFederatedTokens,
      hasPermission,
      hasAnyPermission,
      refreshPermissions,
      ensureCompanyAssociation,
      logoutAllDevices
    ]
  );

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

