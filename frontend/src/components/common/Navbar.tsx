import React, { useEffect, useState, useRef } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import '../../styles/navbar.css';
import { useAuth } from '../../context/AuthContext';
import { useNotifications } from '../../context/NotificationContext';
import { UserRole } from '../../types';
import {
  BrainIcon,
  BellIcon,
  UploadIcon,
  UserIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  HelpCircleIcon,
  BriefcaseDotIcon,
  CvBadgeIcon,
  LogOutIcon,
  MenuIcon,
  XIcon
} from './Icons';

interface NavbarProps {
  hideAuthButtons?: boolean;
}

export const Navbar: React.FC<NavbarProps> = ({ hideAuthButtons = false }) => {
  const { user, role, isAuthenticated, logout } = useAuth();
  const { notifications, unreadCount, openNotification, markAllRead } = useNotifications();
  const navigate = useNavigate();
  const location = useLocation();
  const isHandbookActive = location.pathname === '/cam-nang' || location.pathname.startsWith('/cam-nang/');
  const isBlogActive = location.pathname === '/blog' || location.pathname.startsWith('/blog/');
  const isContactActive = location.pathname === '/lien-he' || location.pathname.startsWith('/lien-he/');
  const isAuthPage =
    location.pathname === '/login' ||
    location.pathname === '/register' ||
    location.pathname === '/verify-otp' ||
    hideAuthButtons;
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isJobMenuOpen, setIsJobMenuOpen] = useState(true);
  const [isCvMenuOpen, setIsCvMenuOpen] = useState(true);
  const menuRef = useRef<HTMLDivElement>(null);

  const notificationsCenterUrl =
    role === 'recruiter'
      ? '/recruiter/notifications'
      : role === 'admin'
        ? '/admin/notifications'
        : '/candidate?tab=notifications';

  const numericId = React.useMemo(() => {
    if (!user) return '10729635';
    let hash = 0;
    const str = user.email || user.id || 'candidate';
    for (let i = 0; i < str.length; i++) {
      hash = (hash << 5) - hash + str.charCodeAt(i);
      hash |= 0;
    }
    return Math.abs((hash % 90000000) + 10000000).toString();
  }, [user]);

  // Close dropdown on route change
  useEffect(() => {
    setIsUserMenuOpen(false);
    setIsMobileMenuOpen(false);
  }, [location.pathname]);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIsUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleLogout = () => {
    logout();
    setIsUserMenuOpen(false);
    navigate('/');
  };

  const roleLabels: Record<UserRole, string> = {
    candidate: 'Ứng viên',
    recruiter: 'Nhà tuyển dụng',
    admin: 'Quản trị viên'
  };

  return (
    <header className="site-navbar">
      <div className="site-navbar-container">
        {/* Brand Group */}
        <div className="navbar-brand-group">
          <Link to="/" className="navbar-brand-link">
            <div className="navbar-brand-icon">
              <BrainIcon size={20} color="#ffffff" />
            </div>
            <span className="navbar-brand-text">
              Cloud<span className="navbar-brand-sub">Job</span>
            </span>
          </Link>
        </div>

        {/* Center Navigation Links (Desktop) */}
        <nav className="navbar-desktop-nav">
          <Link
            to="/"
            style={{
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              fontSize: '14px',
              fontWeight: location.pathname === '/' ? '700' : '500',
              color: location.pathname === '/' ? 'var(--color-primary-container)' : 'var(--color-on-surface-variant)',
              borderBottom: location.pathname === '/' ? '2px solid var(--color-primary-container)' : '2px solid transparent',
              textDecoration: 'none',
              transition: 'all 0.15s ease'
            }}
          >
            Việc làm
          </Link>

          <Link
            to={role === 'recruiter' ? '/recruiter' : '/tuyen-dung'}
            style={{
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              fontSize: '14px',
              fontWeight: (role === 'recruiter' ? location.pathname.startsWith('/recruiter') : location.pathname === '/tuyen-dung') ? '700' : '500',
              color: (role === 'recruiter' ? location.pathname.startsWith('/recruiter') : location.pathname === '/tuyen-dung') ? 'var(--color-primary-container)' : 'var(--color-on-surface-variant)',
              borderBottom: (role === 'recruiter' ? location.pathname.startsWith('/recruiter') : location.pathname === '/tuyen-dung') ? '2px solid var(--color-primary-container)' : '2px solid transparent',
              textDecoration: 'none',
              transition: 'all 0.15s ease'
            }}
          >
            Tuyển dụng
          </Link>

          <Link
            to="/cam-nang"
            style={{
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              fontSize: '14px',
              fontWeight: isHandbookActive ? '700' : '500',
              color: isHandbookActive ? 'var(--color-primary-container)' : 'var(--color-on-surface-variant)',
              borderBottom: isHandbookActive ? '2px solid var(--color-primary-container)' : '2px solid transparent',
              textDecoration: 'none',
              transition: 'all 0.15s ease'
            }}
          >
            Cẩm nang
          </Link>

          <Link
            to="/blog"
            style={{
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              fontSize: '14px',
              fontWeight: isBlogActive ? '700' : '500',
              color: isBlogActive ? 'var(--color-primary-container)' : 'var(--color-on-surface-variant)',
              borderBottom: isBlogActive ? '2px solid var(--color-primary-container)' : '2px solid transparent',
              textDecoration: 'none',
              transition: 'all 0.15s ease'
            }}
          >
            Blog
          </Link>

          <Link
            to="/lien-he"
            style={{
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              fontSize: '14px',
              fontWeight: isContactActive ? '700' : '500',
              color: isContactActive ? 'var(--color-primary-container)' : 'var(--color-on-surface-variant)',
              borderBottom: isContactActive ? '2px solid var(--color-primary-container)' : '2px solid transparent',
              textDecoration: 'none',
              transition: 'all 0.15s ease'
            }}
          >
            Liên hệ
          </Link>
        </nav>

        {/* Right Action Icons & User Dropdown */}
        <div className="navbar-actions-group">
          {isAuthPage ? (
            /* Auth Pages (Login / Register): Hide [Đăng tin ngay], [Đăng ký], [Đăng nhập] - Show clean Support link */
            <a
              href="mailto:support@cloudjob.vn"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '13px',
                fontWeight: '500',
                color: 'var(--color-on-surface-variant)',
                textDecoration: 'none',
                padding: '6px 14px',
                borderRadius: 'var(--radius-md)',
                backgroundColor: 'var(--color-surface-container-low)',
                border: '1px solid var(--color-outline-variant)',
                transition: 'all 0.15s ease'
              }}
              title="Trung tâm hỗ trợ CloudJob"
            >
              <HelpCircleIcon size={16} color="var(--color-on-surface-variant)" />
              <span>Hỗ trợ</span>
            </a>
          ) : isAuthenticated && user ? (
            /* Logged-in state */
            <>
              {/* Notifications Button & Dropdown */}
              <div style={{ position: 'relative' }}>
                <button
                  type="button"
                  title="Thông báo hệ thống"
                  onClick={() => setIsNotifOpen((prev) => !prev)}
                  style={{
                    position: 'relative',
                    width: '36px',
                    height: '36px',
                    borderRadius: '8px',
                    border: 'none',
                    backgroundColor: 'transparent',
                    color: 'var(--color-on-surface-variant)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    transition: 'background-color 0.15s ease'
                  }}
                >
                  <BellIcon size={18} />
                  {unreadCount > 0 && (
                    <span
                      style={{
                        position: 'absolute',
                        top: '8px',
                        right: '8px',
                        width: '7px',
                        height: '7px',
                        borderRadius: '50%',
                        backgroundColor: 'var(--color-error)'
                      }}
                    />
                  )}
                </button>

                {isNotifOpen && (
                  <div
                    style={{
                      position: 'absolute',
                      right: 0,
                      top: '44px',
                      width: 'min(320px, calc(100vw - 24px))',
                      backgroundColor: '#ffffff',
                      border: '1px solid #e2e8f0',
                      borderRadius: '10px',
                      boxShadow: '0 8px 24px rgba(15, 23, 42, 0.12)',
                      padding: '12px',
                      zIndex: 100
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                      <strong style={{ fontSize: '13px' }}>Thông báo</strong>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={() => void markAllRead()}
                          style={{ background: 'none', border: 'none', color: 'var(--color-primary)', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
                        >
                          Đánh dấu đã đọc
                        </button>
                      )}
                    </div>
                    {notifications.length === 0 ? (
                      <div style={{ fontSize: '12.5px', color: '#64748b', padding: '8px 0' }}>
                        Chưa có thông báo mới.
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '260px', overflowY: 'auto' }}>
                        {notifications.slice(0, 8).map((n) => (
                          <button
                            key={n.notificationId}
                            type="button"
                            onClick={() => {
                              setIsNotifOpen(false);
                              void openNotification(n);
                            }}
                            style={{
                              textAlign: 'left',
                              border: 'none',
                              fontSize: '12px',
                              padding: '8px',
                              borderRadius: '6px',
                              backgroundColor: n.isRead ? '#f8fafc' : 'var(--color-primary-light)',
                              color: '#0f172a',
                              cursor: 'pointer'
                            }}
                          >
                            <div style={{ fontWeight: n.isRead ? 500 : 700, marginBottom: '2px' }}>{n.title}</div>
                            <div style={{ fontSize: '11.5px', color: '#475569', marginBottom: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {n.body}
                            </div>
                            <div style={{ fontSize: '11px', color: '#64748b' }}>
                              {new Date(n.createdAt).toLocaleString('vi-VN')}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                    <div style={{ borderTop: '1px solid #e2e8f0', marginTop: '8px', paddingTop: '8px', textAlign: 'center' }}>
                      <Link
                        to={notificationsCenterUrl}
                        onClick={() => setIsNotifOpen(false)}
                        style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-primary)', textDecoration: 'none' }}
                      >
                        Xem tất cả thông báo
                      </Link>
                    </div>
                  </div>
                )}
              </div>

              {/* Role-specific Action CTA Button */}
              {role === 'recruiter' ? (
                <Link
                  to="/recruiter?create=1"
                  className="navbar-desktop-btn"
                  style={{
                    alignItems: 'center',
                    gap: '6px',
                    padding: '7px 14px',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--color-primary-container)',
                    color: '#ffffff',
                    fontSize: '13px',
                    fontWeight: '600',
                    textDecoration: 'none',
                    boxShadow: 'var(--shadow-sm)',
                    transition: 'background-color 0.2s ease'
                  }}
                >
                  <UploadIcon size={15} color="#ffffff" />
                  <span>Đăng tin tuyển dụng</span>
                </Link>
              ) : role === 'admin' ? (
                <Link
                  to="/admin"
                  className="navbar-desktop-btn"
                  style={{
                    alignItems: 'center',
                    gap: '6px',
                    padding: '7px 14px',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--color-primary-container)',
                    color: '#ffffff',
                    fontSize: '13px',
                    fontWeight: '600',
                    textDecoration: 'none',
                    boxShadow: 'var(--shadow-sm)',
                    transition: 'background-color 0.2s ease'
                  }}
                >
                  <span>Bảng quản trị</span>
                </Link>
              ) : (
                <Link
                  to="/candidate"
                  className="navbar-desktop-btn"
                  style={{
                    alignItems: 'center',
                    gap: '6px',
                    padding: '7px 14px',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--color-primary-container)',
                    color: '#ffffff',
                    fontSize: '13px',
                    fontWeight: '600',
                    textDecoration: 'none',
                    boxShadow: 'var(--shadow-sm)',
                    transition: 'background-color 0.2s ease'
                  }}
                >
                  <UploadIcon size={16} color="#ffffff" />
                  <span>Tải CV lên (Kiểm tra AI)</span>
                </Link>
              )}

              {/* Vertical divider */}
              <div
                style={{
                  height: '24px',
                  width: '1px',
                  backgroundColor: 'var(--color-surface-container-high)',
                  margin: '0 4px'
                }}
              />

              {/* User Account / Role Switcher Menu */}
              <div ref={menuRef} style={{ position: 'relative' }}>
                <button
                  type="button"
                  onClick={() => setIsUserMenuOpen(!isUserMenuOpen)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '4px 8px',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: isUserMenuOpen ? 'var(--color-surface-container)' : 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    transition: 'background-color 0.15s ease'
                  }}
                >
                  <div
                    style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: '50%',
                      backgroundColor: 'var(--color-primary-container)',
                      color: '#ffffff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '13px',
                      fontWeight: '700'
                    }}
                  >
                    {user.fullName ? user.fullName.charAt(0).toUpperCase() : <UserIcon size={16} color="#ffffff" />}
                  </div>

                  <div className="navbar-user-meta">
                    <span style={{ fontSize: '13px', fontWeight: '600', color: 'var(--color-on-surface)' }}>
                      {user.fullName}
                    </span>
                    <span style={{ fontSize: '11px', color: 'var(--color-on-surface-variant)' }}>
                      {role ? roleLabels[role] : 'Ứng viên'}
                    </span>
                  </div>

                  <ChevronDownIcon size={14} color="var(--color-on-surface-variant)" />
                </button>

                {/* User Dropdown Menu (Chuẩn theo mẫu) */}
                {isUserMenuOpen && (
                  <div className="user-dropdown-menu">
                    {/* 1. Header Profile Card */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '14px', padding: '16px 18px' }}>
                      <div
                        style={{
                          width: '52px',
                          height: '52px',
                          borderRadius: '50%',
                          backgroundColor: '#cbd5e1',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                          overflow: 'hidden'
                        }}
                      >
                        <svg width="34" height="34" viewBox="0 0 24 24" fill="#ffffff" aria-hidden="true">
                          <path d="M12 12c2.7 0 4.8-2.1 4.8-4.8S14.7 2.4 12 2.4 7.2 4.5 7.2 7.2 9.3 12 12 12zm0 2.4c-3.2 0-9.6 1.6-9.6 4.8v2.4h19.2v-2.4c0-3.2-6.4-4.8-9.6-4.8z" />
                        </svg>
                      </div>

                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: '16px', fontWeight: '700', color: '#1e293b', lineHeight: 1.25 }}>
                          {user.fullName}
                        </div>
                        <div style={{ fontSize: '13px', fontWeight: '500', color: '#334155', marginTop: '3px' }}>
                          Tài khoản đã xác thực
                        </div>
                        <div
                          style={{
                            fontSize: '11.5px',
                            color: '#64748b',
                            marginTop: '3px',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis'
                          }}
                          title={`ID ${numericId} | ${user.email}`}
                        >
                          ID {numericId} <span style={{ color: '#cbd5e1', margin: '0 4px' }}>|</span> {user.email}
                        </div>
                      </div>
                    </div>

                    <div style={{ height: '1px', backgroundColor: '#f1f5f9' }} />

                    {role === 'recruiter' ? null : (
                      <>
                        {/* 2. Quản lý tìm việc Section */}
                        <div>
                          <button
                            type="button"
                            onClick={() => setIsJobMenuOpen(!isJobMenuOpen)}
                            className="user-section-header"
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                              <BriefcaseDotIcon size={20} />
                              <span style={{ fontSize: '14.5px', fontWeight: '700', color: '#1e293b' }}>
                                Quản lý tìm việc
                              </span>
                            </div>
                            {isJobMenuOpen ? (
                              <ChevronUpIcon size={18} color="#475569" />
                            ) : (
                              <ChevronDownIcon size={18} color="#475569" />
                            )}
                          </button>

                          {isJobMenuOpen && (
                            <div style={{ paddingBottom: '6px' }}>
                              <Link to="/candidate?tab=saved-jobs" onClick={() => setIsUserMenuOpen(false)} className="user-menu-item">
                                Việc làm đã lưu
                              </Link>
                              <Link to="/candidate?tab=applied-jobs" onClick={() => setIsUserMenuOpen(false)} className="user-menu-item">
                                Việc làm đã ứng tuyển
                              </Link>
                              <Link to="/candidate?tab=matching-jobs" onClick={() => setIsUserMenuOpen(false)} className="user-menu-item">
                                Việc làm phù hợp với bạn
                              </Link>
                              <Link to="/candidate?tab=job-preferences" onClick={() => setIsUserMenuOpen(false)} className="user-menu-item">
                                Cài đặt gợi ý việc làm
                              </Link>
                            </div>
                          )}
                        </div>

                        <div style={{ height: '1px', backgroundColor: '#f1f5f9' }} />

                        {/* 3. Quản lý CV Section */}
                        <div>
                          <button
                            type="button"
                            onClick={() => setIsCvMenuOpen(!isCvMenuOpen)}
                            className="user-section-header"
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                              <CvBadgeIcon size={20} />
                              <span style={{ fontSize: '14.5px', fontWeight: '700', color: '#1e293b' }}>
                                Quản lý CV
                              </span>
                            </div>
                            {isCvMenuOpen ? (
                              <ChevronUpIcon size={18} color="#475569" />
                            ) : (
                              <ChevronDownIcon size={18} color="#475569" />
                            )}
                          </button>

                          {isCvMenuOpen && (
                            <div style={{ paddingBottom: '6px' }}>
                              <Link to="/candidate?tab=my-cv" onClick={() => setIsUserMenuOpen(false)} className="user-menu-item">
                                CV của tôi
                              </Link>
                              <Link to="/candidate?tab=applied-jobs" onClick={() => setIsUserMenuOpen(false)} className="user-menu-item">
                                Nhà tuyển dụng muốn kết nối với bạn
                              </Link>
                              <Link to="/candidate?tab=applied-jobs" onClick={() => setIsUserMenuOpen(false)} className="user-menu-item">
                                Nhà tuyển dụng xem hồ sơ
                              </Link>
                            </div>
                          )}
                        </div>
                      </>
                    )}

                    <div style={{ height: '1px', backgroundColor: '#f1f5f9' }} />

                    {/* 4. Bottom Toolbar: Logout Action */}
                    <div style={{ padding: '12px 16px', backgroundColor: '#fafafa' }}>
                      <button
                        type="button"
                        onClick={handleLogout}
                        style={{
                          width: '100%',
                          padding: '9px 12px',
                          borderRadius: '6px',
                          border: '1px solid #fee2e2',
                          backgroundColor: '#ffffff',
                          color: '#dc2626',
                          fontSize: '13px',
                          fontWeight: '600',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px',
                          transition: 'all 0.15s ease'
                        }}
                        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#fef2f2')}
                        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '#ffffff')}
                      >
                        <LogOutIcon size={15} color="#dc2626" />
                        <span>Đăng xuất</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            /* Guest / Unauthenticated State */
            <>
              {/* Button Đăng tin ngay (Desktop only) */}
              <Link
                to="/tuyen-dung"
                className="navbar-desktop-btn"
                style={{
                  alignItems: 'center',
                  gap: '6px',
                  padding: '7px 16px',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'var(--color-inverse-surface)',
                  color: 'var(--color-inverse-on-surface)',
                  fontSize: '13px',
                  fontWeight: '600',
                  textDecoration: 'none',
                  boxShadow: 'var(--shadow-sm)',
                  transition: 'opacity 0.15s ease'
                }}
              >
                <UploadIcon size={15} color="var(--color-inverse-on-surface)" />
                <span>Đăng tin ngay</span>
              </Link>

              {/* Button Đăng nhập */}
              <Link
                to="/login"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '7px 14px',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--color-outline-variant)',
                  backgroundColor: '#ffffff',
                  color: 'var(--color-primary-container)',
                  fontSize: '13px',
                  fontWeight: '600',
                  textDecoration: 'none',
                  transition: 'all 0.15s ease'
                }}
              >
                Đăng nhập
              </Link>

              {/* Button Đăng ký (Desktop only) */}
              <Link
                to="/register"
                className="navbar-desktop-btn"
                style={{
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '7px 18px',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'var(--color-primary-container)',
                  color: '#ffffff',
                  fontSize: '13px',
                  fontWeight: '600',
                  textDecoration: 'none',
                  boxShadow: 'var(--shadow-sm)',
                  transition: 'background-color 0.15s ease'
                }}
              >
                Đăng ký
              </Link>
            </>
          )}

          {/* Mobile hamburger menu toggle */}
          {!isAuthPage && (
            <button
              type="button"
              className="navbar-mobile-toggle"
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              aria-label="Toggle navigation menu"
            >
              {isMobileMenuOpen ? <XIcon size={18} /> : <MenuIcon size={18} />}
            </button>
          )}
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {!isAuthPage && (
        <div className={`navbar-mobile-drawer ${isMobileMenuOpen ? 'open' : ''}`}>
          <div className="navbar-mobile-links">
            <Link
              to="/"
              className={`navbar-mobile-link ${location.pathname === '/' ? 'active' : ''}`}
              onClick={() => setIsMobileMenuOpen(false)}
            >
              Việc làm
            </Link>
            <Link
              to={role === 'recruiter' ? '/recruiter' : '/tuyen-dung'}
              className={`navbar-mobile-link ${(role === 'recruiter' ? location.pathname.startsWith('/recruiter') : location.pathname === '/tuyen-dung') ? 'active' : ''}`}
              onClick={() => setIsMobileMenuOpen(false)}
            >
              Tuyển dụng
            </Link>
            <Link
              to="/cam-nang"
              className={`navbar-mobile-link ${isHandbookActive ? 'active' : ''}`}
              onClick={() => setIsMobileMenuOpen(false)}
            >
              Cẩm nang
            </Link>
            <Link
              to="/blog"
              className={`navbar-mobile-link ${isBlogActive ? 'active' : ''}`}
              onClick={() => setIsMobileMenuOpen(false)}
            >
              Blog
            </Link>
            <Link
              to="/lien-he"
              className={`navbar-mobile-link ${isContactActive ? 'active' : ''}`}
              onClick={() => setIsMobileMenuOpen(false)}
            >
              Liên hệ
            </Link>
          </div>

          {!isAuthenticated && (
            <div className="navbar-mobile-actions">
              <Link
                to="/tuyen-dung"
                className="navbar-mobile-link"
                style={{
                  backgroundColor: 'var(--color-primary-darker)',
                  color: '#ffffff',
                  justifyContent: 'center',
                  fontWeight: '600'
                }}
                onClick={() => setIsMobileMenuOpen(false)}
              >
                <UploadIcon size={16} color="#ffffff" style={{ marginRight: '6px' }} />
                Đăng tin tuyển dụng ngay
              </Link>
              <div className="navbar-mobile-actions-row">
                <Link
                  to="/login"
                  className="navbar-mobile-link"
                  style={{
                    border: '1px solid var(--border)',
                    justifyContent: 'center',
                    fontWeight: '600'
                  }}
                  onClick={() => setIsMobileMenuOpen(false)}
                >
                  Đăng nhập
                </Link>
                <Link
                  to="/register"
                  className="navbar-mobile-link"
                  style={{
                    backgroundColor: 'var(--color-primary-container)',
                    color: '#ffffff',
                    justifyContent: 'center',
                    fontWeight: '600'
                  }}
                  onClick={() => setIsMobileMenuOpen(false)}
                >
                  Đăng ký
                </Link>
              </div>
            </div>
          )}
        </div>
      )}
    </header>
  );
};

export default Navbar;
