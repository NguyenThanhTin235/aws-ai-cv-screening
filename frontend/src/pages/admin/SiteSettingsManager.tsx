import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { DEFAULT_SITE_CONFIG, useSiteConfig } from '../../context/SiteConfigContext';
import type { SiteMaintenanceConfig, SiteThemeConfig } from '../../types';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';
import { AdminSkeleton } from '../../components/admin/AdminSkeleton';

const COLOR_PRESETS = [
  { name: 'Xanh rừng mặc định', primaryColor: '#095744', accentColor: '#1b6e66', surfaceColor: '#f8fafc' },
  { name: 'Xanh dương doanh nghiệp', primaryColor: '#1d4ed8', accentColor: '#2563eb', surfaceColor: '#f8fafc' },
  { name: 'Xanh ngọc hiện đại', primaryColor: '#0f766e', accentColor: '#14b8a6', surfaceColor: '#f8fafc' },
  { name: 'Xám đá tối giản', primaryColor: '#334155', accentColor: '#475569', surfaceColor: '#f8fafc' }
];

const FONT_OPTIONS = [
  { value: 'Plus Jakarta Sans', label: 'Plus Jakarta Sans (Mặc định)' },
  { value: 'Be Vietnam Pro', label: 'Be Vietnam Pro' },
  { value: 'Inter', label: 'Inter' },
  { value: 'Roboto', label: 'Roboto' },
  { value: 'System UI', label: 'Font hệ thống (System UI)' }
];

const FONT_SIZES = [14, 15, 16, 17, 18];

