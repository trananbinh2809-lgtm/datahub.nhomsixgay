import type express from 'express';
import {
  REFRESH_COOKIE_NAME,
  refreshCookieOptions,
  signAuthToken,
  signRefreshToken,
  storeRefreshToken,
  verifyPassword,
  type UserRole,
} from './auth.ts';
import { queryAll, queryOne, queryRun } from './db.ts';
import { asString } from './http.ts';
import { emitNotification } from './realtime.ts';

export interface UserRow {
  id: number;
  full_name: string;
  email: string;
  password_hash: string;
  role: UserRole;
  student_code: string;
  avatar_url: string;
  is_active: number;
  must_change_password: number;
  password_is_default: number;
  created_by: number | null;
  created_at: string;
  updated_at: string;
}

export const USER_COLUMNS =
  'id, full_name, email, password_hash, role, student_code, avatar_url, is_active, must_change_password, password_is_default, created_by, created_at, updated_at';

export function publicUser(row: UserRow) {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    role: row.role,
    studentCode: row.student_code || '',
    avatarUrl: row.avatar_url || '',
    isActive: row.is_active === 1,
    mustChangePassword: row.must_change_password === 1,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function sessionUser(row: UserRow) {
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    studentCode: row.student_code || '',
    avatarUrl: row.avatar_url || '',
    mustChangePassword: row.must_change_password === 1,
  };
}

export async function issueSession(
  res: express.Response,
  user: ReturnType<typeof sessionUser>,
): Promise<string> {
  const refreshToken = signRefreshToken(user);
  await storeRefreshToken(user.id, refreshToken);
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, refreshCookieOptions());
  return signAuthToken(user);
}

export async function findUserByIdentifier(identifier: string): Promise<UserRow | undefined> {
  const key = identifier.trim().toLowerCase();
  if (!key) return undefined;
  return (await queryOne(
    `SELECT ${USER_COLUMNS} FROM users
     WHERE lower(email) = $1 OR lower(student_code) = $1
     ORDER BY CASE WHEN lower(email) = $1 THEN 0 ELSE 1 END
     LIMIT 1`,
    [key],
  )) as UserRow | undefined;
}

export interface CredentialCheck {
  ok: boolean;
  row?: UserRow;
  status?: number;
  error?: string;
}

export async function verifyCredentials(identifier: string, password: string): Promise<CredentialCheck> {
  if (!identifier.trim()) {
    return { ok: false, status: 400, error: 'Vui lòng nhập Gmail hoặc mã sinh viên.' };
  }
  if (!password) {
    return { ok: false, status: 400, error: 'Vui lòng nhập mật khẩu.' };
  }
  const row = await findUserByIdentifier(identifier);
  if (!row || !verifyPassword(password, row.password_hash)) {
    return { ok: false, status: 401, error: 'Tên đăng nhập hoặc mật khẩu không chính xác.' };
  }
  if (row.is_active !== 1) {
    return { ok: false, status: 403, error: 'Tài khoản này đang bị tạm khóa bởi Quản trị viên.' };
  }
  return { ok: true, row };
}

export function checkExpectedRole(req: express.Request, row: UserRow): string | null {
  const expected = asString(req.body?.expectedRole).toLowerCase();
  if (!expected) return null;
  if (expected === 'admin' && row.role !== 'admin') return 'Tài khoản này không phải quản trị viên.';
  if (expected === 'lecturer' && row.role !== 'lecturer') return 'Tài khoản này không phải giảng viên.';
  if (expected === 'student' && row.role !== 'leader' && row.role !== 'member') {
    return 'Tài khoản này không phải sinh viên.';
  }
  return null;
}

export async function migrateLegacyDefaultPasswords(): Promise<void> {
  const rows = (await queryAll(
    `SELECT id, email, student_code, role, password_hash, password_is_default
     FROM users
     WHERE must_change_password = 1 AND role IN ('lecturer', 'leader', 'member')`,
    [],
  )) as Array<{
    id: number;
    email: string;
    student_code: string;
    role: string;
    password_hash: string;
    password_is_default: number;
  }>;
  for (const row of rows) {
    if (row.role === 'lecturer') {
      // Giảng viên không còn mật khẩu mặc định: admin đặt mật khẩu ban đầu
      // khi tạo tài khoản, nên cờ mặc định luôn tắt.
      if (Number(row.password_is_default) !== 0) {
        await queryRun('UPDATE users SET password_is_default = 0, updated_at = now() WHERE id = $1', [row.id]);
      }
    } else {
      const isDefault = Boolean(row.student_code) && verifyPassword(row.student_code, row.password_hash);
      const flag = isDefault ? 1 : 0;
      if (Number(row.password_is_default) !== flag) {
        await queryRun('UPDATE users SET password_is_default = $1, updated_at = now() WHERE id = $2', [flag, row.id]);
      }
    }
  }
}

export async function notifyUsers(
  userIds: number[],
  type: string,
  title: string,
  body: string,
  linkView: string,
  excludeUserId?: number,
): Promise<void> {
  const ids = Array.from(new Set(userIds.filter((id) => Number.isFinite(id) && id > 0 && id !== excludeUserId)));
  for (const id of ids) {
    await queryRun(
      'INSERT INTO notifications (user_id, type, title, body, link_view) VALUES ($1,$2,$3,$4,$5)',
      [id, type, title, body, linkView],
    );
  }
  if (ids.length > 0) {
    emitNotification(ids, { type, title, body, linkView });
  }
}

export async function countRows(sql: string, params: unknown[]): Promise<number> {
  const r = (await queryOne(sql, params as never[])) as { c: number } | undefined;
  return Number(r?.c) || 0;
}

export async function auditAdmin(adminId: number, action: string, detail: string): Promise<void> {
  await queryRun('INSERT INTO admin_audit_logs (admin_id, action, detail) VALUES ($1,$2,$3)', [
    adminId,
    action,
    detail,
  ]);
}

export async function recordGroupSnapshot(groupId: number): Promise<void> {
  await queryRun(
    `INSERT INTO group_progress_snapshots (group_id, progress_percent, approved_percent, overdue_count)
     SELECT group_id, progress_percent, approved_percent, overdue_count FROM group_progress WHERE group_id = $1
     ON CONFLICT (group_id, recorded_date) DO UPDATE SET
       progress_percent = EXCLUDED.progress_percent,
       approved_percent = EXCLUDED.approved_percent,
       overdue_count = EXCLUDED.overdue_count, recorded_at = now()`,
    [groupId],
  );
}

export function normalizeDueDate(raw: unknown, fallback: string): string {
  const s = asString(raw);
  if (!s) return fallback;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) {
    return /([zZ]|[+-]\d{2}:\d{2})$/.test(s) ? s : `${s.slice(0, 16)}:00+07:00`;
  }
  return fallback;
}

export function dueInstantMs(dueDate: string): number {
  const s = (dueDate || '').trim();
  return new Date(s.length === 10 ? `${s}T23:59:59+07:00` : s).getTime();
}

export function formatDueForNotify(dueDate: string): string {
  const ms = dueInstantMs(dueDate);
  if (!Number.isFinite(ms)) return dueDate;
  const d = new Date(ms);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  if ((dueDate || '').trim().length === 10) return `${dd}/${mm}/${d.getFullYear()}`;
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} ${dd}/${mm}/${d.getFullYear()}`;
}
