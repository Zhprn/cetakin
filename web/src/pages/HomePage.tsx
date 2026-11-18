import { LayoutDashboard, MonitorSmartphone } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CmyStripe, Logo } from '../components/Logo';
import type { KioskInfo } from '../types';

const CODES = ['CTK-A01', 'CTK-B01', 'CTK-C01'];

/** Halaman peluncur: buka layar kiosk tertentu atau dashboard admin. */
export default function HomePage() {
  const [kiosks, setKiosks] = useState<KioskInfo['kiosk'][]>([]);
  useEffect(() => {
    Promise.all(CODES.map((c) => fetch(`/api/kiosks/${c}`).then((r) => (r.ok ? r.json() : null))))
      .then((list) => setKiosks(list.filter(Boolean).map((x: KioskInfo) => x.kiosk)))
      .catch(() => {});
  }, []);

  return (
    <div className="min-h-full bg-canvas">
      <CmyStripe />
      <div className="mx-auto max-w-3xl px-4 py-14">
        <Logo className="text-[44px]" />
        <p className="mt-3 text-muted">Self printing kiosk — upload dari HP, pilih warna, bayar QRIS, tercetak.</p>
        <div className="mt-10 grid gap-4 sm:grid-cols-2">
          <Link to="/admin" className="rounded-2xl border border-line bg-white p-6 transition hover:border-brand-300 hover:shadow-lg">
            <LayoutDashboard className="h-8 w-8 text-brand-600" />
            <p className="mt-4 text-lg font-bold">Dashboard Admin</p>
            <p className="text-sm text-muted">Transaksi, pelanggan, tarif, printer, dan user.</p>
          </Link>
          <div className="rounded-2xl border border-line bg-white p-6">
            <MonitorSmartphone className="h-8 w-8 text-brand-600" />
            <p className="mt-4 text-lg font-bold">Layar Kiosk</p>
            <ul className="mt-2 space-y-1.5">
              {kiosks.map((k) => (
                <li key={k.code}>
                  <Link to={`/kiosk/${k.code}`} className="text-sm font-semibold text-brand-700 hover:underline">
                    {k.name} ({k.code})
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
