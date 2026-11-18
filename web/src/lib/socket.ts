import { useEffect } from 'react';
import { io, type Socket } from 'socket.io-client';

let socket: Socket | null = null;

export function getSocket(): Socket {
  if (!socket) socket = io({ path: '/socket.io', transports: ['websocket', 'polling'], withCredentials: true });
  return socket;
}

/** Putus & buat ulang koneksi (mis. setelah logout/login agar cookie sesi terbaru dipakai). */
export function resetSocket() {
  socket?.disconnect();
  socket = null;
}

/** Berlangganan event Socket.IO selama komponen terpasang. */
export function useSocketEvent<T>(event: string, handler: (payload: T) => void, deps: unknown[] = []) {
  useEffect(() => {
    const s = getSocket();
    s.on(event, handler);
    return () => {
      s.off(event, handler);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event, ...deps]);
}

/** Emit "join" sekarang dan setiap kali tersambung ulang. payload null = belum siap. */
export function useSocketJoin(event: string, payload: unknown) {
  const arg = payload === null || payload === undefined ? null : JSON.stringify(payload);
  useEffect(() => {
    if (arg === null) return;
    const s = getSocket();
    const join = () => s.emit(event, JSON.parse(arg));
    join();
    s.on('connect', join);
    return () => {
      s.off('connect', join);
    };
  }, [event, arg]);
}
