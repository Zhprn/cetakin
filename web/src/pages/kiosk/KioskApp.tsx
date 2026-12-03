import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, ApiError, kioskKey, kioskSession } from '../../lib/api';
import { getSocket, useSocketEvent, useSocketJoin } from '../../lib/socket';
import type { Kiosk, KioskInfo, Order, PrintProgress, Session } from '../../types';
import { PayScreen } from './PayScreen';
import { PhoneScreen } from './PhoneScreen';
import { PrintScreen } from './PrintScreen';
import { initialPages, SelectScreen, type PageItem } from './SelectScreen';
import { KioskHeader, KioskStage, KioskToast, Spinner } from './ui';
import { UploadScreen } from './UploadScreen';
import { WelcomeScreen } from './WelcomeScreen';
import { PairScreen } from './PairScreen';

type Step = 'welcome' | 'phone' | 'upload' | 'select' | 'pay' | 'print';
const STEP_INDEX: Record<Step, number> = { welcome: -1, phone: 0, upload: 1, select: 2, pay: 3, print: 4 };
/** Kembali ke layar awal bila tidak ada sentuhan (detik) */
const IDLE_TIMEOUT: Partial<Record<Step, number>> = { phone: 90, select: 240 };

export default function KioskApp() {
  // Tanpa kode di URL (halaman root) = kiosk utama dari KIOSK_CODE di server
  const { code = 'default' } = useParams();
  // Kunci perangkat: dari link pemasangan (#key=...) sekali, lalu disimpan di browser kiosk
  const [key, setKey] = useState<string | null>(() => {
    const fromHash = new URLSearchParams(window.location.hash.slice(1)).get('key');
    if (fromHash) {
      kioskKey.set(code, fromHash);
      window.history.replaceState(null, '', window.location.pathname);
    }
    return kioskKey.use(code);
  });
  // Layar pemasangan hanya muncul bila server mewajibkan kunci perangkat (KIOSK_REQUIRE_KEY=true)
  const [needsPairing, setNeedsPairing] = useState(false);
  const [info, setInfo] = useState<KioskInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [step, setStep] = useState<Step>('welcome');
  const [session, setSession] = useState<Session | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [pages, setPages] = useState<PageItem[]>([]);
  const [printed, setPrinted] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const stepRef = useRef(step);
  stepRef.current = step;

  const loadInfo = useCallback(() => {
    api
      .get<KioskInfo>(`/kiosks/${code}`)
      .then((d) => {
        setInfo(d);
        setLoadError(null);
        setNeedsPairing(false);
      })
      .catch((e: ApiError) => {
        if (e.status === 401) setNeedsPairing(true);
        else setLoadError(e.message);
      });
  }, [code]);

  const pair = (k: string) => {
    kioskKey.set(code, k.trim());
    setKey(k.trim());
    setNeedsPairing(false);
    setLoadError(null);
  };
  useEffect(loadInfo, [key, loadInfo]);
  // Link pemasangan dibuka di tab yang sudah menampilkan kiosk (hanya #key yang berubah)
  useEffect(() => {
    const onHash = () => {
      const k = new URLSearchParams(window.location.hash.slice(1)).get('key');
      if (!k) return;
      window.history.replaceState(null, '', window.location.pathname);
      pair(k);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useSocketEvent('kiosk:unauthorized', () => setNeedsPairing(true));

  useEffect(() => {
    const t = setInterval(loadInfo, 60_000); // tarif bisa berubah
    const hb = setInterval(() => api.post(`/kiosks/${code}/heartbeat`).catch(() => {}), 30_000);
    return () => {
      clearInterval(t);
      clearInterval(hb);
    };
  }, [code, loadInfo]);

  // Server belum siap (mis. baru dinyalakan): coba lagi tiap 3 detik
  useEffect(() => {
    if (!loadError || needsPairing) return;
    const t = setTimeout(loadInfo, 3000);
    return () => clearTimeout(t);
  }, [loadError, loadInfo, needsPairing]);

  // ------------------------------------------------------------- realtime
  useSocketJoin('kiosk:join', needsPairing ? null : { code, key: key ?? '' });
  useEffect(() => {
    kioskSession.id = session?.id ?? null;
  }, [session?.id]);
  useEffect(() => {
    if (!session) return;
    const s = getSocket();
    const watch = () => s.emit('session:watch', session.id);
    watch();
    s.on('connect', watch);
    return () => {
      s.off('connect', watch);
      s.emit('session:unwatch', session.id);
    };
  }, [session?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useSocketEvent<Kiosk>('kiosk:updated', (k) => setInfo((i) => (i ? { ...i, kiosk: k } : i)));
  useSocketEvent<Session>(
    'session:updated',
    (s) => {
      if (s.id !== session?.id) return;
      setSession(s);
      if (stepRef.current === 'select') setPages((p) => initialPages(s.documents, p, info!));
    },
    [session?.id, info],
  );
  useSocketEvent<Session>(
    'session:submitted',
    (s) => {
      if (s.id !== session?.id || !info) return;
      setSession(s);
      setPages((p) => initialPages(s.documents, p, info));
      if (['upload', 'select'].includes(stepRef.current)) setStep('select');
    },
    [session?.id, info],
  );
  useSocketEvent<Order>(
    'order:updated',
    (o) => {
      if (!order || o.id !== order.id) return;
      setOrder(o);
      if (['paid', 'printing', 'printed', 'print_failed', 'print_paused'].includes(o.status)) {
        setPrinted(o.pagesPrinted);
        setStep('print');
      }
    },
    [order?.id],
  );
  useSocketEvent<PrintProgress>('print:progress', (p) => p.orderId === order?.id && setPrinted(p.printed), [order?.id]);

  // ------------------------------------------------------------- aksi
  const reset = useCallback(
    (cancel = true) => {
      if (cancel && session && !['print'].includes(stepRef.current)) api.post(`/sessions/${session.id}/cancel`).catch(() => {});
      setSession(null);
      setOrder(null);
      setPages([]);
      setPrinted(0);
      setError(null);
      setBusy(false);
      setStep('welcome');
      loadInfo();
    },
    [session, loadInfo],
  );

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : 'Terjadi kesalahan. Coba lagi.';
      if (stepRef.current === 'phone') setError(msg);
      else setToast(msg);
    } finally {
      setBusy(false);
    }
  };

  const startSession = (phone: string) =>
    run(async () => {
      const s = await api.post<Session>(`/kiosks/${code}/sessions`, { phone });
      setSession(s);
      setStep('upload');
    });

  const backToUpload = () =>
    run(async () => {
      const s = await api.post<Session>(`/sessions/${session!.id}/reopen`);
      setSession(s);
      setStep('upload');
    });

  const createOrder = () =>
    run(async () => {
      const o = await api.post<Order>(`/sessions/${session!.id}/order`, {
        selection: pages.map(({ docId, page, mode }) => ({ docId, page, mode })),
      });
      setOrder(o);
      setStep('pay');
    });

  const cancelOrder = () =>
    run(async () => {
      await api.post(`/orders/${order!.id}/cancel`);
      setOrder(null);
      setStep('select');
    });

  // Sinkronkan status order bila socket sempat terputus
  useEffect(() => {
    if (step !== 'pay' || !order) return;
    const t = setInterval(() => {
      api
        .get<Order>(`/orders/${order.id}`)
        .then((o) => {
          setOrder(o);
          if (o.status !== 'pending_payment' && o.status !== 'expired' && o.status !== 'cancelled') {
            setPrinted(o.pagesPrinted);
            setStep('print');
          }
        })
        .catch(() => {});
    }, 5000);
    return () => clearInterval(t);
  }, [step, order?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Perbarui masa berlaku QR upload (token sama, jadi HP yang sudah scan tetap tersambung)
  const sessionId = session?.id;
  const refreshQr = useCallback(() => {
    if (!sessionId) return;
    api.post<Session>(`/sessions/${sessionId}/extend`).then(setSession).catch(() => reset());
  }, [sessionId, reset]);

  // Sesi upload kedaluwarsa di server (mis. jam kiosk terlambat): di layar QR langsung diperbarui
  useSocketEvent(
    'session:expired',
    () => {
      if (stepRef.current === 'upload') refreshQr();
      else if (stepRef.current === 'select') reset(false);
    },
    [reset, refreshQr],
  );

  // QR upload berlaku 5 menit (UPLOAD_SESSION_TTL): diperbarui 15 detik sebelum habis, agar scan di detik terakhir
  // tidak kena "Sesi sudah berakhir". QRIS (PAYMENT_TTL) habis → kembali ke layar awal.
  const deadline = step === 'upload' ? session?.expiresAt : step === 'pay' ? order?.expiresAt : null;
  useEffect(() => {
    if (!deadline) return;
    if (step === 'pay' && order?.status === 'expired') return reset();
    const upload = step === 'upload';
    const ms = new Date(deadline).getTime() - Date.now() - (upload ? 15_000 : 0);
    const t = setTimeout(upload ? refreshQr : () => reset(), Math.max(0, ms));
    return () => clearTimeout(t);
  }, [deadline, step, order?.status, reset, refreshQr]);

  // Idle timeout
  useEffect(() => {
    const limit = IDLE_TIMEOUT[step];
    if (!limit) return;
    let t = setTimeout(() => reset(), limit * 1000);
    const bump = () => {
      clearTimeout(t);
      t = setTimeout(() => reset(), limit * 1000);
    };
    window.addEventListener('pointerdown', bump);
    return () => {
      clearTimeout(t);
      window.removeEventListener('pointerdown', bump);
    };
  }, [step, reset]);

  // ------------------------------------------------------------- render
  if (needsPairing) {
    return (
      <KioskStage>
        <PairScreen code={code} hadKey={!!key} onPair={pair} />
      </KioskStage>
    );
  }
  if (!info) {
    return (
      <KioskStage>
        <div className="flex h-full flex-col items-center justify-center gap-4 text-[22px] text-muted">
          {loadError ? (
            <>
              <p className="font-bold text-ink">Kiosk "{code}" tidak dapat dimuat</p>
              <p>{loadError}</p>
            </>
          ) : (
            <Spinner className="h-10 w-10 text-brand-600" />
          )}
        </div>
      </KioskStage>
    );
  }

  if (step === 'welcome') {
    return (
      <KioskStage>
        <WelcomeScreen info={info} onStart={() => setStep('phone')} />
      </KioskStage>
    );
  }

  return (
    <KioskStage>
      <div className="h-full w-full bg-paper text-ink">
        <KioskHeader step={STEP_INDEX[step]} />
        {step === 'phone' && <PhoneScreen busy={busy} error={error} onCancel={() => reset(false)} onSubmit={startSession} />}
        {step === 'upload' && session && <UploadScreen session={session} onCancel={() => reset()} />}
        {step === 'select' && session && (
          <SelectScreen info={info} session={session} pages={pages} setPages={setPages} busy={busy} onBack={backToUpload} onSubmit={createOrder} />
        )}
        {step === 'pay' && order && <PayScreen order={order} busy={busy} nmid={info.qrisNmid} onCancel={cancelOrder} />}
        {step === 'print' && order && <PrintScreen order={order} printed={printed} onDone={() => reset(false)} />}
        <KioskToast message={toast} onClose={() => setToast(null)} />
      </div>
    </KioskStage>
  );
}
