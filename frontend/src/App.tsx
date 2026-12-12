import React from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import './styles/tokens.css';
import { AuthProvider } from './context/AuthContext';
import { RealtimeProvider } from './context/RealtimeContext';
import { NotificationProvider } from './context/NotificationContext';
import { SiteConfigProvider, useSiteConfig } from './context/SiteConfigContext';
import { Navbar } from './components/common/Navbar';
import { Footer } from './components/common/Footer';
import { NotificationDetailModal } from './components/common/NotificationDetailModal';
import { ProtectedRoute } from './components/common/ProtectedRoute';
import { ScrollToTop } from './components/common/ScrollToTop';

import { JobBoard } from './pages/JobBoard';
import { JobDetail } from './pages/JobDetail';
import { Login } from './pages/Login';
import { Register } from './pages/Register';
import { OtpVerification } from './pages/OtpVerification';
import { ForgotPassword } from './pages/ForgotPassword';
import { RecruiterRegister } from './pages/RecruiterRegister';
import { RecruiterLanding } from './pages/RecruiterLanding';
import { CandidateDashboard } from './pages/CandidateDashboard';
import { RecruiterDashboard } from './pages/RecruiterDashboard';
import { AdminDashboard } from './pages/AdminDashboard';
import { PrivacyPolicy } from './pages/PrivacyPolicy';
import { TermsOfService } from './pages/TermsOfService';
import { AuthCallback } from './pages/AuthCallback';
import { ContactPage } from './pages/ContactPage';
import { ArticlesPage } from './pages/ArticlesPage';
import { MaintenancePage } from './pages/MaintenancePage';

const LayoutWrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const location = useLocation();
  const { config } = useSiteConfig();
  const isAuthPage =
    location.pathname === '/login' ||
    location.pathname === '/auth/callback' ||
    location.pathname === '/forgot-password' ||
    location.pathname === '/quen-mat-khau' ||
    location.pathname === '/register-recruiter' ||
    location.pathname === '/dang-ky-tuyen-dung' ||
    location.pathname === '/dang-ky-nha-tuyen-dung';
  const isAdminPage = location.pathname.startsWith('/admin');
  const isMaintenanceExempt =
    isAdminPage ||
    location.pathname === '/login' ||
    location.pathname === '/auth/callback';

  if (config.maintenance.enabled && !isMaintenanceExempt) {
    return <MaintenancePage maintenance={config.maintenance} />;
  }

  if (isAuthPage || isAdminPage) {
    return <>{children}</>;
  }

  return (
    <div style={{ minHeight: '100vh', width: '100%', minWidth: 0, display: 'flex', flexDirection: 'column' }}>
      <Navbar />
      <div style={{ flex: 1, width: '100%', minWidth: 0 }}>{children}</div>
      <Footer />
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <SiteConfigProvider>
      <AuthProvider>
        <RealtimeProvider>
          <BrowserRouter>
          <NotificationProvider>
          <ScrollToTop />
          <LayoutWrapper>
            <Routes>
              {/* Public Routes */}
              <Route path="/" element={<JobBoard />} />
              <Route path="/jobs/:id" element={<JobDetail />} />
              <Route path="/job/:id" element={<JobDetail />} />
              <Route path="/lien-he" element={<ContactPage />} />
              <Route path="/blog" element={<ArticlesPage category="BLOG" />} />
              <Route path="/cam-nang" element={<ArticlesPage category="HANDBOOK" />} />
            <Route path="/login" element={<Login />} />
            <Route path="/auth/callback" element={<AuthCallback />} />
            <Route path="/register" element={<Register />} />
            <Route path="/register-recruiter" element={<RecruiterRegister />} />
            <Route path="/dang-ky-tuyen-dung" element={<RecruiterRegister />} />
            <Route path="/dang-ky-nha-tuyen-dung" element={<RecruiterRegister />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/quen-mat-khau" element={<ForgotPassword />} />
            <Route path="/tuyen-dung" element={<RecruiterLanding />} />
            <Route path="/recruiter-landing" element={<RecruiterLanding />} />
            <Route path="/verify-otp" element={<OtpVerification />} />
            <Route path="/privacy-policy" element={<PrivacyPolicy />} />
            <Route path="/chinh-sach-bao-mat" element={<PrivacyPolicy />} />
            <Route path="/terms" element={<TermsOfService />} />
            <Route path="/dieu-khoan" element={<TermsOfService />} />

            {/* Role-Protected Routes */}
            <Route
              path="/candidate/*"
              element={
                <ProtectedRoute allowedRoles={['candidate']}>
                  <CandidateDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/recruiter/*"
              element={
                <ProtectedRoute allowedRoles={['recruiter']}>
                  <RecruiterDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/*"
              element={
                <ProtectedRoute allowedRoles={['admin']}>
                  <AdminDashboard />
                </ProtectedRoute>
              }
            />

            {/* Fallback */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </LayoutWrapper>
        <NotificationDetailModal />
        </NotificationProvider>
      </BrowserRouter>
      </RealtimeProvider>
    </AuthProvider>
    </SiteConfigProvider>
  );
};

export default App;
