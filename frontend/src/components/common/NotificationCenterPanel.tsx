import React, { useEffect, useState } from 'react';
import { useNotifications } from '../../context/NotificationContext';
import type { NotificationCategory, NotificationPreferences } from '../../types';

interface NotificationCenterPanelProps {
  title?: string;
  subtitle?: string;
  hidePreferences?: boolean;
  hideHeader?: boolean;
}

const PAGE_SIZE = 10;

function formatCategory(cat: NotificationCategory): string {
  if (cat === 'APPLICATION') return 'Hồ sơ ứng tuyển';
  if (cat === 'INTERVIEW') return 'Phỏng vấn';
  if (cat === 'JOB_MODERATION') return 'Kiểm duyệt tin';
  return 'Hệ thống';
}

export const NotificationCenterPanel: React.FC<NotificationCenterPanelProps> = ({
  title = 'Trung tâm thông báo',
  subtitle = 'Theo dõi toàn bộ thông báo trong hệ thống và tùy chỉnh kênh nhận thông báo qua Email',
  hidePreferences = false,
  hideHeader = false
}) => {
  const {
    notifications,
    unreadCount,
    loading,
    preferences,
    refreshNotifications,
    openNotification,
    markAllRead,
    savePreferences
  } = useNotifications();

  const [tab, setTab] = useState<'inbox' | 'preferences'>('inbox');
  const [filterRead, setFilterRead] = useState<'ALL' | 'UNREAD'>('ALL');
  const [filterCategory, setFilterCategory] = useState<'ALL' | NotificationCategory>('ALL');
  const [currentPage, setCurrentPage] = useState(1);

  const [prefForm, setPrefForm] = useState<NotificationPreferences>(preferences);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefNotice, setPrefNotice] = useState<string | null>(null);

  useEffect(() => {
    setPrefForm(preferences);
  }, [preferences]);

  const filtered = notifications.filter((n) => {
    if (filterRead === 'UNREAD' && n.isRead) return false;
    if (filterCategory !== 'ALL' && n.category !== filterCategory) return false;
    return true;
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;
  const paginated = filtered.slice(startIdx, startIdx + PAGE_SIZE);

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPrefs(true);
    setPrefNotice(null);
    try {
      await savePreferences({
        emailEnabled: prefForm.emailEnabled,
        inAppEnabled: prefForm.inAppEnabled,
        channels: prefForm.channels
      });
      setPrefNotice('Đã lưu tùy chọn nhận thông báo thành công.');
    } catch {
      setPrefNotice('Không thể lưu tùy chọn thông báo. Vui lòng thử lại.');
    } finally {
      setSavingPrefs(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {!hideHeader && (
        <div
          style={{
            backgroundColor: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: '12px',
          padding: '18px 22px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '14px'
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 800, color: '#0f172a' }}>
            {title} ({unreadCount} chưa đọc)
          </h1>
          <p style={{ margin: '4px 0 0', fontSize: '13.5px', color: '#64748b' }}>{subtitle}</p>
        </div>

        {!hidePreferences && (
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => setTab('inbox')}
              style={{
                padding: '8px 14px',
                borderRadius: '8px',
                fontSize: '13px',
                fontWeight: 700,
                cursor: 'pointer',
                border: '1px solid',
                borderColor: tab === 'inbox' ? 'var(--color-primary, #095744)' : '#cbd5e1',
                backgroundColor: tab === 'inbox' ? 'var(--color-primary, #095744)' : '#ffffff',
                color: tab === 'inbox' ? '#ffffff' : '#0f172a'
              }}
            >
              Hộp thư thông báo
            </button>
            <button
              type="button"
              onClick={() => setTab('preferences')}
              style={{
                padding: '8px 14px',
                borderRadius: '8px',
                fontSize: '13px',
                fontWeight: 700,
                cursor: 'pointer',
                border: '1px solid',
                borderColor: tab === 'preferences' ? 'var(--color-primary, #095744)' : '#cbd5e1',
                backgroundColor: tab === 'preferences' ? 'var(--color-primary, #095744)' : '#ffffff',
                color: tab === 'preferences' ? '#ffffff' : '#0f172a'
              }}
            >
              Cài đặt thông báo
            </button>
          </div>
        )}
        </div>
      )}

      {(hidePreferences || tab === 'inbox') && (
        <>
          <div
            style={{
              backgroundColor: '#ffffff',
              border: '1px solid #e2e8f0',
              borderRadius: '12px',
              padding: '12px 18px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '12px'
            }}
          >
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                type="button"
                onClick={() => {
                  setFilterRead('ALL');
                  setCurrentPage(1);
                }}
                style={{
                  padding: '6px 12px',
                  borderRadius: '8px',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  border: '1px solid',
                  borderColor: filterRead === 'ALL' ? 'var(--color-primary, #095744)' : '#e2e8f0',
                  backgroundColor: filterRead === 'ALL' ? '#f0fdf4' : '#ffffff',
                  color: filterRead === 'ALL' ? 'var(--color-primary, #095744)' : '#475569'
                }}
              >
                Tất cả ({notifications.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setFilterRead('UNREAD');
                  setCurrentPage(1);
                }}
                style={{
                  padding: '6px 12px',
                  borderRadius: '8px',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  border: '1px solid',
                  borderColor: filterRead === 'UNREAD' ? 'var(--color-primary, #095744)' : '#e2e8f0',
                  backgroundColor: filterRead === 'UNREAD' ? '#f0fdf4' : '#ffffff',
                  color: filterRead === 'UNREAD' ? 'var(--color-primary, #095744)' : '#475569'
                }}
              >
                Chưa đọc ({unreadCount})
              </button>
              <select
                value={filterCategory}
                onChange={(e) => {
                  setFilterCategory(e.target.value as 'ALL' | NotificationCategory);
                  setCurrentPage(1);
                }}
                style={{
                  padding: '6px 12px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  fontSize: '12.5px',
                  backgroundColor: '#ffffff',
                  color: '#0f172a'
                }}
              >
                <option value="ALL">Mọi phân loại</option>
                <option value="APPLICATION">Hồ sơ ứng tuyển</option>
                <option value="INTERVIEW">Phỏng vấn</option>
                <option value="JOB_MODERATION">Kiểm duyệt tin</option>
                <option value="SYSTEM">Hệ thống</option>
              </select>
            </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => refreshNotifications()}
                disabled={loading}
                style={{
                  padding: '7px 12px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  backgroundColor: '#ffffff',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                Làm mới
              </button>
              <button
                type="button"
                onClick={() => markAllRead()}
                disabled={unreadCount === 0}
                style={{
                  padding: '7px 12px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  backgroundColor: '#ffffff',
                  color: 'var(--color-primary, #095744)',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  cursor: unreadCount === 0 ? 'not-allowed' : 'pointer',
                  opacity: unreadCount === 0 ? 0.5 : 1
                }}
              >
                Đánh dấu tất cả đã đọc
              </button>
            </div>
          </div>

          <div
            style={{
              backgroundColor: '#ffffff',
              border: '1px solid #e2e8f0',
              borderRadius: '12px',
              overflow: 'hidden'
            }}
          >
            {loading && notifications.length === 0 ? (
              <div style={{ padding: '32px', textAlign: 'center', color: '#64748b', fontSize: '14px' }}>
                Đang tải danh sách thông báo...
              </div>
            ) : paginated.length === 0 ? (
              <div style={{ padding: '36px', textAlign: 'center', color: '#64748b', fontSize: '14px' }}>
                Không có thông báo nào trong mục này.
              </div>
            ) : (
              <div>
                {paginated.map((n) => (
                  <div
                    key={n.notificationId}
                    onClick={() => openNotification(n)}
                    style={{
                      padding: '16px 20px',
                      borderBottom: '1px solid #f1f5f9',
                      backgroundColor: n.isRead ? '#ffffff' : '#f0fdf4',
                      cursor: 'pointer',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                      gap: '16px'
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '4px' }}>
                        <span
                          style={{
                            fontSize: '11px',
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: '999px',
                            backgroundColor: '#f1f5f9',
                            color: '#475569'
                          }}
                        >
                          {formatCategory(n.category)}
                        </span>
                        {!n.isRead && (
                          <span
                            style={{
                              fontSize: '11px',
                              fontWeight: 700,
                              color: 'var(--color-primary, #095744)'
                            }}
                          >
                            Chưa đọc
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '14.5px', fontWeight: n.isRead ? 600 : 800, color: '#0f172a' }}>
                        {n.title}
                      </div>
                      <div style={{ fontSize: '13px', color: '#475569', marginTop: '4px', lineHeight: 1.5 }}>
                        {n.summary}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <div style={{ fontSize: '12px', color: '#64748b', whiteSpace: 'nowrap' }}>
                        {n.createdAt ? new Date(n.createdAt).toLocaleString('vi-VN') : '-'}
                      </div>
                      <div
                        style={{
                          fontSize: '12px',
                          fontWeight: 700,
                          color: 'var(--color-primary, #095744)',
                          marginTop: '6px'
                        }}
                      >
                        Xem chi tiết
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {filtered.length > PAGE_SIZE && (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '12px 18px',
                  borderTop: '1px solid #e2e8f0',
                  fontSize: '13px',
                  color: '#64748b'
                }}
              >
                <span>
                  Hiển thị {startIdx + 1}–{Math.min(startIdx + PAGE_SIZE, filtered.length)} trên tổng{' '}
                  {filtered.length} thông báo
                </span>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '6px',
                      border: '1px solid #cbd5e1',
                      backgroundColor: '#ffffff',
                      cursor: safePage <= 1 ? 'not-allowed' : 'pointer'
                    }}
                  >
                    Trước
                  </button>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '6px',
                      border: '1px solid #cbd5e1',
                      backgroundColor: '#ffffff',
                      cursor: safePage >= totalPages ? 'not-allowed' : 'pointer'
                    }}
                  >
                    Sau
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {!hidePreferences && tab === 'preferences' && (
        <form
          onSubmit={handleSavePrefs}
          style={{
            backgroundColor: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: '12px',
            padding: '24px',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px'
          }}
        >
          <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#0f172a' }}>
            Tùy chọn kênh nhận thông báo
          </h2>

          {prefNotice && (
            <div
              style={{
                padding: '10px 14px',
                borderRadius: '8px',
                backgroundColor: '#f0fdf4',
                border: '1px solid #bbf7d0',
                color: '#095744',
                fontSize: '13px',
                fontWeight: 600
              }}
            >
              {prefNotice}
            </div>
          )}

          <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '14px', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={prefForm.inAppEnabled}
              onChange={(e) => setPrefForm({ ...prefForm, inAppEnabled: e.target.checked })}
            />
            <span>Nhận thông báo trực tiếp trong hệ thống (In-app Notification)</span>
          </label>

          <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '14px', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={prefForm.emailEnabled}
              onChange={(e) => setPrefForm({ ...prefForm, emailEnabled: e.target.checked })}
            />
            <span>Nhận thông báo qua Email (Amazon SES)</span>
          </label>

          <div style={{ borderTop: '1px solid #f1f5f9', paddingTop: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ fontSize: '13px', fontWeight: 700, color: '#475569' }}>Nhóm sự kiện đăng ký</div>
            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13.5px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={prefForm.channels.applicationUpdates}
                onChange={(e) =>
                  setPrefForm({
                    ...prefForm,
                    channels: { ...prefForm.channels, applicationUpdates: e.target.checked }
                  })
                }
              />
              <span>Cập nhật hồ sơ ứng tuyển và kết quả chấm điểm AI</span>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13.5px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={prefForm.channels.interviewAlerts}
                onChange={(e) =>
                  setPrefForm({
                    ...prefForm,
                    channels: { ...prefForm.channels, interviewAlerts: e.target.checked }
                  })
                }
              />
              <span>Thư mời phỏng vấn và lời mời từ Kho tài năng</span>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13.5px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={prefForm.channels.jobModeration}
                onChange={(e) =>
                  setPrefForm({
                    ...prefForm,
                    channels: { ...prefForm.channels, jobModeration: e.target.checked }
                  })
                }
              />
              <span>Thông báo duyệt hoặc tạm khóa tin tuyển dụng</span>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13.5px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={prefForm.channels.systemAlerts}
                onChange={(e) =>
                  setPrefForm({
                    ...prefForm,
                    channels: { ...prefForm.channels, systemAlerts: e.target.checked }
                  })
                }
              />
              <span>Thông báo vận hành hệ thống và bảo mật dữ liệu</span>
            </label>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="submit"
              disabled={savingPrefs}
              style={{
                padding: '9px 18px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: 'var(--color-primary, #095744)',
                color: '#ffffff',
                fontSize: '13.5px',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              {savingPrefs ? 'Đang lưu...' : 'Lưu cài đặt thông báo'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
