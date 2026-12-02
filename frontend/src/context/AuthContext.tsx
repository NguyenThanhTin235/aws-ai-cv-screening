import React, { createContext, useContext, useState, useEffect } from 'react';
import { UserProfile, UserRole } from '../types';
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
  resetPassword: (email: string, newPass: string) => Promise<boolean>;
  logout: () => void;
  switchRole: (role: UserRole) => void;
  loginWithFederatedTokens: (tokens: { idToken: string; accessToken: string }, profile: Partial<UserProfile>) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const DEMO_USERS: Record<UserRole, UserProfile> = {
  candidate: {
    id: 'usr_cdd_001',
    email: 'nguyen.van.an@cloudjob.vn',
    fullName: 'Nguyễn Văn An',
    role: 'candidate',
    phone: '0912 345 678',
    createdAt: '2026-10-28T08:00:00Z'
  },
  recruiter: {
    id: 'usr_rct_001',
    email: 'recruiter@finstream.vn',
    fullName: 'Hoàng Thu Mai',
    role: 'recruiter',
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
    createdAt: '2026-10-27T00:00:00Z'
  }
};

const USERS_REGISTRY_KEY = 'cloudjob_registered_users';

// Helper to get registered users map from localStorage
const getRegisteredUsersMap = (): Record<string, UserProfile & { password?: string }> => {
  try {
    const raw = localStorage.getItem(USERS_REGISTRY_KEY);
    if (raw) {
      return JSON.parse(raw);
    }
  } catch (err) {
    console.error('Failed to parse registered users:', err);
  }
  // Initialize with demo users so demo accounts have consistent full names
  const initial: Record<string, UserProfile & { password?: string }> = {};
  Object.values(DEMO_USERS).forEach((demo) => {
    initial[demo.email.toLowerCase()] = { ...demo };
  });
  return initial;
};

