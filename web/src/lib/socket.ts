import { useEffect } from 'react';
import { io, type Socket } from 'socket.io-client';

let socket: Socket | null = null;

export function getSocket(): Socket {
  if (!socket) socket = io({ path: '/socket.io', transports: ['websocket', 'polling'] });
  return socket;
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

/** Emit "join" sekarang dan setiap kali tersambung ulang. */
export function useSocketJoin(event: string, arg: string | null | undefined) {
  useEffect(() => {
    if (!arg) return;
    const s = getSocket();
    const join = () => s.emit(event, arg);
    join();
    s.on('connect', join);
    return () => {
      s.off('connect', join);
    };
  }, [event, arg]);
}
