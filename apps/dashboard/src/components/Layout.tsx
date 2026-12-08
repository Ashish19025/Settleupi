import type { ReactNode } from 'react';
import { NavLink, Navigate, Outlet, useLocation } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useAsync } from '../hooks';
import { BrandName } from './Brand';
import {
  LogoutIcon,
  NewIcon,
  OverviewIcon,
  PaymentsIcon,
  ReconcileIcon,
  SettingsIcon,
} from './icons';

const NAV: Array<{ to: string; label: string; icon: ReactNode; end?: boolean }> = [
  { to: '/', label: 'Overview', icon: <OverviewIcon />, end: true },
  { to: '/payments', label: 'Payments', icon: <PaymentsIcon />, end: true },
  { to: '/payments/new', label: 'New payment', icon: <NewIcon /> },
  { to: '/reconcile', label: 'Reconcile', icon: <ReconcileIcon /> },
  { to: '/settings', label: 'Settings', icon: <SettingsIcon /> },
];

/** Redirects to /login when there is no session, remembering where you were going. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { token } = useAuth();
  const location = useLocation();
  if (!token)
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <>{children}</>;
}

function ServerStatus() {
  const { data, error, loading } = useAsync(() => api.health(), []);
  const state = loading ? 'checking' : error || !data ? 'offline' : 'online';
  return (
    <p className={`server-status server-status--${state}`}>
      <span className="server-status__dot" aria-hidden="true" />
      API {state}
    </p>
  );
}

export function Layout() {
  const { logout } = useAuth();
  return (
    <div className="shell">
      <aside className="sidebar">
        <BrandName />
        <nav aria-label="Main">
          <ul className="nav">
            {NAV.map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} end={item.end} className="nav__link">
                  {item.icon}
                  <span>{item.label}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="sidebar__footer">
          <ServerStatus />
          <button type="button" className="nav__link nav__button" onClick={logout}>
            <LogoutIcon />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      <header className="topbar">
        <BrandName />
        <button type="button" className="icon-button" onClick={logout} aria-label="Sign out">
          <LogoutIcon />
        </button>
      </header>

      <main className="main" id="main">
        <Outlet />
      </main>

      <nav className="bottom-nav" aria-label="Main (mobile)">
        {NAV.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end} className="bottom-nav__link">
            {item.icon}
            <span>{item.label.replace('New payment', 'New')}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
