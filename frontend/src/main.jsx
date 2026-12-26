import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { AuthProvider } from './contexts/AuthContext';
import { NotificationProvider } from './contexts/NotificationContext';
import './index.css';

import { Suspense, lazy } from 'react';
import Layout from './components/layout/Layout';
import { RoleGuard } from './components/layout/RoleGuard';

const LoginPage = lazy(() => import('./pages/LoginPage'));
const ResetPasswordPage = lazy(() => import('./pages/ResetPasswordPage'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const ReportsPage = lazy(() => import('./pages/ReportsPage'));
const NewReportPage = lazy(() => import('./pages/NewReportPage'));
const ReportDetailPage = lazy(() => import('./pages/ReportDetailPage'));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'));
const UsersPage = lazy(() => import('./pages/UsersPage'));
const MasterDataPage = lazy(() => import('./pages/MasterDataPage'));
const AuditViewerPage = lazy(() => import('./pages/AuditViewerPage'));
const UnauthorizedPage = lazy(() => import('./pages/UnauthorizedPage'));
const EnterpriseAnalytics = lazy(() => import('./pages/EnterpriseAnalytics'));
const EmailMonitoringDashboard = lazy(() => import('./pages/dashboards/EmailMonitoringDashboard'));
const WorkflowSettingsPage = lazy(() => import('./pages/WorkflowSettingsPage'));

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
      staleTime: 5 * 60 * 1000, // 5 minutes
    },
  },
});

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <NotificationProvider>
          <BrowserRouter>
            <Toaster position="top-right" toastOptions={{ style: { background: '#1e293b', color: '#f1f5f9', border: '1px solid #334155' } }} />
            <Suspense fallback={<div className="page-content"><div className="spinner" /></div>}>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route path="/unauthorized" element={<UnauthorizedPage />} />
              <Route element={<Layout />}>
                <Route index element={<Dashboard />} />
                <Route path="/reports" element={<ReportsPage />} />
                <Route path="/reports/new" element={<NewReportPage />} />
                <Route path="/reports/edit/:id" element={<NewReportPage />} />
                <Route path="/reports/:id" element={<ReportDetailPage />} />
                <Route path="/analytics" element={<EnterpriseAnalytics />} />
                <Route path="/notifications" element={<NotificationsPage />} />
                <Route path="/users" element={
                  <RoleGuard allowedRoles={['ADMIN']}>
                    <UsersPage />
                  </RoleGuard>
                } />
                <Route path="/master-data" element={
                  <RoleGuard allowedRoles={['ADMIN']}>
                    <MasterDataPage />
                  </RoleGuard>
                } />
                <Route path="/audit" element={
                  <RoleGuard allowedRoles={['ADMIN', 'GENERAL_MANAGER', 'SENIOR_MANAGER', 'SENIOR_APPROVER']}>
                    <AuditViewerPage />
                  </RoleGuard>
                } />
                <Route path="/admin/emails" element={
                  <RoleGuard allowedRoles={['ADMIN']}>
                    <EmailMonitoringDashboard />
                  </RoleGuard>
                } />
                <Route path="/admin/workflow" element={
                  <RoleGuard allowedRoles={['ADMIN']}>
                    <WorkflowSettingsPage />
                  </RoleGuard>
                } />
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
          </BrowserRouter>
        </NotificationProvider>
      </AuthProvider>
    </QueryClientProvider>
  </React.StrictMode>
);
