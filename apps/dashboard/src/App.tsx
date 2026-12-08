import { Route, Routes, Navigate } from 'react-router-dom';
import { Layout, RequireAuth } from './components/Layout';
import { LoginPage } from './pages/Login';
import { NewPaymentPage } from './pages/NewPayment';
import { OverviewPage } from './pages/Overview';
import { PaymentsPage } from './pages/Payments';
import { PublicPayPage } from './pages/PublicPay';
import { ReconcilePage } from './pages/Reconcile';
import { SettingsPage } from './pages/Settings';

export function App() {
  return (
    <Routes>
      {/* Public: no chrome, no auth. */}
      <Route path="/pay/:slug" element={<PublicPayPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route index element={<OverviewPage />} />
        <Route path="payments" element={<PaymentsPage />} />
        <Route path="payments/new" element={<NewPaymentPage />} />
        <Route path="reconcile" element={<ReconcilePage />} />
        <Route path="settings" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
