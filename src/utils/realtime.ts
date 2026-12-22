import { useEffect, useRef } from 'react';
import { io, type Socket } from 'socket.io-client';
import { AUTH_TOKEN_CHANGED_EVENT, getAuthToken, refreshSession } from '../api/client.ts';

// Kênh realtime dùng chung cho toàn ứng dụng: một kết nối Socket.IO duy nhất,
// máy chủ phát 'data:changed' theo phạm vi sau thao tác ghi.
export const DATA_CHANGED_EVENT = 'datahub:data-changed';
export const MESSAGE_NEW_EVENT = 'datahub:message-new';
export const NOTIFICATION_NEW_EVENT = 'datahub:notification-new';
export const SOCKET_RECONNECTED_EVENT = 'datahub:socket-reconnected';
export const SOCKET_STATUS_EVENT = 'datahub:socket-status';

let socket: Socket | null = null;
let refreshing = false;
let hasConnectedOnce = false;
let tokenListenerBound = false;

function emitSocketStatus(connected: boolean): void {
  window.dispatchEvent(new CustomEvent(SOCKET_STATUS_EVENT, { detail: { connected } }));
}

export function isRealtimeConnected(): boolean {
  return Boolean(socket?.connected);
}

export function connectRealtime(): void {
  if (!tokenListenerBound) {
    tokenListenerBound = true;
    window.addEventListener(AUTH_TOKEN_CHANGED_EVENT, () => {
      if (socket) {
        socket.auth = { token: getAuthToken() || '' };
      }
    });
  }
  if (socket) {
    socket.auth = { token: getAuthToken() || '' };
    if (!socket.connected) {
      socket.connect();
    }
    return;
  }
  hasConnectedOnce = false;
  socket = io({
    auth: { token: getAuthToken() || '' },
    reconnection: true,
    reconnectionDelay: 500,
    reconnectionDelayMax: 5000,
  });
  socket.on('connect', () => {
    emitSocketStatus(true);
    if (hasConnectedOnce) {
      window.dispatchEvent(new CustomEvent(SOCKET_RECONNECTED_EVENT));
    }
    hasConnectedOnce = true;
  });
  socket.on('disconnect', () => {
    emitSocketStatus(false);
  });
  socket.on('data:changed', (payload: { scope?: string }) => {
    window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: payload }));
  });
  socket.on('message:new', (message: unknown) => {
    window.dispatchEvent(new CustomEvent(MESSAGE_NEW_EVENT, { detail: message }));
  });
  socket.on('notification:new', (notification: unknown) => {
    window.dispatchEvent(new CustomEvent(NOTIFICATION_NEW_EVENT, { detail: notification }));
  });
  // Access token hết hạn (15 phút) làm handshake bị từ chối: đổi refresh
  // cookie lấy token mới rồi kết nối lại ngay, không mất realtime.
  socket.on('connect_error', async () => {
    emitSocketStatus(false);
    if (refreshing || !socket) return;
    refreshing = true;
    try {
      if (await refreshSession()) {
        socket.auth = { token: getAuthToken() || '' };
        socket.connect();
      }
    } finally {
      refreshing = false;
    }
  });
}

export function disconnectRealtime(): void {
  hasConnectedOnce = false;
  socket?.disconnect();
  socket = null;
  emitSocketStatus(false);
}

// Gọi callback (đã gộp các sự kiện dồn dập trong 150ms) mỗi khi máy chủ báo
// dữ liệu thay đổi, để màn hình tự tải lại phần liên quan.
export function useDataChanged(callback: () => void): void {
  const ref = useRef(callback);
  ref.current = callback;
  useEffect(() => {
    let timer: number | undefined;
    const handler = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => ref.current(), 150);
    };
    window.addEventListener(DATA_CHANGED_EVENT, handler);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(DATA_CHANGED_EVENT, handler);
    };
  }, []);
}
