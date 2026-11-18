import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import type { AdminUser } from '../types';
import { api, auth } from './api';

interface AuthState {
  user: AdminUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  refresh: () => Promise<void>;
}

const Ctx = createContext<AuthState>(null as unknown as AuthState);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [loading, setLoading] = useState(!!auth.token);

  const refresh = useCallback(async () => {
    if (!auth.token) return setLoading(false);
    try {
      setUser(await api.get<AdminUser>('/admin/auth/me'));
    } catch {
      auth.token = null;
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const login = async (email: string, password: string) => {
    const r = await api.post<{ token: string; user: AdminUser }>('/admin/auth/login', { email, password });
    auth.token = r.token;
    setUser(r.user);
  };
  const logout = () => {
    auth.token = null;
    setUser(null);
  };

  return <Ctx.Provider value={{ user, loading, login, logout, refresh }}>{children}</Ctx.Provider>;
}

export function RequireAuth({ children, superAdmin }: { children: ReactNode; superAdmin?: boolean }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <div className="flex h-full items-center justify-center text-sm text-muted">Memuat…</div>;
  if (!user) return <Navigate to="/admin/login" replace state={{ from: loc.pathname }} />;
  if (superAdmin && user.role !== 'super_admin') return <Navigate to="/admin" replace />;
  return <>{children}</>;
}
