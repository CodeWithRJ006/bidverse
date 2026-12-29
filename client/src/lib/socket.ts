import { io, type Socket } from 'socket.io-client';

let socketInstance: Socket | null = null;

export function getSocket(): Socket {
  if (!socketInstance) {
    socketInstance = io({
      autoConnect: true,
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 500,
      reconnectionDelayMax: 3000,
    });
  }
  return socketInstance;
}

export interface AckResult<T = Record<string, unknown>> {
  ok: boolean;
  error?: string;
  errorCode?: string;
  data?: T;
}

export function emitAck<T = Record<string, unknown>>(
  event: string,
  payload: unknown = {},
  timeoutMs = 15_000,
): Promise<AckResult<T>> {
  const socket = getSocket();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      resolve({ ok: false, error: 'Request timed out. Please try again.' });
    }, timeoutMs);

    socket.emit(event, payload, (res: AckResult<T>) => {
      clearTimeout(timer);
      resolve(res ?? { ok: false, error: 'Empty server response' });
    });
  });
}

export function newRequestId(): string {
  if (typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
