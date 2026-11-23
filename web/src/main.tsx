import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { DialogProvider, ToastProvider } from './components/ui';
import './index.css';
import { AuthProvider, RequireAuth } from './lib/auth';
import AdminLayout from './pages/admin/AdminLayout';
import CustomersPage from './pages/admin/CustomersPage';
import DashboardPage from './pages/admin/DashboardPage';
import LoginPage from './pages/admin/LoginPage';
import SettingsPage from './pages/admin/SettingsPage';
import TariffPage from './pages/admin/TariffPage';
import TransactionsPage from './pages/admin/TransactionsPage';
import KioskApp from './pages/kiosk/KioskApp';
import PayPage from './pages/mobile/PayPage';
import UploadPage from './pages/mobile/UploadPage';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <DialogProvider>
          <AuthProvider>
            <Routes>
              {/* Layar sentuh kiosk: root = kiosk utama */}
              <Route path="/" element={<KioskApp />} />
              <Route path="/kiosk" element={<Navigate to="/" replace />} />
              <Route path="/kiosk/:code" element={<KioskApp />} />
              {/* HP pelanggan */}
              <Route path="/k/:token" element={<UploadPage />} />
              <Route path="/pay/:orderId" element={<PayPage />} />
              {/* Dashboard admin */}
              <Route path="/admin/login" element={<LoginPage />} />
              <Route
                path="/admin"
                element={
                  <RequireAuth>
                    <AdminLayout />
                  </RequireAuth>
                }
              >
                <Route index element={<DashboardPage />} />
                <Route path="transaksi" element={<TransactionsPage />} />
                <Route path="pelanggan" element={<CustomersPage />} />
                <Route
                  path="tarif"
                  element={
                    <RequireAuth superAdmin>
                      <TariffPage />
                    </RequireAuth>
                  }
                />
                <Route
                  path="pengaturan"
                  element={
                    <RequireAuth superAdmin>
                      <SettingsPage />
                    </RequireAuth>
                  }
                />
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </AuthProvider>
        </DialogProvider>
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
);
