import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { config } from './config.js';
import { one, run, nowIso } from './db.js';
import { kioskAllowed, resolveKioskCode } from './lib/security.js';
import { verifyAdminToken } from './middleware/auth.js';
import type { KioskRow, SessionRow } from './types.js';

let io: Server | null = null;

export const rooms = {
  kiosk: (code: string) => `kiosk:${code}`,
  session: (id: string) => `session:${id}`,
  admin: 'admin',
};

function cookieValue(header: string | undefined, name: string) {
  const m = header?.split(';').map((c) => c.trim()).find((c) => c.startsWith(name + '='));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : undefined;
}

export function initRealtime(server: HttpServer) {
  io = new Server(server, {
    path: '/socket.io',
    cors: { origin: config.corsOrigins, credentials: true },
    maxHttpBufferSize: 1e4, // klien hanya mengirim pesan join kecil
    serveClient: false,
  });

  io.on('connection', (socket) => {
    const str = (v: unknown, max = 200) => (typeof v === 'string' && v.length <= max ? v : null);

    // Layar kiosk: wajib kunci perangkat
    socket.on('kiosk:join', async (payload: { code?: unknown; key?: unknown }) => {
      const raw = str(payload?.code, 30);
      const key = str(payload?.key) ?? undefined;
      if (!raw) return;
      const code = resolveKioskCode(raw);
      const k = await one<KioskRow>('SELECT * FROM kiosks WHERE code = ?', code).catch(() => undefined);
      if (!k || !kioskAllowed(k, key)) return socket.emit('kiosk:unauthorized');
      socket.data.kioskId = k.id;
      socket.join(rooms.kiosk(code));
      await run('UPDATE kiosks SET last_heartbeat = ? WHERE id = ?', nowIso(), k.id).catch(() => {});
    });
    // Kiosk mengikuti sesi miliknya sendiri
    socket.on('session:watch', async (id: unknown) => {
      const sid = str(id, 36);
      if (!sid || !socket.data.kioskId || !/^[0-9a-f-]{36}$/i.test(sid)) return;
      const s = await one<SessionRow>('SELECT * FROM sessions WHERE id = ?', sid).catch(() => undefined);
      if (s && s.kiosk_id === socket.data.kioskId) socket.join(rooms.session(s.id));
    });
    socket.on('session:unwatch', (id: unknown) => {
      const sid = str(id, 36);
      if (sid) socket.leave(rooms.session(sid));
    });
    // HP pelanggan: token sesi rahasia dari QR
    socket.on('session:join', async (token: unknown) => {
      const t = str(token, 100);
      if (!t) return;
      const s = await one<SessionRow>('SELECT * FROM sessions WHERE token = ?', t).catch(() => undefined);
      if (s) socket.join(rooms.session(s.id));
    });
    // Dashboard admin: autentikasi dari cookie httpOnly
    socket.on('admin:join', async () => {
      const token = cookieValue(socket.handshake.headers.cookie, config.cookieName);
      const user = token ? await verifyAdminToken(token).catch(() => null) : null;
      if (user && !user.mustChangePassword) socket.join(rooms.admin);
      else socket.emit('admin:unauthorized');
    });
  });
  return io;
}

export function emitTo(room: string, event: string, payload: unknown) {
  io?.to(room).emit(event, payload);
}
