import { KeyRound } from 'lucide-react';
import { useState } from 'react';
import { Button, Card, Field, Input, useToast } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';

export const PASSWORD_HINT = 'Minimal 12 karakter, mengandung huruf besar, huruf kecil, dan angka.';
export const passwordValid = (p: string) => p.length >= 12 && /[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p);

/** Ganti password. Mode "forced": muncul saat login pertama dengan password sementara. */
export function ChangePasswordCard({ forced }: { forced?: boolean }) {
  const { refresh } = useAuth();
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (next !== confirm) return setError('Konfirmasi password tidak sama');
    if (!passwordValid(next)) return setError(PASSWORD_HINT);
    setBusy(true);
    try {
      await api.post('/admin/auth/change-password', { currentPassword: cur, newPassword: next });
      toast('Password berhasil diganti');
      setCur('');
      setNext('');
      setConfirm('');
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="mx-auto max-w-[30rem] p-7">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
          <KeyRound className="h-5 w-5" />
        </span>
        <div>
          <h1 className="text-lg font-extrabold">{forced ? 'Ganti password sementara' : 'Ganti password'}</h1>
          {forced && <p className="text-sm text-muted">Demi keamanan, buat password baru sebelum memakai dashboard.</p>}
        </div>
      </div>
      <form onSubmit={submit} className="mt-6 space-y-4">
        <Field label="Password saat ini">
          <Input type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} required />
        </Field>
        <Field label="Password baru" hint={PASSWORD_HINT}>
          <Input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required />
        </Field>
        <Field label="Ulangi password baru">
          <Input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
        </Field>
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>}
        <Button className="w-full" disabled={busy}>
          {busy ? 'Menyimpan…' : 'Simpan password'}
        </Button>
      </form>
    </Card>
  );
}
