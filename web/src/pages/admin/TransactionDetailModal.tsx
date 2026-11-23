import { MessageCircle, RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button, Modal, Select, StatusBadge, useDialog, useToast } from '../../components/ui';
import { api } from '../../lib/api';
import { dateTime, formatPhone, rupiah } from '../../lib/format';
import type { Kiosk, Order } from '../../types';

interface Detail extends Order {
  kioskName?: string;
  documents: { id: string; name: string; pages: number; kind: string; deleted: boolean }[];
  filesAvailable: boolean;
}

/** Pop-up "Detail transaksi #PR-xxxx" dengan aksi Cetak Ulang & Kirim ulang struk. */
export function TransactionDetailModal({ orderId, onClose, onChanged }: { orderId: string | null; onClose: () => void; onChanged?: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [kiosks, setKiosks] = useState<Kiosk[]>([]);
  const [target, setTarget] = useState<number | ''>('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const dialog = useDialog();

  useEffect(() => {
    if (!orderId) return setD(null);
    api.get<Detail>(`/admin/transactions/${orderId}`).then((x) => {
      setD(x);
      setTarget(x.kiosk?.id ?? '');
    });
    api.get<Kiosk[]>('/admin/kiosks').then(setKiosks).catch(() => {});
  }, [orderId]);

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast(ok);
      onChanged?.();
      if (orderId) setD(await api.get<Detail>(`/admin/transactions/${orderId}`));
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const paid = d && ['paid', 'printing', 'printed', 'print_paused', 'print_failed'].includes(d.status);
  const formula = d
    ? [d.bwPages ? `${d.bwPages} × ${rupiah(d.priceBw)} (B/W)` : null, d.colorPages ? `${d.colorPages} × ${rupiah(d.priceColor)} (Warna)` : null].filter(Boolean).join(' + ')
    : '';

  return (
    <Modal
      open={!!orderId}
      onClose={onClose}
      title={`Detail transaksi #${orderId ?? ''}`}
      sub={
        d && (
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={d.status} label={d.statusLabel} />
            {d.failureReason && <span className="text-red-600">{d.failureReason}</span>}
          </span>
        )
      }
    >
      {!d ? (
        <p className="text-sm text-muted">Memuat…</p>
      ) : (
        <div className="space-y-4 text-sm">
          <Info label="Pelanggan" value={`${formatPhone(d.phone)} · ${d.kioskName ?? '-'}`} />
          <Info label="Waktu" value={`${dateTime(d.createdAt)}${d.paidAt ? ` · dibayar ${dateTime(d.paidAt)}` : ''}${d.printedAt ? ` · tercetak ${dateTime(d.printedAt)}` : ''}`} />
          <Info
            label="Dokumen"
            value={
              d.documents.length
                ? d.documents.map((x) => `${x.name} · ${x.pages} hal${x.deleted ? ' (dihapus)' : ''}`).join(', ')
                : `${d.fileNames} · ${d.totalPages} hal`
            }
          />
          <Info label="Print Job ID" value={`${d.printJobId} · tercetak ${d.pagesPrinted}/${d.totalPages} hal`} />

          <div className="rounded-2xl bg-slate-50 p-4">
            <p className="mb-2 text-[0.8125rem] font-semibold text-muted">Rincian</p>
            <Row l={formula} r={rupiah(d.subtotal)} />
            {d.discount > 0 && <Row l={`Promo ${d.promoName ?? ''}`} r={`- ${rupiah(d.discount)}`} />}
            <Row l="Biaya layanan" r={rupiah(d.serviceFee)} />
            <div className="mt-2 flex justify-between border-t border-line pt-2 text-base font-extrabold">
              <span>Total</span>
              <span>{rupiah(d.total)}</span>
            </div>
          </div>
          <Info
            label="Pembayaran"
            value={[d.paymentMethod, d.paymentChannel, d.paymentRef ? `Ref gateway ${d.paymentRef}` : null].filter(Boolean).join(' · ') || '-'}
          />

          {paid && (
            <div className="space-y-3 border-t border-line pt-4">
              <div className="flex items-end gap-3">
                <label className="flex-1">
                  <span className="mb-1.5 block text-[0.8125rem] font-semibold text-muted">Cetak di kiosk</span>
                  <Select value={target} onChange={(e) => setTarget(Number(e.target.value))}>
                    {kiosks.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.name} ({k.printerStatus})
                      </option>
                    ))}
                  </Select>
                </label>
                <Button
                  disabled={busy || !d.filesAvailable || d.status === 'printing'}
                  onClick={() =>
                    act(
                      () => api.post(`/admin/transactions/${d.id}/reprint`, { kioskId: target || undefined, fromStart: d.status === 'printed' }),
                      'Pekerjaan cetak dikirim ulang',
                    )
                  }
                >
                  <RotateCcw className="h-4 w-4" /> Cetak Ulang
                </Button>
                <Button variant="outline" disabled={busy} onClick={() => act(() => api.post(`/admin/transactions/${d.id}/resend-receipt`), 'Struk dikirim ulang via WhatsApp')}>
                  <MessageCircle className="h-4 w-4" /> Kirim ulang struk
                </Button>
              </div>
              {!d.filesAvailable && <p className="text-xs text-muted">File sudah dihapus sesuai kebijakan retensi — cetak ulang tidak tersedia. Gunakan kompensasi bila perlu.</p>}
              {(d.status === 'print_failed' || d.status === 'print_paused') && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={async () => {
                    const note = await dialog.prompt({
                      title: `Catat kompensasi #${d.id}`,
                      message: `Tagihan ${rupiah(d.total)} · tercetak ${d.pagesPrinted}/${d.totalPages} halaman. Catatan tampil di detail transaksi.`,
                      confirmLabel: 'Simpan catatan',
                      input: { label: 'Catatan kompensasi / refund', placeholder: 'mis. refund Rp 5.500 via DANA', maxLength: 300 },
                    });
                    if (note) void act(() => api.post(`/admin/transactions/${d.id}/resolve`, { note }), 'Kompensasi dicatat');
                  }}
                >
                  Catat kompensasi / refund
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[0.8125rem] font-semibold text-muted">{label}</p>
      <p className="mt-0.5 font-medium">{value}</p>
    </div>
  );
}
function Row({ l, r }: { l: string; r: string }) {
  return (
    <div className="flex justify-between py-0.5">
      <span className="text-muted">{l}</span>
      <span className="font-semibold">{r}</span>
    </div>
  );
}
