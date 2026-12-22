import type { Server as HttpServer } from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import { getAccessibleGroupIds, verifyAuthToken, type AuthUser } from './auth.ts';
import { queryAll } from './db.ts';
import { placeholders } from './http.ts';

let io: SocketIOServer | null = null;

export function attachRealtime(httpServer: HttpServer): SocketIOServer {
  io = new SocketIOServer(httpServer, { cors: { origin: false } });
  io.use(async (socket, next) => {
    try {
      const token = typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : '';
      const user = token ? await verifyAuthToken(token) : null;
      if (!user || user.mustChangePassword) {
        next(new Error('unauthorized'));
        return;
      }
      socket.data.user = user;
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });
  io.on('connection', (socket) => {
    const user = socket.data.user as { id: number; role: string };
    socket.join(`user:${user.id}`);
    if (user.role === 'admin') {
      socket.join('role:admin');
    }
  });
  return io;
}

export async function closeRealtime(): Promise<void> {
  if (!io) return;
  const instance = io;
  io = null;
  await new Promise<void>((resolve) => instance.close(() => resolve()));
}

export function emitToUsers(userIds: Iterable<number>, event: string, payload: unknown): void {
  if (!io) return;
  const unique = new Set<number>();
  for (const id of userIds) {
    if (Number.isFinite(id) && id > 0) unique.add(id);
  }
  for (const id of unique) {
    io.to(`user:${id}`).emit(event, payload);
  }
}

export function emitAdminsChanged(scope: string): void {
  if (!io) return;
  io.to('role:admin').emit('data:changed', { scope, at: Date.now() });
}

/**
 * Phát sự kiện data:changed chỉ tới người dùng liên quan phạm vi của người thao tác,
 * thay vì broadcast io.emit toàn hệ thống.
 */
export async function emitActorScopeChanged(user: AuthUser | undefined, scope: string): Promise<void> {
  if (!io || !user) return;
  if (user.role === 'admin') {
    emitAdminsChanged(scope);
    return;
  }
  const groupIds = await getAccessibleGroupIds(user).catch(() => [] as number[]);
  const recipients = new Set<number>([user.id]);
  if (groupIds.length > 0) {
    const rows = (await queryAll(
      `SELECT user_id FROM group_members WHERE group_id IN (${placeholders(groupIds.length, 1)})
       UNION
       SELECT c.lecturer_id AS user_id FROM groups g JOIN classes c ON c.id = g.class_id
       WHERE g.id IN (${placeholders(groupIds.length, 1)})`,
      [...groupIds],
    ).catch(() => [])) as Array<{ user_id: number }>;
    for (const r of rows) recipients.add(r.user_id);
  }
  if (user.role === 'lecturer') {
    const classUsers = (await queryAll(
      `SELECT cm.user_id FROM class_members cm JOIN classes c ON c.id = cm.class_id WHERE c.lecturer_id = $1`,
      [user.id],
    ).catch(() => [])) as Array<{ user_id: number }>;
    for (const r of classUsers) recipients.add(r.user_id);
  }
  emitToUsers(recipients, 'data:changed', { scope, at: Date.now() });
}

export function emitMessage(message: unknown, recipientIds: number[]): void {
  emitToUsers(recipientIds, 'message:new', message);
}

export function emitNotification(recipientIds: number[], payload: unknown): void {
  emitToUsers(recipientIds, 'notification:new', payload);
}
