import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldIcon, BrainIcon } from './Icons';
import { useSiteConfig } from '../../context/SiteConfigContext';
import '../../styles/footer.css';

export const Footer: React.FC = () => {
  const { contact } = useSiteConfig();

  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div className="site-footer-grid">
          {/* Cột 1: Thương hiệu CloudJob & Sứ mệnh AI */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px' }}>
              <div
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.16)',
                  border: '1px solid rgba(255, 255, 255, 0.25)',
                  color: 'var(--color-on-primary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: 'var(--shadow-sm)'
                }}
              >
                <BrainIcon size={18} color="#ffffff" />
              </div>
              <span style={{ fontSize: '18px', fontWeight: '700', color: 'var(--color-on-primary)', letterSpacing: '-0.02em' }}>
                Cloud<span style={{ color: 'rgba(255, 255, 255, 0.9)', fontWeight: '600' }}>Job</span>
              </span>
            </div>

            <p style={{ fontSize: '13px', lineHeight: '1.6', color: 'rgba(255, 255, 255, 0.85)', marginBottom: '16px' }}>
              Nền tảng tuyển dụng và sàng lọc hồ sơ nhân tài Cloud &amp; DevOps thông minh. Vận hành trên AWS Bedrock và Textract OCR, mang đến giải pháp đánh giá minh bạch, chuẩn xác và bảo mật.
            </p>

            <div className="site-footer-pii-badge">
              <ShieldIcon size={14} color="var(--color-on-primary)" />
              <span>Bảo vệ PII theo Nghị định 13/2023/NĐ-CP &amp; GDPR</span>
            </div>

            <p style={{ fontSize: '11.5px', color: 'rgba(255, 255, 255, 0.72)', margin: 0, lineHeight: 1.4 }}>
              Hạ tầng 100% AWS Serverless &amp; Data Center Singapore (ap-southeast-1).
            </p>
          </div>

          {/* Cột 2: Dành cho Ứng viên */}
          <div>
            <h4 className="site-footer-col-title">Dành Cho Ứng Viên</h4>
            <ul className="site-footer-nav-list">
              <li>
                <Link to="/" className="site-footer-link">
                  Việc làm Cloud &amp; DevOps
                </Link>
              </li>
              <li>
                <Link to="/candidate" className="site-footer-link">
                  Phân tích &amp; Chẩn đoán CV tức thì
                </Link>
              </li>
              <li>
                <Link to="/cam-nang" className="site-footer-link">
                  Hướng dẫn chuẩn ATS Bedrock
                </Link>
              </li>
              <li>
                <Link to="/blog" className="site-footer-link">
                  Báo cáo mức lương Cloud 2026
                </Link>
              </li>
              <li>
                <Link to="/cam-nang" className="site-footer-link">
                  Cẩm nang phỏng vấn AWS Certified
                </Link>
              </li>
              <li>
                <Link to="/candidate" className="site-footer-link">
                  Quản lý hồ sơ ứng tuyển
                </Link>
              </li>
            </ul>
          </div>

          {/* Cột 3: Dành cho Doanh nghiệp */}
          <div>
            <h4 className="site-footer-col-title">Dành Cho Doanh Nghiệp</h4>
            <ul className="site-footer-nav-list">
              <li>
                <Link to="/tuyen-dung" className="site-footer-link">
                  Đăng tin tuyển dụng Cloud
                </Link>
              </li>
              <li>
                <Link to="/register?role=recruiter" className="site-footer-link">
                  Đăng ký tài khoản Nhà tuyển dụng
                </Link>
              </li>
              <li>
                <Link to="/tuyen-dung" className="site-footer-link">
                  Sàng lọc hồ sơ tự động bằng AI Bedrock
                </Link>
              </li>
              <li>
                <a href="#danh-gia-ky-thuat" className="site-footer-link">
                  Đánh giá kỹ năng thực chiến
                </a>
              </li>
              <li>
                <Link to="/blog" className="site-footer-link">
                  Báo cáo xu hướng thị trường IT
                </Link>
              </li>
              <li>
                <Link to="/lien-he" className="site-footer-link">
                  Liên hệ tư vấn giải pháp tuyển dụng
                </Link>
              </li>
            </ul>
          </div>

          {/* Cột 4: Tuân Thủ & Liên Hệ */}
          <div>
            <h4 className="site-footer-col-title">Tuân Thủ &amp; Liên Hệ</h4>
            <ul className="site-footer-nav-list">
              <li className="site-footer-info-item">
                <strong style={{ color: 'var(--color-on-primary)' }}>Hotline:</strong> {contact.hotline}
                {contact.workingHours ? ` (${contact.workingHours})` : ''}
              </li>
              <li className="site-footer-info-item">
                <strong style={{ color: 'var(--color-on-primary)' }}>Email:</strong> {contact.email}
              </li>
              <li className="site-footer-info-item" style={{ marginBottom: '4px' }}>
                <strong style={{ color: 'var(--color-on-primary)' }}>Văn phòng:</strong> {contact.address}
              </li>
              <li style={{ paddingTop: '6px', borderTop: '1px solid rgba(255, 255, 255, 0.18)' }}>
                <Link to="/chinh-sach-bao-mat" className="site-footer-link">
                  Chính sách bảo vệ dữ liệu cá nhân
                </Link>
              </li>
              <li>
                <Link to="/dieu-khoan" className="site-footer-link">
                  Điều khoản sử dụng dịch vụ
                </Link>
              </li>
              <li>
                <Link to="/chinh-sach-bao-mat" className="site-footer-link">
                  Minh bạch Trí tuệ nhân tạo (AI)
                </Link>
              </li>
            </ul>
          </div>
        </div>

        {/* Legal entity & compliance metadata */}
        <div style={{ marginTop: '24px', paddingTop: '16px', borderTop: '1px solid rgba(255, 255, 255, 0.18)', fontSize: '12px', color: 'rgba(255, 255, 255, 0.82)', lineHeight: 1.6 }}>
          <div><strong>Công ty Cổ phần Nền tảng Nhân tài Số CloudJob</strong> • Giấy chứng nhận ĐKDN số: 0110998877 cấp bởi Sở KH&amp;ĐT Hà Nội</div>
          <div>Trụ sở: Tòa nhà Cloud Center, Hà Nội &amp; TP. Hồ Chí Minh • Tuân thủ Luật BVDLCN 91/2025/QH15 &amp; Luật TMĐT 122/2025/QH15</div>
        </div>

        {/* Footer Bottom Bar */}
        <div className="site-footer-bottom">
          <p style={{ margin: 0 }}>
            © 2026 CloudJob. Nền tảng tuyển dụng Cloud-Native trên AWS. Toàn bộ bản quyền được bảo lưu.
          </p>

          <div className="site-footer-status-group">
            <div className="site-footer-status-pill">
              <span className="site-footer-status-dot" />
              <span>Hệ thống máy chủ AWS AP-Southeast-1</span>
            </div>

            <div className="site-footer-status-pill">
              <span>Mã hóa AWS KMS &amp; TLS 1.3</span>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
};
