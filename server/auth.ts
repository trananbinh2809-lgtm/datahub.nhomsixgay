import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { queryAll, queryOne, queryRun } from './db.ts';

// JWT_SECRET bắt buộc đặt trong .env (xem .env.example). Không tự sinh ngẫu nhiên:
// restart máy chủ sẽ làm mất hết phiên đăng nhập và không chạy được nhiều máy chủ.
const JWT_SECRET = (process.env.JWT_SECRET || '').trim();
if (JWT_SECRET.length < 32) {
  throw new Error(
    'Thiếu JWT_SECRET: hãy tạo file .env từ .env.example và đặt JWT_SECRET là chuỗi ngẫu nhiên dài ít nhất 32 ký tự.',
  );
}
// Refresh token ký bằng khóa riêng: REFRESH_SECRET nếu có, không thì suy ra từ JWT_SECRET + hậu tố.
const REFRESH_SECRET = (process.env.REFRESH_SECRET || '').trim() || `${JWT_SECRET}:refresh`;
export const REFRESH_COOKIE_NAME = 'datahub_refresh';
export const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type UserRole = 'admin' | 'leader' | 'member' | 'lecturer';

export interface AuthUser {
  id: number;
  email: string;
  fullName: string;
  role: UserRole;
  studentCode: string;
  avatarUrl: string;
  mustChangePassword: boolean;
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const actualBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function signAuthToken(user: AuthUser): string {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
    },
    JWT_SECRET,
    { expiresIn: '15m', algorithm: 'HS256' },
  );
}

export function signRefreshToken(user: AuthUser): string {
  return jwt.sign({ sub: user.id, type: 'refresh' }, REFRESH_SECRET, {
    expiresIn: '7d',
    algorithm: 'HS256',
    jwtid: crypto.randomBytes(16).toString('hex'),
  });
}

export function hashRefreshToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export async function storeRefreshToken(userId: number, token: string): Promise<void> {
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS).toISOString();
  await queryRun('INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)', [userId, hashRefreshToken(token), expiresAt]);
}

export async function verifyRefreshToken(token: string): Promise<AuthUser | null> {
  try {
    const decoded = jwt.verify(token, REFRESH_SECRET) as { sub?: number | string; type?: string };
    if (decoded.type !== 'refresh') return null;
    const userId = Number(decoded.sub);
    if (!Number.isFinite(userId)) return null;
    const row = await queryOne(`SELECT id FROM refresh_tokens
         WHERE user_id = $1 AND token_hash = $2 AND revoked_at IS NULL AND expires_at > now()`, [userId, hashRefreshToken(token)]);
    if (!row) return null;
    const user = await getActiveUserById(userId);
    // Tài khoản còn mật khẩu mặc định không được cấp phiên qua refresh token cũ.
    if (!user || user.mustChangePassword) return null;
    return user;
  } catch {
    return null;
  }
}

export async function revokeRefreshToken(token: string): Promise<void> {
  await queryRun("UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL", [hashRefreshToken(token)]);
}

export function refreshCookieOptions(): {
  httpOnly: boolean;
  sameSite: 'lax';
  secure: boolean;
  path: string;
  maxAge: number;
} {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/api/auth',
    maxAge: REFRESH_TOKEN_TTL_MS,
  };
}

export function readRefreshCookie(cookieHeader: string | undefined): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === REFRESH_COOKIE_NAME) return decodeURIComponent(rest.join('='));
  }
  return null;
}

async function getActiveUserById(userId: number): Promise<AuthUser | null> {
  const row = await queryOne(`SELECT id, email, full_name, role, student_code, avatar_url, is_active, must_change_password
       FROM users WHERE id = $1`, [userId]) as
    | {
        id: number;
        email: string;
        full_name: string;
        role: UserRole;
        student_code: string;
        avatar_url: string;
        is_active: number;
        must_change_password: number;
      }
    | undefined;
  if (!row || row.is_active !== 1) return null;
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    studentCode: row.student_code,
    avatarUrl: row.avatar_url,
    mustChangePassword: row.must_change_password === 1,
  };
}

