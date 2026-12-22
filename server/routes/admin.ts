import type express from 'express';
import { authenticate, requireRole, type AuthedRequest, type UserRole } from '../auth.ts';
import { getSystemSettings, logActivity, queryAll, queryOne, queryRun } from '../db.ts';
import { asyncHandler } from '../http.ts';
import { smtpStatus, verifySmtp } from '../mail.ts';
import { auditAdmin } from '../shared.ts';
import { googleConfigured } from './scores.ts';

export function registerAdminRoutes(app: express.Express): void {
app.get('/api/admin/console', authenticate, requireRole('admin'), asyncHandler(async (_req, res) => {
  const users = await queryAll(`SELECT id, full_name, email, role, student_code, avatar_url, is_active, created_at
       FROM users ORDER BY id ASC`, []);
  res.json({ users });
}));

app.patch('/api/admin/users/:userId', authenticate, requireRole('admin'), asyncHandler(async (req: AuthedRequest, res) => {
  const admin = req.user!;
  const targetId = Number(req.params.userId);
  const role = req.body?.role;
  const isActive = req.body?.isActive;

  const existing = await queryOne('SELECT id, full_name, role, is_active FROM users WHERE id = $1', [targetId]) as
    | { id: number; full_name: string; role: UserRole; is_active: number }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Không tìm thấy người dùng.' });
    return;
  }

  const nextRole: UserRole =
    role && ['admin', 'leader', 'member', 'lecturer'].includes(role) ? role : existing.role;
  const nextActive = typeof isActive === 'boolean' ? (isActive ? 1 : 0) : existing.is_active;

  if (targetId === admin.id && (nextRole !== 'admin' || nextActive === 0)) {
    res.status(400).json({ error: 'Không thể tự hạ quyền hoặc khóa chính tài khoản quản trị đang đăng nhập.' });
    return;
  }

  await queryRun('UPDATE users SET role = $1, is_active = $2 WHERE id = $3', [nextRole, nextActive, targetId]);

  await logActivity({
    userId: admin.id,
    activityType: 'update_settings',
    description: `Quản trị viên cập nhật quyền (${nextRole}) / trạng thái cho ${existing.full_name}`,
    targetType: 'user',
    targetId,
    targetLabel: existing.full_name,
  });

  res.json({ ok: true });
}));

app.patch('/api/admin/settings', authenticate, requireRole('admin'), asyncHandler(async (req: AuthedRequest, res) => {
  const admin = req.user!;
  const maxFileSizeMb = Number(req.body?.maxFileSizeMb);
  const allowedExtensionsRaw = typeof req.body?.allowedExtensions === 'string' ? req.body.allowedExtensions : '';

  if (!Number.isFinite(maxFileSizeMb) || maxFileSizeMb < 1 || maxFileSizeMb > 200) {
    res.status(400).json({ error: 'Giới hạn dung lượng phải nằm trong khoảng 1 đến 200 MB.' });
    return;
  }

  const cleanExts = allowedExtensionsRaw
    .split(',')
    .map((s: string) => s.trim().toLowerCase().replace(/^\./, ''))
    .filter((s: string) => /^[a-z0-9]{1,10}$/.test(s));

  if (cleanExts.length === 0) {
    res.status(400).json({ error: 'Cần cấu hình ít nhất một phần mở rộng hợp lệ.' });
    return;
  }

  const upsert = 'INSERT INTO system_settings (key, value) VALUES ($1, $2) ON CONFLICT(key) DO UPDATE SET value = excluded.value';
  await queryRun(upsert, ['max_file_size_mb', String(Math.round(maxFileSizeMb))]);
  await queryRun(upsert, ['allowed_extensions', Array.from(new Set(cleanExts)).join(',')]);

  await logActivity({
    userId: admin.id,
    activityType: 'update_settings',
    description: `Cập nhật cấu hình lưu trữ: tối đa ${Math.round(maxFileSizeMb)} MB`,
    targetType: 'settings',
    targetLabel: 'upload_policy',
  });

  res.json(await getSystemSettings());
}));



app.get('/api/admin/audit', authenticate, requireRole('admin'), asyncHandler(async (_req: AuthedRequest, res) => {
  const logs = await queryAll(
    `SELECT a.*, u.full_name AS admin_name FROM admin_audit_logs a
     LEFT JOIN users u ON u.id = a.admin_id ORDER BY a.id DESC LIMIT 200`,
    [],
  ) as Array<Record<string, unknown>>;
  const visibleLogs = logs.filter((log) =>
    !/file|document|upload|tài liệu|tệp/i.test(`${String(log.action ?? '')} ${String(log.detail ?? '')}`));
  res.json({ logs: visibleLogs, activities: [] });
}));

app.get('/api/admin/stats', authenticate, requireRole('admin'), asyncHandler(async (_req: AuthedRequest, res) => {
  const counts = await queryOne(
    `SELECT
       (SELECT COUNT(*) FROM faculties) AS faculties,
       (SELECT COUNT(*) FROM courses) AS courses,
       (SELECT COUNT(*) FROM users WHERE role = 'lecturer') AS lecturers,
       (SELECT COUNT(*) FROM users WHERE role IN ('leader','member')) AS students`,
    [],
  ) as Record<string, unknown>;
  res.json({ stats: counts, smtp: smtpStatus(), googleConfigured: googleConfigured() });
}));

app.get('/api/admin/smtp-status', authenticate, requireRole('admin'), asyncHandler(async (_req: AuthedRequest, res) => {
  res.json(smtpStatus());
}));

app.post('/api/admin/smtp-test', authenticate, requireRole('admin'), asyncHandler(async (req: AuthedRequest, res) => {
  const result = await verifySmtp();
  await auditAdmin(req.user!.id, 'smtp_test', result.ok ? (result.mock ? 'mock ok' : 'ok') : 'failed');
  res.json(result);
}));

app.get('/api/settings/policies', authenticate, asyncHandler(async (_req: AuthedRequest, res) => {
  const rows = await queryAll(
    "SELECT key, value FROM system_settings WHERE key IN ('late_submission_policy','lecturer_intervention')",
    [],
  ) as Array<{ key: string; value: string }>;
  const map = new Map(rows.map((r) => [r.key, r.value]));
  res.json({
    lateSubmissionPolicy: map.get('late_submission_policy') || 'allow_mark_late',
    lecturerIntervention: map.get('lecturer_intervention') || 'off',
  });
}));
}
