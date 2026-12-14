import { useCallback, useEffect, useState } from 'react';
import type { AuthStatus } from './types';
import { apiFetch } from './lib/api';
import { AdminAuthView } from './components/AdminAuthView';
import { AdminDashboard } from './components/AdminDashboard';
import { UnlockAndStatusView } from './components/UnlockAndStatusView';

export default function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname);
  const [search, setSearch] = useState(() => window.location.search);

  // Admin Bearer token is kept strictly in React memory (never localStorage/sessionStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminUsername, setAdminUsername] = useState<string>('');
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  useEffect(() => {
    const onPopState = () => {
      setPathname(window.location.pathname);
      setSearch(window.location.search);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((nextPath: string) => {
    if (nextPath !== window.location.pathname + window.location.search) {
      window.history.pushState({}, '', nextPath);
    }
    const url = new URL(nextPath, window.location.origin);
    setPathname(url.pathname);
    setSearch(url.search);
    window.scrollTo({ top: 0 });
  }, []);

  const isAdminRoute =
    pathname === '/' || pathname === '' || pathname === '/admin' || pathname.startsWith('/admin/');

  const fetchAuthStatus = useCallback(async (token: string | null) => {
    setAuthLoading(true);
    try {
      const res = await apiFetch<AuthStatus>('/api/admin/auth-status', { token });
      setAuthStatus(res);
      if (res.authenticated && res.username) {
        setAdminUsername(res.username);
      } else if (token) {
        setAdminToken(null);
      }
    } catch {
      setAuthStatus({
        needsSetup: false,
        envConfigured: false,
        authenticated: false,
        username: null,
        usernameHint: 'kemalsahincom',
      });
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAdminRoute) {
      fetchAuthStatus(adminToken);
    }
  }, [isAdminRoute, adminToken, fetchAuthStatus]);

  const handleLogout = useCallback(async () => {
    if (adminToken) {
      try {
        await apiFetch('/api/admin/logout', { method: 'POST', token: adminToken });
      } catch {
        // Ignore network errors on logout
      }
    }
    setAdminToken(null);
    setAdminUsername('');
    fetchAuthStatus(null);
  }, [adminToken, fetchAuthStatus]);

  // Route: /unlock/:slug (password gate for protected short links)
  if (pathname.startsWith('/unlock/')) {
    const slug = decodeURIComponent(pathname.slice('/unlock/'.length).split('/')[0] || '');
    return <UnlockAndStatusView mode="unlock" slug={slug} onNavigate={navigate} />;
  }

  // Route: /status/:slug (expired / limit_reached / disabled / not_found)
  if (pathname.startsWith('/status/')) {
    const slug = decodeURIComponent(pathname.slice('/status/'.length).split('/')[0] || '');
    const params = new URLSearchParams(search);
    return (
      <UnlockAndStatusView
        mode="status"
        slug={slug}
        reasonParam={params.get('reason')}
        onNavigate={navigate}
      />
    );
  }

  // Route: / or /admin -> strictly Admin Login Gate / Admin Dashboard
  if (isAdminRoute) {
    if (adminToken && adminUsername) {
      return (
        <AdminDashboard
          token={adminToken}
          username={adminUsername}
          onLogout={handleLogout}
          onTokenRefreshed={(newToken, newUser) => {
            setAdminToken(newToken);
            setAdminUsername(newUser);
          }}
        />
      );
    }

    if (authLoading || !authStatus) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] text-sm text-slate-500">
          Yönetim paneli yükleniyor...
        </div>
      );
    }

    return (
      <AdminAuthView
        authStatus={authStatus}
        onAuthenticated={(token, user) => {
          setAdminToken(token);
          setAdminUsername(user);
        }}
      />
    );
  }

  // Unknown path -> clean not_found status
  const unknownSlug = decodeURIComponent(pathname.replace(/^\/+/, '').split('/')[0] || '');
  return (
    <UnlockAndStatusView
      mode="status"
      slug={unknownSlug}
      reasonParam="not_found"
      onNavigate={navigate}
    />
  );
}