export async function verifyAuthToken(token: string): Promise<AuthUser | null> {
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as { sub?: number | string };
    const userId = Number(decoded.sub);
    if (!Number.isFinite(userId)) return null;
    return await getActiveUserById(userId);
  } catch {
    return null;
  }
}

export async function authenticate(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Vui lòng đăng nhập để tiếp tục.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  let user: AuthUser | null;
  try {
    user = await verifyAuthToken(token);
  } catch (err) {
    next(err);
    return;
  }
  if (!user) {
    res.status(401).json({ error: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' });
    return;
  }
  if (user.mustChangePassword) {
    res.status(403).json({
      error: 'Bạn phải đổi mật khẩu lần đầu trước khi sử dụng hệ thống.',
      mustChangePassword: true,
    });
    return;
  }
  req.user = user;
  next();
}

export function requireRole(...roles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Chưa xác thực.' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: 'Bạn không có quyền thực hiện thao tác này.' });
      return;
    }
    next();
  };
}

export async function canAccessGroup(user: AuthUser, groupId: number): Promise<boolean> {
  // Admin chỉ quản lý khoa/khóa/tài khoản/phân công giảng viên, không vào nhóm/dự án/tài liệu.
  if (user.role === 'admin') return false;
  const row = await queryOne('SELECT id FROM group_members WHERE group_id = $1 AND user_id = $2', [groupId, user.id]);
  if (row) return true;
  // Giảng viên chỉ xem được nhóm thuộc lớp học phần do chính mình phụ trách
  // (quyền theo phân công từng lớp, không cố định theo người).
  if (user.role === 'lecturer') {
    const classRow = await queryOne(
      `SELECT g.id FROM groups g
       JOIN classes c ON c.id = g.class_id
       WHERE g.id = $1 AND c.lecturer_id = $2`,
      [groupId, user.id],
    );
    return Boolean(classRow);
  }
  return false;
}

export async function getGroupMemberRole(userId: number, groupId: number): Promise<string | null> {
  const row = await queryOne('SELECT group_role FROM group_members WHERE group_id = $1 AND user_id = $2', [groupId, userId]) as { group_role: string } | undefined;
  return row ? row.group_role : null;
}

export async function canLeadGroup(user: AuthUser, groupId: number): Promise<boolean> {
  if (user.role === 'admin') return false;
  if (user.role === 'lecturer') return false;
  // Chỉ trưởng nhóm của chính nhóm này (không phải mọi tài khoản role leader).
  const memberRole = await getGroupMemberRole(user.id, groupId);
  return memberRole === 'leader';
}

export async function canContributeToGroup(user: AuthUser, groupId: number): Promise<boolean> {
  if (user.role === 'admin') return false;
  if (user.role === 'lecturer') {
    // Giảng viên đăng tài liệu cho nhóm thuộc lớp mình phụ trách.
    const own = await queryOne(
      'SELECT g.id FROM groups g JOIN classes c ON c.id = g.class_id WHERE g.id = $1 AND c.lecturer_id = $2',
      [groupId, user.id],
    );
    return Boolean(own);
  }
  const memberRole = await getGroupMemberRole(user.id, groupId);
  return memberRole === 'leader' || memberRole === 'member';
}

export async function getAccessibleGroupIds(user: AuthUser): Promise<number[]> {
  if (user.role === 'admin') return [];
  const rows = await queryAll('SELECT group_id FROM group_members WHERE user_id = $1', [user.id]) as Array<{ group_id: number }>;
  const ids = new Set(rows.map((r) => r.group_id));
  if (user.role === 'lecturer') {
    const classGroups = await queryAll(
      `SELECT g.id FROM groups g JOIN classes c ON c.id = g.class_id WHERE c.lecturer_id = $1`,
      [user.id],
    ) as Array<{ id: number }>;
    for (const r of classGroups) ids.add(r.id);
  }
  return Array.from(ids);
}
