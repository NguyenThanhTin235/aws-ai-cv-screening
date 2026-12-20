import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../services/api';
import type { CmsContactData, SiteConfigData, SiteThemeConfig } from '../types';

const STORAGE_KEY = 'cloudjob_site_config_v1';
const CONTACT_STORAGE_KEY = 'cloudjob_cms_contact_v1';

export const DEFAULT_SITE_CONFIG: SiteConfigData = {
  theme: {
    primaryColor: '#095744',
    accentColor: '#1b6e66',
    surfaceColor: '#f8fafc',
    fontFamily: 'Plus Jakarta Sans',
    baseFontSize: 16,
    headingScale: 1.0
  },
  maintenance: {
    enabled: false,
    title: 'Hệ thống đang bảo trì định kỳ',
    message: 'Chúng tôi đang nâng cấp hệ thống để phục vụ tốt hơn. Vui lòng quay lại sau.',
    expectedEndAt: '',
    contactEmail: 'support@cloudjob.vn'
  }
};

export const DEFAULT_CONTACT_DATA: CmsContactData = {
  title: 'Liên hệ CloudJob',
  subtitle: 'Đội ngũ hỗ trợ ứng viên và doanh nghiệp tuyển dụng',
  companyName: 'Nền tảng Tuyển dụng CloudJob',
  email: 'support@cloudjob.vn',
  hotline: '1900 6868',
  address: 'Tầng 12, Tòa nhà Công nghệ, Quận 1, TP. Hồ Chí Minh',
  workingHours: 'Thứ 2 - Thứ 6: 08:30 - 17:30',
  responseSla: '24h',
  note: 'Đối với yêu cầu doanh nghiệp hoặc hợp tác tích hợp, vui lòng gửi email kèm thông tin công ty.'
};

function resolveFontStack(fontName: string): string {
  if (fontName === 'System UI') {
    return "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
  }
  return `'${fontName}', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`;
}

const SECONDARY_FONT_URLS: Record<string, string> = {
  'Be Vietnam Pro':
    'https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700;800&display=swap',
  Inter: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap',
  Roboto: 'https://fonts.googleapis.com/css2?family=Roboto:wght@400;500;700&display=swap'
};

function ensureSecondaryFontLoaded(fontName: string): void {
  const href = SECONDARY_FONT_URLS[fontName];
  if (!href || typeof document === 'undefined') return;
  if (document.head.querySelector(`link[data-cloudjob-font="${fontName}"]`)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  link.setAttribute('data-cloudjob-font', fontName);
  document.head.appendChild(link);
}

export function applyThemeToDocument(theme: SiteThemeConfig): void {
  if (typeof document === 'undefined') return;
  ensureSecondaryFontLoaded(theme.fontFamily);
  const root = document.documentElement;
  const primary = theme.primaryColor || DEFAULT_SITE_CONFIG.theme.primaryColor;
  const accent = theme.accentColor || DEFAULT_SITE_CONFIG.theme.accentColor;
  const surface = theme.surfaceColor || DEFAULT_SITE_CONFIG.theme.surfaceColor;
  const baseSize = theme.baseFontSize || 16;
  const headingScale = theme.headingScale || 1.0;

  root.style.setProperty('--color-primary', primary);
  root.style.setProperty('--color-primary-container', accent);
  root.style.setProperty('--accent', accent);
  root.style.setProperty('--color-surface-tint', accent);
  root.style.setProperty('--surface', surface);
  root.style.setProperty('--color-surface', surface);
  root.style.setProperty('--font-family', resolveFontStack(theme.fontFamily));
  root.style.fontSize = `${baseSize}px`;
  root.style.setProperty('--font-scale', String(baseSize / 16));
  root.style.setProperty('--heading-scale', String(headingScale));
}

function readCachedConfig(): SiteConfigData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SITE_CONFIG;
    const parsed = JSON.parse(raw) as Partial<SiteConfigData>;
    return {
      theme: { ...DEFAULT_SITE_CONFIG.theme, ...(parsed.theme || {}) },
      maintenance: { ...DEFAULT_SITE_CONFIG.maintenance, ...(parsed.maintenance || {}) },
      updatedAt: parsed.updatedAt ?? null,
      updatedBy: parsed.updatedBy ?? null
    };
  } catch {
    return DEFAULT_SITE_CONFIG;
  }
}

