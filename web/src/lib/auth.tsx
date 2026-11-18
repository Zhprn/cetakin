import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import type { AdminUser } from '../types';
import { api, setUnauthorizedHandler } from './api';
import { resetSocket } from './socket';

interface AuthState {
  user: AdminUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const Ctx = createContext<AuthState>(null as unknown as AuthState);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    // Halaman kiosk/HP tidak butuh sesi admin
    if (!location.pathname.startsWith('/admin')) return setLoading(false);
    setLoading(true);
    try {
      setUser(await api.get<AdminUser>('/admin/auth/me'));
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => setUser(null));
    void refresh();
  }, [refresh]);

  const login = async (email: string, password: string) => {
    const r = await api.post<{ user: AdminUser }>('/admin/auth/login', { email, password });
    resetSocket();
    setUser(r.user);
  };
  const logout = async () => {
    await api.post('/admin/auth/logout').catch(() => {});
    resetSocket();
    setUser(null);
  };

  return <Ctx.Provider value={{ user, loading, login, logout, refresh }}>{children}</Ctx.Provider>;
}

export function RequireAuth({ children, superAdmin }: { children: ReactNode; superAdmin?: boolean }) {
  const { user, loading, refresh } = useAuth();
  const loc = useLocation();
  const [checked, setChecked] = useState(false);
  // Navigasi dari halaman non-admin: cek sesi cookie sekali sebelum memutuskan redirect ke login
  useEffect(() => {
    if (!user && !checked) void refresh().finally(() => setChecked(true));
    else setChecked(true);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (loading || !checked) return <div className="flex h-full items-center justify-center text-sm text-muted">Memuat…</div>;
  if (!user) return <Navigate to="/admin/login" replace state={{ from: loc.pathname }} />;
  if (superAdmin && user.role !== 'super_admin') return <Navigate to="/admin" replace />;
  return <>{children}</>;
}
