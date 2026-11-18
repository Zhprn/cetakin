import { Bell, LayoutDashboard, LogOut, Receipt, Search, Settings, Tag, Users } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Logo } from '../../components/Logo';
import { ChangePasswordCard } from './ChangePassword';
import { Badge, StatusBadge } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { dateTime, formatPhone, longDate } from '../../lib/format';
import { useSocketEvent, useSocketJoin } from '../../lib/socket';
import type { Notification, Order } from '../../types';

const NAV = [
  { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/admin/transaksi', label: 'Transaksi', icon: Receipt },
  { to: '/admin/pelanggan', label: 'Database Pelanggan', icon: Users },
  { to: '/admin/tarif', label: 'Tarif', icon: Tag, superAdmin: true },
  { to: '/admin/pengaturan', label: 'Pengaturan', icon: Settings, superAdmin: true },
];

export default function AdminLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  useSocketJoin('admin:join', user ? {} : null);

  const initials = (user?.name ?? '?')
    .split(' ')
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return (
    <div className="flex min-h-full bg-canvas">
      {/* Frame 154: sidebar 263px */}
      <div className="w-[263px] shrink-0 bg-night">
      <aside className="sticky top-0 flex h-dvh flex-col pl-[44px] pr-5 pt-8">
        <div className="border-b border-night-line pb-3">
          <Logo tone="light" className="h-[48px]" />
        </div>
        <nav className="mt-4 flex-1">
          <p className="mb-3 text-[14px] text-[#9b9da7]">Main</p>
          <ul className="space-y-2">
            {NAV.filter((n) => !n.superAdmin || user?.role === 'super_admin').map(({ to, label, icon: Icon, end }) => (
              <li key={to}>
                <NavLink
                  to={to}
                  end={end}
                  className={({ isActive }) =>
                    `group flex h-11 items-center gap-3 whitespace-nowrap rounded-lg px-3 text-[16px] transition ${
                      isActive ? 'bg-white text-ink' : 'text-white hover:bg-white/10'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icon className={`h-5 w-5 shrink-0 ${isActive ? 'text-magenta' : ''}`} /> {label}
                    </>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        {/* Frame 111 */}
        <div className="mb-8 flex items-center gap-3 rounded-xl bg-night-card p-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[conic-gradient(var(--color-cyan),var(--color-magenta),var(--color-yellow),var(--color-cyan))] p-[2px]">
            <span className="flex h-full w-full items-center justify-center rounded-full bg-night text-sm font-bold text-white">{initials}</span>
          </span>
          <div className="min-w-0">
            <p className="truncate text-[15px] font-semibold text-white">{user?.name}</p>
            <button
              onClick={() => void logout().then(() => navigate('/admin/login'))}
              className="flex items-center gap-1 text-[12px] text-[#9b9da7] hover:text-white"
            >
              <LogOut className="h-3 w-3" /> Keluar
            </button>
          </div>
        </div>
      </aside>
      </div>

      <div className="min-w-0 flex-1">
        {/* Frame 227: topbar 84px */}
        <header className="sticky top-0 z-30 flex h-[84px] items-center justify-between bg-night px-8">
          <GlobalSearch />
          <div className="flex items-center gap-4">
            <span className="text-[16px] text-white">{longDate()}</span>
            <Notifications />
          </div>
        </header>
        <main className="mx-auto max-w-[1157px] px-6 py-6">
          {user?.mustChangePassword ? <ChangePasswordCard forced /> : <Outlet />}
        </main>
      </div>
    </div>
  );
}

function GlobalSearch() {
  const [q, setQ] = useState('');
  const [res, setRes] = useState<{ orders: Order[]; customers: { phone: string; phoneMasked: string }[] } | null>(null);
  const navigate = useNavigate();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (q.trim().length < 2) return setRes(null);
    const t = setTimeout(() => api.get<typeof res>('/admin/dashboard/search', { q }).then(setRes).catch(() => {}), 200);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setRes(null);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const go = (path: string) => {
    setRes(null);
    setQ('');
    navigate(path);
  };

  return (
    <div ref={box} className="relative w-[415px]">
      <div className="flex h-11 items-center gap-3 rounded-full border border-[#8c8e98] px-4 text-white focus-within:border-white">
        <Search className="h-5 w-5 text-[#9b9da7]" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && q && go(`/admin/transaksi?q=${encodeURIComponent(q)}`)}
          placeholder="Cari no HP, order, atau pelanggan..."
          className="flex-1 bg-transparent text-[16px] text-white outline-none placeholder:text-[#9b9da7]"
        />
      </div>
      {res && (
        <div className="absolute left-0 right-0 top-12 overflow-hidden rounded-2xl border border-line bg-white shadow-xl">
          {res.orders.length === 0 && res.customers.length === 0 && <p className="p-4 text-sm text-muted">Tidak ditemukan</p>}
          {res.orders.map((o) => (
            <button key={o.id} onClick={() => go(`/admin/transaksi?detail=${o.id}`)} className="flex w-full items-center justify-between px-4 py-2.5 text-left text-sm hover:bg-slate-50">
              <span>
                <b>#{o.id}</b> · {formatPhone(o.phone)} · {dateTime(o.createdAt)}
              </span>
              <StatusBadge status={o.status} label={o.statusLabel} />
            </button>
          ))}
          {res.customers.map((c) => (
            <button key={c.phone} onClick={() => go(`/admin/pelanggan?detail=${c.phone}`)} className="flex w-full items-center justify-between px-4 py-2.5 text-left text-sm hover:bg-slate-50">
              <span>{formatPhone(c.phone)}</span>
              <Badge tone="blue">Pelanggan</Badge>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Notifications() {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<{ unread: number; items: Notification[] }>({ unread: 0, items: [] });
  const navigate = useNavigate();
  const load = () => api.get<typeof data>('/admin/dashboard/notifications').then(setData).catch(() => {});
  useEffect(() => {
    void load();
  }, []);
  useSocketEvent<Notification>('notification', (n) => setData((d) => ({ unread: d.unread + 1, items: [n, ...d.items].slice(0, 30) })));

  const toggle = () => {
    setOpen(!open);
    if (!open && data.unread) {
      api.post('/admin/dashboard/notifications/read').catch(() => {});
      setData((d) => ({ ...d, unread: 0 }));
    }
  };

  return (
    <div className="relative">
      <button onClick={toggle} className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-night-card text-white hover:bg-[#3a3b47]" aria-label="Notifikasi">
        <Bell className="h-5 w-5" />
        {data.unread > 0 && (
          <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[11px] font-bold text-white">{data.unread}</span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 top-12 w-[360px] overflow-hidden rounded-2xl border border-line bg-white shadow-xl">
          <p className="border-b border-line px-4 py-3 text-sm font-bold">Notifikasi</p>
          <div className="scrollbar-thin max-h-[420px] overflow-y-auto">
            {data.items.length === 0 && <p className="p-4 text-sm text-muted">Belum ada notifikasi</p>}
            {data.items.map((n) => (
              <button
                key={n.id}
                onClick={() => {
                  setOpen(false);
                  if (n.orderId) navigate(`/admin/transaksi?detail=${n.orderId}`);
                }}
                className="block w-full border-b border-line px-4 py-3 text-left last:border-0 hover:bg-slate-50"
              >
                <p className={`text-sm font-semibold ${n.type === 'printer' ? 'text-red-600' : ''}`}>{n.title}</p>
                <p className="mt-0.5 text-xs text-muted">{n.body}</p>
                <p className="mt-1 text-[11px] text-slate-400">{dateTime(n.createdAt)}</p>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
