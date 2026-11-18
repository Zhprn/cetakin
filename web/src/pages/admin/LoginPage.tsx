import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { CmyStripe, Logo } from '../../components/Logo';
import { Button, Field, Input } from '../../components/ui';
import { useAuth } from '../../lib/auth';

export default function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const loc = useLocation() as { state?: { from?: string } };
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={loc.state?.from ?? '/admin'} replace />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email, password);
      navigate(loc.state?.from ?? '/admin', { replace: true });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="admin-theme flex min-h-full items-center justify-center bg-canvas p-4">
      <div className="w-full max-w-[26.25rem] overflow-hidden rounded-3xl border border-line bg-white shadow-xl">
        <CmyStripe />
        <form onSubmit={submit} className="space-y-5 p-8">
          <Logo className="h-[3.5rem]" />
          <div>
            <h1 className="text-xl font-extrabold">Masuk ke Cetakin Admin</h1>
            <p className="mt-1 text-sm text-muted">Kelola transaksi, pelanggan, tarif, dan kiosk.</p>
          </div>
          <Field label="Email">
            <Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="owner@cetakin.id" required />
          </Field>
          <Field label="Password">
            <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </Field>
          {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>}
          <Button className="w-full" disabled={busy}>
            {busy ? 'Memproses…' : 'Masuk'}
          </Button>
        </form>
      </div>
    </div>
  );
}
