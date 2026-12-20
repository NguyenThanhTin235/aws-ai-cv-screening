import React, { Suspense } from 'react';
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

const JobBoard = React.lazy(() => import('./pages/JobBoard').then((m) => ({ default: m.JobBoard })));
const JobDetail = React.lazy(() => import('./pages/JobDetail').then((m) => ({ default: m.JobDetail })));
const Login = React.lazy(() => import('./pages/Login').then((m) => ({ default: m.Login })));
const Register = React.lazy(() => import('./pages/Register').then((m) => ({ default: m.Register })));
const OtpVerification = React.lazy(() => import('./pages/OtpVerification').then((m) => ({ default: m.OtpVerification })));
const ForgotPassword = React.lazy(() => import('./pages/ForgotPassword').then((m) => ({ default: m.ForgotPassword })));
const RecruiterRegister = React.lazy(() => import('./pages/RecruiterRegister').then((m) => ({ default: m.RecruiterRegister })));
const RecruiterLanding = React.lazy(() => import('./pages/RecruiterLanding').then((m) => ({ default: m.RecruiterLanding })));
const CandidateDashboard = React.lazy(() => import('./pages/CandidateDashboard').then((m) => ({ default: m.CandidateDashboard })));
const RecruiterDashboard = React.lazy(() => import('./pages/RecruiterDashboard').then((m) => ({ default: m.RecruiterDashboard })));
const AdminDashboard = React.lazy(() => import('./pages/AdminDashboard').then((m) => ({ default: m.AdminDashboard })));
const PrivacyPolicy = React.lazy(() => import('./pages/PrivacyPolicy').then((m) => ({ default: m.PrivacyPolicy })));
const TermsOfService = React.lazy(() => import('./pages/TermsOfService').then((m) => ({ default: m.TermsOfService })));
const AuthCallback = React.lazy(() => import('./pages/AuthCallback').then((m) => ({ default: m.AuthCallback })));
const ContactPage = React.lazy(() => import('./pages/ContactPage').then((m) => ({ default: m.ContactPage })));
const ArticlesPage = React.lazy(() => import('./pages/ArticlesPage').then((m) => ({ default: m.ArticlesPage })));
const MaintenancePage = React.lazy(() => import('./pages/MaintenancePage').then((m) => ({ default: m.MaintenancePage })));

const PageLoaderFallback = (
  <div style={{ padding: '48px 16px', textAlign: 'center', color: 'var(--text-muted, #64748b)' }}>
    Đang tải...
  </div>
);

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
    return (
      <Suspense fallback={PageLoaderFallback}>
        <MaintenancePage maintenance={config.maintenance} />
      </Suspense>
    );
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
            <Suspense fallback={PageLoaderFallback}>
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
            </Suspense>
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