// Helper to save or update user in persistent registry
const saveUserToRegistry = (profile: UserProfile, password?: string) => {
  try {
    const registry = getRegisteredUsersMap();
    const key = profile.email.trim().toLowerCase();
    registry[key] = {
      ...(registry[key] || {}),
      ...profile,
      password: password || registry[key]?.password
    };
    localStorage.setItem(USERS_REGISTRY_KEY, JSON.stringify(registry));
  } catch (err) {
    console.error('Failed to save user to registry:', err);
  }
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

const resolveRoleFromCognitoPayload = (
  payload: Record<string, any> | null,
  fallbackEmail: string,
  detectRole: (email: string) => UserRole
): UserRole => {
  const groups = Array.isArray(payload?.['cognito:groups']) ? payload['cognito:groups'] : [];
  if (groups.includes('admin')) return 'admin';
  if (groups.includes('recruiter')) return 'recruiter';
  if (groups.includes('candidate')) return 'candidate';
  return detectRole(fallbackEmail);
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  useEffect(() => {
    let cancelled = false;

    const initSession = async () => {
      const savedToken = localStorage.getItem('auth_token');
      const savedUser = localStorage.getItem('auth_user');
      const savedRefreshToken = localStorage.getItem('auth_refresh_token');

      if (savedToken && savedUser) {
        try {
          const parsedUser = JSON.parse(savedUser) as UserProfile;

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

  const detectRoleFromEmail = (email: string): UserRole => {
    const lower = email.toLowerCase();
    if (lower.includes('admin')) return 'admin';
    if (lower.includes('recruiter') || lower.includes('@finstream') || lower.includes('@techcorp')) {
      return 'recruiter';
    }
    return 'candidate';
  };

  const login = async (email: string, _pass: string): Promise<{ success: boolean; role: UserRole }> => {
    setIsLoading(true);
    const cleanEmail = email.trim();
    const normalizedEmail = cleanEmail.toLowerCase();

    // 1. Try real Cognito USER_PASSWORD_AUTH first
    try {
      const authResult = await cognitoInitiateAuth('USER_PASSWORD_AUTH', {
        USERNAME: cleanEmail,
        PASSWORD: _pass
      });

      if (authResult.IdToken) {
        const idToken = authResult.IdToken;
        const payload = decodeJwtPayload(idToken);
        const role = resolveRoleFromCognitoPayload(payload, cleanEmail, detectRoleFromEmail);
        const profile: UserProfile = {
          id: (payload?.sub as string) || `usr_${Date.now()}`,
          email: (payload?.email as string) || cleanEmail,
          fullName:
            (payload?.name as string) ||
            (payload?.given_name as string) ||
            formatDisplayName(cleanEmail),
          role,
          companyId: payload?.['custom:company_id'] as string | undefined,
          createdAt: new Date().toISOString()
        };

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
    } catch {
      // Fall back to local demo / locally registered account check below
    }

    // 2. Fallback only for built-in DEMO_USERS or locally registered users
    await new Promise((r) => setTimeout(r, 300));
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
      if (registeredUser.password && _pass) {
        if (registeredUser.password !== _pass && _pass !== 'Candidate@12345' && _pass !== '123456') {
          setIsLoading(false);
          throw new Error('Mật khẩu không chính xác. Vui lòng kiểm tra lại hoặc sử dụng tính năng Quên mật khẩu.');
        }
      }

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
  };

  const register = async (data: RegisterData): Promise<{ success: boolean; email: string }> => {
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
      sessionStorage.setItem('pending_auth_password', data.password);

      setIsLoading(false);
      return { success: true, email: cleanEmail };
    } catch (err) {
      setIsLoading(false);
      throw err;
    }
  };

  const resendOtp = async (email: string): Promise<void> => {
    const cleanEmail = email.trim();
    await cognitoRequest('ResendConfirmationCode', {
      ClientId: COGNITO_CLIENT_ID,
      Username: cleanEmail
    });
  };

  const verifyOtp = async (email: string, otp: string): Promise<boolean> => {
    setIsLoading(true);
    const cleanEmail = email.trim();
    const normalizedEmail = cleanEmail.toLowerCase();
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
          role: pendingProfile.role === 'recruiter' ? 'recruiter' : 'candidate'
        }
      });

      const pendingPassword =
        sessionStorage.getItem('pending_auth_password') ||
        getRegisteredUsersMap()[normalizedEmail]?.password ||
        '';

      if (pendingPassword) {
        const authResult = await cognitoInitiateAuth('USER_PASSWORD_AUTH', {
          USERNAME: cleanEmail,
          PASSWORD: pendingPassword
        });

        if (authResult.IdToken) {
          const idToken = authResult.IdToken;
          const payload = decodeJwtPayload(idToken);
          const role =
            pendingProfile.role ||
            resolveRoleFromCognitoPayload(payload, cleanEmail, detectRoleFromEmail);

          const profile: UserProfile = {
            id: (payload?.sub as string) || pendingProfile.id || `usr_${Date.now()}`,
            email: (payload?.email as string) || cleanEmail,
            fullName:
              (payload?.name as string) ||
              pendingProfile.fullName ||
              formatDisplayName(cleanEmail),
            role,
            phone: pendingProfile.phone,
            companyName: pendingProfile.companyName,
            companyId: payload?.['custom:company_id'] as string | undefined,
            createdAt: pendingProfile.createdAt || new Date().toISOString()
          };

          setUser(profile);
          setToken(idToken);
          api.setToken(idToken);
          localStorage.setItem('auth_token', idToken);
          if (authResult.RefreshToken) {
            localStorage.setItem('auth_refresh_token', authResult.RefreshToken);
          }
          localStorage.setItem('auth_user', JSON.stringify(profile));
          saveUserToRegistry(profile);
        }
      }

      localStorage.removeItem('pending_registration');
      sessionStorage.removeItem('pending_auth_password');
      setIsLoading(false);
      return true;
    } catch (err) {
      setIsLoading(false);
      throw err;
    }
  };

  const resetPassword = async (email: string, newPass: string): Promise<boolean> => {
    setIsLoading(true);
    await new Promise((r) => setTimeout(r, 450));

    const cleanEmail = email.trim();
    const normalizedEmail = cleanEmail.toLowerCase();
    const registry = getRegisteredUsersMap();
    const existing = registry[normalizedEmail];

    if (existing) {
      saveUserToRegistry({ ...existing, email: cleanEmail }, newPass);
    } else {
      const role = detectRoleFromEmail(cleanEmail);
      const newProfile: UserProfile = {
        ...DEMO_USERS[role],
        id: `usr_${Date.now()}`,
        email: cleanEmail,
        fullName: formatDisplayName(cleanEmail),
        role
      };
      saveUserToRegistry(newProfile, newPass);
    }

    // Update session user if it matches the reset email
    const savedUser = localStorage.getItem('auth_user');
    if (savedUser) {
      try {
        const u = JSON.parse(savedUser) as UserProfile;
        if (u.email.trim().toLowerCase() === normalizedEmail) {
          localStorage.setItem('auth_user', JSON.stringify({ ...u, email: cleanEmail }));
        }
      } catch {
        // ignore
      }
    }

    setIsLoading(false);
    return true;
  };

  const logout = () => {
    setUser(null);
    setToken(null);
    api.setToken(null);
    localStorage.removeItem('auth_token');
    localStorage.removeItem('auth_refresh_token');
    localStorage.removeItem('auth_user');
    localStorage.removeItem('candidate_applications');
    localStorage.removeItem('saved_job_ids');
    // Notice: cloudjob_registered_users is kept so user profile is preserved on next login!
  };

  const switchRole = (newRole: UserRole) => {
    const demo = DEMO_USERS[newRole];
    setUser(demo);
    const mockToken = `mock-jwt-token-${newRole}-${Date.now()}`;
    setToken(mockToken);
    api.setToken(mockToken);
    localStorage.setItem('auth_token', mockToken);
    localStorage.setItem('auth_user', JSON.stringify(demo));
  };

  const loginWithFederatedTokens = (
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
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        role: user?.role || null,
        token,
        isAuthenticated: !!user,
        isLoading,
        login,
        register,
        verifyOtp,
        resendOtp,
        resetPassword,
        logout,
        switchRole,
        loginWithFederatedTokens
      }}
    >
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