export const SiteSettingsManager: React.FC = () => {
  const { config, applyLocalConfig } = useSiteConfig();
  const [theme, setTheme] = useState<SiteThemeConfig>(config.theme);
  const [maintenance, setMaintenance] = useState<SiteMaintenanceConfig>(config.maintenance);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmMaintenanceOpen, setConfirmMaintenanceOpen] = useState(false);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    api
      .getAdminSiteConfig()
      .then((res) => {
        if (!mounted || !res) return;
        setTheme(res.theme);
        setMaintenance(res.maintenance);
        applyLocalConfig(res);
      })
      .catch((err: any) => {
        if (mounted) setError(err?.message || 'Không thể tải cấu hình website.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [applyLocalConfig]);

  const saveConfig = async (nextTheme: SiteThemeConfig, nextMaint: SiteMaintenanceConfig, msg: string) => {
    setSaving(true);
    setNotice(null);
    setError(null);
    try {
      const saved = await api.updateAdminSiteConfig({
        theme: nextTheme,
        maintenance: nextMaint
      });
      setTheme(saved.theme);
      setMaintenance(saved.maintenance);
      applyLocalConfig(saved);
      setNotice(msg);
    } catch (err: any) {
      setError(err?.message || 'Lưu cấu hình website thất bại.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaultTheme = async () => {
    const defTheme = DEFAULT_SITE_CONFIG.theme;
    setTheme(defTheme);
    await saveConfig(defTheme, maintenance, 'Đã khôi phục màu sắc và font chữ mặc định của hệ thống.');
  };

  const handleResetDefaultMaintenance = async () => {
    const defMaint: SiteMaintenanceConfig = {
      ...DEFAULT_SITE_CONFIG.maintenance,
      enabled: maintenance.enabled
    };
    setMaintenance(defMaint);
    await saveConfig(theme, defMaint, 'Đã khôi phục nội dung thông báo bảo trì mặc định.');
  };

  const handleConfirmToggleMaintenance = async () => {
    const nextMaint: SiteMaintenanceConfig = {
      ...maintenance,
      enabled: !maintenance.enabled
    };
    setConfirmMaintenanceOpen(false);
    await saveConfig(
      theme,
      nextMaint,
      nextMaint.enabled
        ? 'Đã chuyển website sang chế độ Bảo trì. Người dùng bên ngoài không thể truy cập.'
        : 'Đã mở lại website hoạt động bình thường.'
    );
  };

  return (
    <div className="rbac-page">
      <AdminPageHeader title="Cấu hình website" subtitle="Quản lý giao diện, kiểu chữ và chế độ bảo trì của cổng CloudJob." breadcrumbs={['Quản trị', 'Cấu hình hệ thống', 'Cấu hình website']} />
      {notice && (
        <div className="ad-card" style={{ marginBottom: '16px', borderColor: 'var(--color-primary)', color: 'var(--color-primary)' }}>
          {notice}
        </div>
      )}
      {error && (
        <div className="ad-card" style={{ marginBottom: '16px', borderColor: '#b42318', color: '#b42318' }}>
          {error}
        </div>
      )}

      {loading && <AdminSkeleton variant="dashboard" label="Đang tải cấu hình website" />}

      {!loading && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Section 1 & 2: Colors, Font, Size + Live Preview */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(340px, 100%), 1fr))', gap: '20px' }}>
            <div className="ad-card">
              <h2 style={{ margin: '0 0 14px 0', fontSize: '16px', fontWeight: 800 }}>
                Màu sắc, Font chữ và Cỡ chữ
              </h2>

              <div style={{ marginBottom: '16px' }}>
                <div className="ad-form-label">Bảng màu gợi ý</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  {COLOR_PRESETS.map((preset) => {
                    const isSelected = theme.primaryColor.toLowerCase() === preset.primaryColor.toLowerCase();
                    return (
                      <button
                        key={preset.name}
                        type="button"
                        className={`ad-btn ${isSelected ? 'ad-btn-primary' : ''}`}
                        style={{ padding: '6px 12px', fontSize: '12.5px' }}
                        onClick={() =>
                          setTheme({
                            ...theme,
                            primaryColor: preset.primaryColor,
                            accentColor: preset.accentColor,
                            surfaceColor: preset.surfaceColor
                          })
                        }
                      >
                        {preset.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(150px, 100%), 1fr))', gap: '12px', marginBottom: '16px' }}>
                <div>
                  <label className="ad-form-label">Màu chủ đạo</label>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <input
                      type="color"
                      value={theme.primaryColor}
                      onChange={(e) => setTheme({ ...theme, primaryColor: e.target.value })}
                      style={{ width: '38px', height: '36px', border: '1px solid #e2e8f0', borderRadius: '6px', cursor: 'pointer' }}
                    />
                    <input
                      type="text"
                      className="ad-input"
                      style={{ minWidth: 'unset', width: '100%', fontFamily: 'monospace' }}
                      value={theme.primaryColor}
                      onChange={(e) => setTheme({ ...theme, primaryColor: e.target.value })}
                    />
                  </div>
                </div>
                <div>
                  <label className="ad-form-label">Màu nhấn</label>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <input
                      type="color"
                      value={theme.accentColor}
                      onChange={(e) => setTheme({ ...theme, accentColor: e.target.value })}
                      style={{ width: '38px', height: '36px', border: '1px solid #e2e8f0', borderRadius: '6px', cursor: 'pointer' }}
                    />
                    <input
                      type="text"
                      className="ad-input"
                      style={{ minWidth: 'unset', width: '100%', fontFamily: 'monospace' }}
                      value={theme.accentColor}
                      onChange={(e) => setTheme({ ...theme, accentColor: e.target.value })}
                    />
                  </div>
                </div>
                <div>
                  <label className="ad-form-label">Màu nền trang</label>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <input
                      type="color"
                      value={theme.surfaceColor}
                      onChange={(e) => setTheme({ ...theme, surfaceColor: e.target.value })}
                      style={{ width: '38px', height: '36px', border: '1px solid #e2e8f0', borderRadius: '6px', cursor: 'pointer' }}
                    />
                    <input
                      type="text"
                      className="ad-input"
                      style={{ minWidth: 'unset', width: '100%', fontFamily: 'monospace' }}
                      value={theme.surfaceColor}
                      onChange={(e) => setTheme({ ...theme, surfaceColor: e.target.value })}
                    />
                  </div>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(180px, 100%), 1fr))', gap: '12px', marginBottom: '18px' }}>
                <div>
                  <label className="ad-form-label">Font chữ toàn trang (Fontsite)</label>
                  <select
                    className="ad-input"
                    style={{ width: '100%', minWidth: 'unset' }}
                    value={theme.fontFamily}
                    onChange={(e) => setTheme({ ...theme, fontFamily: e.target.value })}
                  >
                    {FONT_OPTIONS.map((f) => (
                      <option key={f.value} value={f.value}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="ad-form-label">Cỡ chữ cơ bản</label>
                  <select
                    className="ad-input"
                    style={{ width: '100%', minWidth: 'unset' }}
                    value={theme.baseFontSize}
                    onChange={(e) => setTheme({ ...theme, baseFontSize: Number(e.target.value) })}
                  >
                    {FONT_SIZES.map((sz) => (
                      <option key={sz} value={sz}>
                        {sz}px {sz === 16 ? '(Chuẩn)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="ad-form-label">Tỷ lệ tiêu đề</label>
                  <select
                    className="ad-input"
                    style={{ width: '100%', minWidth: 'unset' }}
                    value={theme.headingScale}
                    onChange={(e) => setTheme({ ...theme, headingScale: Number(e.target.value) })}
                  >
                    <option value={0.95}>Nhỏ gọn (0.95x)</option>
                    <option value={1}>Tiêu chuẩn (1.0x)</option>
                    <option value={1.1}>Nổi bật (1.1x)</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                <button type="button" className="ad-btn" disabled={saving} onClick={handleResetDefaultTheme}>
                  Khôi phục mặc định
                </button>
                <button
                  type="button"
                  className="ad-btn ad-btn-primary"
                  disabled={saving}
                  onClick={() =>
                    saveConfig(theme, maintenance, 'Đã lưu cấu hình màu sắc, font chữ và cỡ chữ toàn website.')
                  }
                >
                  {saving ? 'Đang lưu...' : 'Lưu cấu hình giao diện'}
                </button>
              </div>
            </div>

            {/* Live Preview Card */}
            <div className="ad-card" style={{ backgroundColor: theme.surfaceColor }}>
              <div className="ad-stat-label" style={{ marginBottom: '12px' }}>
                Xem trước trực tiếp
              </div>
              <div
                style={{
                  backgroundColor: '#ffffff',
                  border: '1px solid #e2e8f0',
                  borderRadius: '12px',
                  padding: '20px',
                  fontFamily:
                    theme.fontFamily === 'System UI'
                      ? "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
                      : `'${theme.fontFamily}', sans-serif`,
                  fontSize: `${theme.baseFontSize}px`
                }}
              >
                <div
                  style={{
                    display: 'inline-block',
                    padding: '3px 10px',
                    borderRadius: '999px',
                    backgroundColor: `color-mix(in srgb, ${theme.primaryColor} 10%, #ffffff)`,
                    color: theme.primaryColor,
                    border: `1px solid ${theme.accentColor}`,
                    fontSize: '0.75em',
                    fontWeight: 700,
                    marginBottom: '10px'
                  }}
                >
                  Mẫu hiển thị giao diện
                </div>
                <h3
                  style={{
                    margin: '0 0 8px 0',
                    fontSize: `${1.25 * theme.headingScale}em`,
                    fontWeight: 800,
                    color: '#0f172a'
                  }}
                >
                  Kỹ sư Điện toán Đám mây AWS (Senior)
                </h3>
                <p style={{ margin: '0 0 16px 0', fontSize: '0.9em', color: '#475569', lineHeight: 1.6 }}>
                  Đây là đoạn văn bản mẫu minh họa cho font chữ {theme.fontFamily} với cỡ chữ {theme.baseFontSize}px trên nền {theme.surfaceColor}.
                </p>
                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                  <span
                    style={{
                      padding: '8px 16px',
                      borderRadius: '8px',
                      backgroundColor: theme.primaryColor,
                      color: '#ffffff',
                      fontSize: '0.85em',
                      fontWeight: 700
                    }}
                  >
                    Nút chính
                  </span>
                  <span
                    style={{
                      padding: '8px 16px',
                      borderRadius: '8px',
                      backgroundColor: '#ffffff',
                      color: theme.accentColor,
                      border: `1px solid ${theme.accentColor}`,
                      fontSize: '0.85em',
                      fontWeight: 700
                    }}
                  >
                    Nút phụ
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Section 3: Maintenance Mode */}
          <div className="ad-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '16px', flexWrap: 'wrap', marginBottom: '16px' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>
                  Đóng / Mở Website (Chế độ Bảo trì)
                </h2>
                <p style={{ margin: '4px 0 0 0', fontSize: '13px', color: '#64748b' }}>
                  Khi bật bảo trì, toàn bộ khách truy cập, ứng viên và nhà tuyển dụng sẽ thấy trang thông báo bảo trì. Trang quản trị (/admin) và đăng nhập (/login) vẫn hoạt động bình thường.
                </p>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <span className={`ad-badge ${maintenance.enabled ? 'ad-badge-danger' : 'ad-badge-ok'}`}>
                  {maintenance.enabled ? 'Trạng thái: Đang bảo trì' : 'Trạng thái: Đang hoạt động'}
                </span>
                <button
                  type="button"
                  className={`ad-btn ${maintenance.enabled ? 'ad-btn-primary' : 'ad-btn-danger'}`}
                  disabled={saving}
                  onClick={() => setConfirmMaintenanceOpen(true)}
                >
                  {maintenance.enabled ? 'Mở lại website' : 'Đóng website (Bật bảo trì)'}
                </button>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))', gap: '14px' }}>
              <div>
                <label className="ad-form-label">Tiêu đề thông báo bảo trì</label>
                <input
                  type="text"
                  className="ad-input"
                  style={{ width: '100%', minWidth: 'unset' }}
                  value={maintenance.title}
                  onChange={(e) => setMaintenance({ ...maintenance, title: e.target.value })}
                />
              </div>
              <div>
                <label className="ad-form-label">Thời gian dự kiến mở lại</label>
                <input
                  type="datetime-local"
                  className="ad-input"
                  style={{ width: '100%', minWidth: 'unset' }}
                  value={maintenance.expectedEndAt || ''}
                  onChange={(e) => setMaintenance({ ...maintenance, expectedEndAt: e.target.value })}
                />
              </div>
              <div>
                <label className="ad-form-label">Email hỗ trợ khẩn cấp</label>
                <input
                  type="email"
                  className="ad-input"
                  style={{ width: '100%', minWidth: 'unset' }}
                  value={maintenance.contactEmail}
                  onChange={(e) => setMaintenance({ ...maintenance, contactEmail: e.target.value })}
                />
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <label className="ad-form-label">Nội dung thông báo chi tiết</label>
                <textarea
                  className="ad-input"
                  rows={3}
                  style={{ width: '100%', minWidth: 'unset', resize: 'vertical' }}
                  value={maintenance.message}
                  onChange={(e) => setMaintenance({ ...maintenance, message: e.target.value })}
                />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', marginTop: '16px' }}>
              <button
                type="button"
                className="ad-btn"
                disabled={saving}
                onClick={handleResetDefaultMaintenance}
              >
                Khôi phục mặc định
              </button>
              <button
                type="button"
                className="ad-btn"
                disabled={saving}
                onClick={() =>
                  saveConfig(theme, maintenance, 'Đã lưu nội dung thông báo bảo trì.')
                }
              >
                {saving ? 'Đang lưu...' : 'Lưu nội dung bảo trì'}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmMaintenanceOpen && (
        <div
          className="ad-modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setConfirmMaintenanceOpen(false)}
        >
          <div className="ad-modal" style={{ maxWidth: '480px' }} onClick={(e) => e.stopPropagation()}>
            <h2 style={{ margin: '0 0 8px 0', fontSize: '18px', fontWeight: 800 }}>
              {maintenance.enabled ? 'Xác nhận mở lại website' : 'Xác nhận đóng website để bảo trì'}
            </h2>
            <p style={{ margin: '0 0 18px 0', fontSize: '13.5px', color: '#475569', lineHeight: 1.6 }}>
              {maintenance.enabled
                ? 'Website sẽ hoạt động bình thường trở lại đối với ứng viên, nhà tuyển dụng và khách truy cập.'
                : 'Người dùng bên ngoài sẽ tạm thời không thể truy cập cổng việc làm, trang ứng viên và trang nhà tuyển dụng. Quản trị viên vẫn truy cập được /admin và /login.'}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button type="button" className="ad-btn" onClick={() => setConfirmMaintenanceOpen(false)}>
                Hủy
              </button>
              <button
                type="button"
                className={`ad-btn ${maintenance.enabled ? 'ad-btn-primary' : 'ad-btn-danger'}`}
                disabled={saving}
                onClick={handleConfirmToggleMaintenance}
              >
                {maintenance.enabled ? 'Xác nhận mở lại' : 'Xác nhận đóng bảo trì'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
