import { LayoutDashboard, MonitorSmartphone } from 'lucide-react';
import { Link } from 'react-router-dom';
import { CmyStripe, Logo } from '../components/Logo';

/** Halaman peluncur: buka layar kiosk tertentu atau dashboard admin. */
export default function HomePage() {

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
            <p className="mt-1 text-sm text-muted">
              Layar kiosk hanya bisa dibuka dari link pemasangan yang dibuat super admin di Pengaturan → Kiosk &amp; printer.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
