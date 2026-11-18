import type { Server as HttpServer } from 'node:http';
import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';
import { config } from './config.js';
import { one, run, nowIso } from './db.js';
import type { KioskRow, SessionRow } from './types.js';

let io: Server | null = null;

export const rooms = {
  kiosk: (code: string) => `kiosk:${code}`,
  session: (id: string) => `session:${id}`,
  admin: 'admin',
};

export function initRealtime(server: HttpServer) {
  io = new Server(server, { cors: { origin: true, credentials: true }, path: '/socket.io' });

  io.on('connection', (socket) => {
    // Kiosk touchscreen bergabung dengan kode kiosk
    socket.on('kiosk:join', (code: string) => {
      const k = one<KioskRow>('SELECT * FROM kiosks WHERE code = ?', code);
      if (!k) return;
      socket.join(rooms.kiosk(code));
      run('UPDATE kiosks SET last_heartbeat = ? WHERE id = ?', nowIso(), k.id);
    });
    // HP pelanggan bergabung dengan token sesi upload
    socket.on('session:join', (token: string) => {
      const s = one<SessionRow>('SELECT * FROM sessions WHERE token = ?', token);
      if (s) socket.join(rooms.session(s.id));
    });
    // Kiosk juga mengikuti sesi aktifnya
    socket.on('session:watch', (id: string) => socket.join(rooms.session(id)));
    socket.on('session:unwatch', (id: string) => socket.leave(rooms.session(id)));
    // Dashboard admin
    socket.on('admin:join', (token: string) => {
      try {
        jwt.verify(token, config.jwtSecret);
        socket.join(rooms.admin);
      } catch {
        socket.emit('admin:unauthorized');
      }
    });
  });
  return io;
}

export function emitTo(room: string, event: string, payload: unknown) {
  io?.to(room).emit(event, payload);
}