function readCachedContact(): CmsContactData {
  try {
    const raw = localStorage.getItem(CONTACT_STORAGE_KEY);
    if (!raw) return DEFAULT_CONTACT_DATA;
    const parsed = JSON.parse(raw) as Partial<CmsContactData>;
    return { ...DEFAULT_CONTACT_DATA, ...parsed };
  } catch {
    return DEFAULT_CONTACT_DATA;
  }
}

interface SiteConfigContextValue {
  config: SiteConfigData;
  contact: CmsContactData;
  loading: boolean;
  refreshConfig: () => Promise<void>;
  refreshContact: () => Promise<void>;
  applyLocalConfig: (next: SiteConfigData) => void;
  applyLocalContact: (next: CmsContactData) => void;
}

const SiteConfigContext = createContext<SiteConfigContextValue>({
  config: DEFAULT_SITE_CONFIG,
  contact: DEFAULT_CONTACT_DATA,
  loading: false,
  refreshConfig: async () => {},
  refreshContact: async () => {},
  applyLocalConfig: () => {},
  applyLocalContact: () => {}
});

export const SiteConfigProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [config, setConfig] = useState<SiteConfigData>(() => {
    const initial = readCachedConfig();
    applyThemeToDocument(initial.theme);
    return initial;
  });
  const [contact, setContact] = useState<CmsContactData>(() => readCachedContact());
  const [loading, setLoading] = useState(true);

  const applyLocalConfig = useCallback((next: SiteConfigData) => {
    const normalized: SiteConfigData = {
      theme: { ...DEFAULT_SITE_CONFIG.theme, ...(next.theme || {}) },
      maintenance: { ...DEFAULT_SITE_CONFIG.maintenance, ...(next.maintenance || {}) },
      updatedAt: next.updatedAt ?? null,
      updatedBy: next.updatedBy ?? null
    };
    setConfig(normalized);
    applyThemeToDocument(normalized.theme);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore storage quota issues
    }
  }, []);

  const applyLocalContact = useCallback((next: CmsContactData) => {
    const normalized: CmsContactData = {
      ...DEFAULT_CONTACT_DATA,
      ...next
    };
    setContact(normalized);
    try {
      localStorage.setItem(CONTACT_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore storage quota issues
    }
  }, []);

  const refreshConfig = useCallback(async () => {
    try {
      const remote = await api.getPublicSiteConfig();
      if (remote) {
        applyLocalConfig(remote);
      }
    } catch {
      // Keep cached/default config when offline or endpoint unavailable
    } finally {
      setLoading(false);
    }
  }, [applyLocalConfig]);

  const refreshContact = useCallback(async () => {
    try {
      const remote = await api.getPublicContactPage();
      if (remote) {
        applyLocalContact(remote);
      }
    } catch {
      // Keep cached/default contact when offline or endpoint unavailable
    }
  }, [applyLocalContact]);

  useEffect(() => {
    Promise.all([refreshConfig(), refreshContact()]);
  }, [refreshConfig, refreshContact]);

  const value = useMemo(
    () => ({ config, contact, loading, refreshConfig, refreshContact, applyLocalConfig, applyLocalContact }),
    [config, contact, loading, refreshConfig, refreshContact, applyLocalConfig, applyLocalContact]
  );

  return (
    <SiteConfigContext.Provider value={value}>
      {children}
    </SiteConfigContext.Provider>
  );
};

export const useSiteConfig = () => useContext(SiteConfigContext);
