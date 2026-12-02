import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../services/api';
import { useSiteConfig } from '../context/SiteConfigContext';
import type { CmsContactData } from '../types';
import '../styles/cms-pages.css';

export const ContactPage: React.FC = () => {
  const { contact: sharedContact, applyLocalContact } = useSiteConfig();
  const [contact, setContact] = useState<CmsContactData>(sharedContact);
  const [loading, setLoading] = useState(false);

  const [fullName, setFullName] = useState('');
  const [senderEmail, setSenderEmail] = useState('');
  const [topic, setTopic] = useState('Hỗ trợ ứng viên');
  const [message, setMessage] = useState('');
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    setContact(sharedContact);
  }, [sharedContact]);

  useEffect(() => {
    let mounted = true;
    api
      .getPublicContactPage()
      .then((res) => {
        if (mounted && res) {
          applyLocalContact(res);
          setContact((prev) => ({ ...prev, ...res }));
        }
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [applyLocalContact]);

  const handleInquirySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !senderEmail.trim() || !message.trim()) return;
    setSubmitted(true);
  };

  return (
    <div className="cms-page-root">
      <section className="cms-hero">
        <div className="cms-hero-inner">
          <div>
            <div className="cms-breadcrumb">
              <Link to="/">Trang chủ</Link>
              <span>/</span>
              <span>Liên hệ</span>
            </div>
            <h1 className="cms-hero-title">{contact.title}</h1>
            <p className="cms-hero-desc">{contact.subtitle}</p>
          </div>
        </div>
      </section>

      <main className="cms-container">
        {loading ? (
          <div className="cms-card" style={{ textAlign: 'center', color: '#64748b' }}>
            Đang tải thông tin liên hệ...
          </div>
        ) : (
          <div className="cms-contact-grid">
            {/* Left: Official Contact Channels */}
            <div className="cms-card">
              <span className="cms-kicker">Kênh hỗ trợ chính thức</span>
              <h2 style={{ margin: '0 0 18px 0', fontSize: '20px', fontWeight: 800, color: '#0f172a' }}>
                {contact.companyName}
              </h2>

              <div className="cms-contact-items">
                <div className="cms-contact-item">
                  <div className="cms-contact-item-label">Email hỗ trợ</div>
                  <div className="cms-contact-item-val" style={{ color: 'var(--color-primary, #095744)' }}>
                    {contact.email}
                  </div>
                </div>
                <div className="cms-contact-item">
                  <div className="cms-contact-item-label">Hotline</div>
                  <div className="cms-contact-item-val" style={{ color: 'var(--color-primary, #095744)' }}>
                    {contact.hotline}
                  </div>
                </div>
                <div className="cms-contact-item">
                  <div className="cms-contact-item-label">Giờ làm việc</div>
                  <div className="cms-contact-item-val">{contact.workingHours}</div>
                </div>
                <div className="cms-contact-item">
                  <div className="cms-contact-item-label">Thời gian phản hồi</div>
                  <div className="cms-contact-item-val">{contact.responseSla}</div>
                </div>
                <div className="cms-contact-item" style={{ gridColumn: '1 / -1' }}>
                  <div className="cms-contact-item-label">Địa chỉ văn phòng</div>
                  <div className="cms-contact-item-val">{contact.address}</div>
                </div>
              </div>

              {contact.note && (
                <div
                  style={{
                    marginTop: '18px',
                    padding: '14px 16px',
                    borderRadius: '10px',
                    backgroundColor: 'var(--color-primary-light)',
                    border: '1px solid var(--color-primary-border)',
                    color: '#0f172a',
                    fontSize: '13.5px',
                    lineHeight: 1.6
                  }}
                >
                  {contact.note}
                </div>
              )}

              <div
                style={{
                  marginTop: '20px',
                  paddingTop: '16px',
                  borderTop: '1px solid #f1f5f9',
                  display: 'flex',
                  gap: '10px',
                  flexWrap: 'wrap'
                }}
              >
                <Link to="/" className="cms-btn-secondary">
                  Tìm việc làm
                </Link>
                <Link to="/tuyen-dung" className="cms-btn-secondary">
                  Dành cho Nhà tuyển dụng
                </Link>
                <Link to="/chinh-sach-bao-mat" className="cms-btn-secondary">
                  Chính sách bảo mật
                </Link>
              </div>
            </div>

            {/* Right: Direct Support Request Form */}
            <div className="cms-card">
              <span className="cms-kicker">Gửi yêu cầu trực tuyến</span>
              <h2 style={{ margin: '0 0 6px 0', fontSize: '20px', fontWeight: 800, color: '#0f172a' }}>
                Kết nối với đội ngũ hỗ trợ
              </h2>
              <p style={{ margin: '0 0 18px 0', fontSize: '13.5px', color: '#64748b' }}>
                Điền thông tin bên dưới để gửi yêu cầu hoặc mở nhanh ứng dụng email của bạn.
              </p>

              {submitted ? (
                <div
                  style={{
                    padding: '18px',
                    borderRadius: '10px',
                    backgroundColor: 'var(--color-primary-light)',
                    border: '1px solid var(--color-primary-border)',
                    color: 'var(--color-primary)'
                  }}
                >
                  <div style={{ fontWeight: 800, fontSize: '15px', marginBottom: '6px' }}>
                    Đã ghi nhận thông tin liên hệ
                  </div>
                  <p style={{ margin: '0 0 14px 0', fontSize: '13.5px', color: '#1e293b', lineHeight: 1.6 }}>
                    Cảm ơn {fullName}. Bạn có thể gửi trực tiếp nội dung này qua email tới{' '}
                    <strong>{contact.email}</strong> hoặc tạo yêu cầu mới.
                  </p>
                  <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                    <a
                      href={`mailto:${contact.email}?subject=${encodeURIComponent(`[${topic}] Liên hệ từ ${fullName}`)}&body=${encodeURIComponent(`Họ tên: ${fullName}\nEmail: ${senderEmail}\n\n${message}`)}`}
                      className="cms-btn-primary"
                      style={{ textDecoration: 'none' }}
                    >
                      Mở ứng dụng Email
                    </a>
                    <button
                      type="button"
                      className="cms-btn-secondary"
                      onClick={() => {
                        setSubmitted(false);
                        setMessage('');
                      }}
                    >
                      Gửi yêu cầu khác
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleInquirySubmit}>
                  <div className="cms-form-group">
                    <label className="cms-form-label" htmlFor="contact-name">
                      Họ và tên
                    </label>
                    <input
                      id="contact-name"
                      type="text"
                      className="cms-form-control"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Nhập họ và tên của bạn..."
                      required
                    />
                  </div>
                  <div className="cms-form-group">
                    <label className="cms-form-label" htmlFor="contact-email">
                      Email liên hệ
                    </label>
                    <input
                      id="contact-email"
                      type="email"
                      className="cms-form-control"
                      value={senderEmail}
                      onChange={(e) => setSenderEmail(e.target.value)}
                      placeholder="ten.ban@congty.vn"
                      required
                    />
                  </div>
                  <div className="cms-form-group">
                    <label className="cms-form-label" htmlFor="contact-topic">
                      Chủ đề hỗ trợ
                    </label>
                    <select
                      id="contact-topic"
                      className="cms-form-control"
                      value={topic}
                      onChange={(e) => setTopic(e.target.value)}
                    >
                      <option value="Hỗ trợ ứng viên">Hỗ trợ ứng viên</option>
                      <option value="Hỗ trợ nhà tuyển dụng">Hỗ trợ nhà tuyển dụng</option>
                      <option value="Hợp tác doanh nghiệp">Hợp tác doanh nghiệp</option>
                      <option value="Báo lỗi kỹ thuật">Báo lỗi kỹ thuật</option>
                    </select>
                  </div>
                  <div className="cms-form-group">
                    <label className="cms-form-label" htmlFor="contact-message">
                      Nội dung chi tiết
                    </label>
                    <textarea
                      id="contact-message"
                      className="cms-form-control"
                      rows={4}
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      placeholder="Mô tả câu hỏi hoặc nhu cầu hỗ trợ của bạn..."
                      style={{ resize: 'vertical' }}
                      required
                    />
                  </div>
                  <button type="submit" className="cms-btn-primary" style={{ width: '100%' }}>
                    Gửi yêu cầu hỗ trợ
                  </button>
                </form>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
