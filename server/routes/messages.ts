import type express from 'express';
import { authenticate, canAccessGroup, canContributeToGroup, getAccessibleGroupIds, requireRole, type AuthedRequest } from '../auth.ts';
import { queryAll, queryOne, queryRun } from '../db.ts';
import { asString, asyncHandler, placeholders } from '../http.ts';
import { emitMessage } from '../realtime.ts';
import { formatDueForNotify, notifyUsers } from '../shared.ts';

interface MessageRow {
  id: number; group_id: number; sender_id: number; sender_role: string;
  audience: string; body: string; created_at: string;
  sender_name: string; sender_student_code: string;
}
function serializeMessage(r: MessageRow) {
  return {
    id: r.id, groupId: r.group_id, senderId: r.sender_id, senderRole: r.sender_role,
    senderName: r.sender_name, senderStudentCode: r.sender_student_code || '',
    audience: r.audience, body: r.body, createdAt: r.created_at,
  };
}
const MESSAGE_SELECT = `
  SELECT m.id, m.group_id, m.sender_id, m.sender_role, m.audience, m.body, m.created_at,
         u.full_name AS sender_name, u.student_code AS sender_student_code
  FROM messages m JOIN users u ON u.id = m.sender_id`;
function visibleMessageCondition(user: { id: number; role: string }): string {
  // $2 = user id. Giảng viên thấy mọi tin của nhóm mình phụ trách (đã kiểm tra
  // canAccessGroup trước); sinh viên chỉ tin cả nhóm + tin của chính mình.
  return user.role === 'lecturer' ? 'TRUE' : "(m.audience = 'group' OR m.sender_id = $2)";
}
async function messageRecipientIds(groupId: number, sender: { id: number; role: string }): Promise<number[]> {
  const ids = new Set<number>([sender.id]);
  if (sender.role === 'lecturer') {
    const members = (await queryAll(
      'SELECT user_id FROM group_members WHERE group_id = $1', [groupId],
    )) as Array<{ user_id: number }>;
    for (const m of members) ids.add(m.user_id);
  } else {
    const lecturers = (await queryAll(
      `SELECT c.lecturer_id AS user_id FROM groups g
       JOIN classes c ON c.id = g.class_id WHERE g.id = $1
       UNION
       SELECT user_id FROM group_members WHERE group_id = $1 AND group_role = 'lecturer'`,
      [groupId],
    )) as Array<{ user_id: number }>;
    for (const m of lecturers) ids.add(m.user_id);
  }
  return Array.from(ids);
}

export function registerMessageRoutes(app: express.Express): void {
app.get('/api/search', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (q.length < 2) { res.json({ results: [] }); return; }
  const like = `%${q}%`;
  const results: Array<{ type: string; id: number; title: string; subtitle: string; view: string }> = [];
  const groupIds = user.role === 'admin' ? [] : await getAccessibleGroupIds(user);
  if (groupIds.length > 0) {
    const ph = placeholders(groupIds.length, 2);
    const groups = await queryAll(
      `SELECT id, name FROM groups WHERE name ILIKE $1 AND id IN (${ph}) LIMIT 8`, [like, ...groupIds],
    ) as Array<{ id: number; name: string }>;
    for (const g of groups) results.push({ type: 'Nhóm', id: g.id, title: g.name, subtitle: '', view: 'hierarchy' });
    const projects = await queryAll(
      `SELECT p.id, p.name, g.name AS group_name FROM projects p JOIN groups g ON g.id = p.group_id
       WHERE p.name ILIKE $1 AND p.group_id IN (${ph}) LIMIT 8`, [like, ...groupIds],
    ) as Array<{ id: number; name: string; group_name: string }>;
    for (const p of projects) results.push({ type: 'Dự án', id: p.id, title: p.name, subtitle: p.group_name, view: 'projects' });
    const tasks = await queryAll(
      `SELECT t.id, t.title, t.task_code, p.name AS project_name FROM tasks t JOIN projects p ON p.id = t.project_id
       WHERE (t.title ILIKE $1 OR t.task_code ILIKE $1) AND p.group_id IN (${ph}) LIMIT 8`, [like, ...groupIds],
    ) as Array<{ id: number; title: string; task_code: string; project_name: string }>;
    for (const t of tasks) results.push({ type: 'Nhiệm vụ', id: t.id, title: `${t.task_code ? `${t.task_code} · ` : ''}${t.title}`, subtitle: t.project_name, view: 'tasks' });
    // Admin không xem tài liệu nhóm, kể cả qua tìm kiếm.
    const files = user.role === 'admin' ? [] : await queryAll(
      `SELECT fa.id, fa.logical_name, p.name AS project_name FROM file_assets fa JOIN projects p ON p.id = fa.project_id
       WHERE fa.logical_name ILIKE $1 AND p.group_id IN (${ph}) LIMIT 8`, [like, ...groupIds],
    ) as Array<{ id: number; logical_name: string; project_name: string }>;
    for (const f of files) results.push({ type: 'Tài liệu', id: f.id, title: f.logical_name, subtitle: f.project_name, view: 'repository' });
  }
  if (user.role === 'lecturer') {
    const classes = await queryAll(
      'SELECT id, name FROM classes WHERE lecturer_id = $1 AND name ILIKE $2 LIMIT 8', [user.id, like],
    ) as Array<{ id: number; name: string }>;
    for (const c of classes) results.push({ type: 'Lớp học phần', id: c.id, title: c.name, subtitle: '', view: 'hierarchy' });
  }
  if (user.role === 'admin') {
    const accounts = await queryAll(
      `SELECT id, full_name, student_code, email FROM users
       WHERE full_name ILIKE $1 OR student_code ILIKE $1 OR email ILIKE $1 LIMIT 8`, [like],
    ) as Array<{ id: number; full_name: string; student_code: string; email: string }>;
    for (const a of accounts) results.push({ type: 'Tài khoản', id: a.id, title: a.full_name, subtitle: a.student_code || a.email, view: 'hierarchy' });
    const courses = await queryAll('SELECT id, name FROM courses WHERE name ILIKE $1 LIMIT 8', [like]) as Array<{ id: number; name: string }>;
    for (const c of courses) results.push({ type: 'Khóa', id: c.id, title: c.name, subtitle: '', view: 'hierarchy' });
    const faculties = await queryAll('SELECT id, name FROM faculties WHERE name ILIKE $1 LIMIT 8', [like]) as Array<{ id: number; name: string }>;
    for (const f of faculties) results.push({ type: 'Khoa', id: f.id, title: f.name, subtitle: '', view: 'hierarchy' });
  }
  res.json({ results: results.slice(0, 30) });
}));

// --- Thông báo trong hệ thống ---
app.get('/api/notifications', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  if (user.role === 'admin') { res.json({ notifications: [], unreadCount: 0 }); return; }
  // Nhắc sắp hạn: nhiệm vụ của mình hạn trong 2 ngày, chưa duyệt, chưa nhắc hôm nay.
  const dueSoon = await queryAll(
    `SELECT t.id, t.title, t.due_date FROM tasks t
     WHERE t.assignee_id = $1 AND t.status <> 'approved'
       AND (CASE WHEN length(t.due_date) = 10 THEN t.due_date || 'T23:59:59+07:00' ELSE t.due_date END)::timestamptz >= now()
       AND (CASE WHEN length(t.due_date) = 10 THEN t.due_date || 'T23:59:59+07:00' ELSE t.due_date END)::timestamptz <= now() + interval '2 days'`,
    [user.id],
  ) as Array<{ id: number; title: string; due_date: string }>;
  for (const t of dueSoon) {
    const existed = await queryOne(
      `SELECT id FROM notifications WHERE user_id = $1 AND type = 'due_soon' AND body LIKE $2
         AND created_at::date = CURRENT_DATE`,
      [user.id, `%#${t.id}%`],
    );
    if (!existed) {
      await notifyUsers([user.id], 'due_soon', 'Nhiệm vụ sắp hạn', `${t.title} · hạn ${formatDueForNotify(t.due_date)} #${t.id}`, 'tasks');
    }
  }
  const notifications = await queryAll(
    'SELECT * FROM notifications WHERE user_id = $1 ORDER BY id DESC LIMIT 50', [user.id],
  );
  const unread = await queryOne(
    'SELECT COUNT(*) AS c FROM notifications WHERE user_id = $1 AND is_read = 0', [user.id],
  ) as { c: number };
  res.json({ notifications, unreadCount: Number(unread.c) || 0 });
}));

app.post('/api/notifications/read', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const id = Number(req.body?.id);
  if (Number.isFinite(id)) {
    await queryRun('UPDATE notifications SET is_read = 1 WHERE id = $1 AND user_id = $2', [id, req.user!.id]);
  } else {
    await queryRun('UPDATE notifications SET is_read = 1 WHERE user_id = $1', [req.user!.id]);
  }
  res.json({ ok: true });
}));

app.get('/api/messages/conversations', authenticate, requireRole('lecturer', 'leader', 'member'), asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const groupIds = await getAccessibleGroupIds(user);
  if (groupIds.length === 0) { res.json({ conversations: [] }); return; }
  const rows = (await queryAll(
    `SELECT g.id, g.name, c.name AS class_name, co.name AS course_name,
            lu.full_name AS lecturer_name,
            (SELECT COUNT(*) FROM group_members gm WHERE gm.group_id = g.id AND gm.group_role IN ('leader','member')) AS member_count,
            (SELECT COUNT(*) FROM messages m
              WHERE m.group_id = g.id AND m.sender_id <> $1
                AND ${user.role === 'lecturer' ? 'TRUE' : "(m.audience = 'group' OR m.sender_id = $1)"}
                AND NOT EXISTS (SELECT 1 FROM message_reads mr WHERE mr.message_id = m.id AND mr.user_id = $1)
            ) AS unread_count,
            lm.body AS last_body, lm.created_at AS last_at, lm.sender_name AS last_sender_name
     FROM groups g
     LEFT JOIN classes c ON c.id = g.class_id
     LEFT JOIN courses co ON co.id = c.course_id
     LEFT JOIN users lu ON lu.id = c.lecturer_id
     LEFT JOIN LATERAL (
       SELECT m.body, m.created_at, u.full_name AS sender_name
       FROM messages m JOIN users u ON u.id = m.sender_id
       WHERE m.group_id = g.id
         AND ${user.role === 'lecturer' ? 'TRUE' : "(m.audience = 'group' OR m.sender_id = $1)"}
       ORDER BY m.created_at DESC, m.id DESC LIMIT 1
     ) lm ON TRUE
     WHERE g.id IN (${placeholders(groupIds.length, 2)})
     ORDER BY lm.created_at DESC NULLS LAST, g.name ASC`,
    [user.id, ...groupIds],
  )) as Array<Record<string, unknown>>;
  res.json({
    conversations: rows.map((r) => ({
      groupId: r.id, groupName: r.name, className: r.class_name || '',
      courseName: r.course_name || '', lecturerName: r.lecturer_name || '',
      memberCount: Number(r.member_count) || 0, unreadCount: Number(r.unread_count) || 0,
      lastBody: r.last_body || '', lastAt: r.last_at || null, lastSenderName: r.last_sender_name || '',
    })),
  });
}));

app.get('/api/messages/groups/:groupId', authenticate, requireRole('lecturer', 'leader', 'member'), asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const groupId = Number(req.params.groupId);
  if (!Number.isFinite(groupId) || !(await canAccessGroup(user, groupId))) {
    res.status(403).json({ error: 'Bạn không thuộc nhóm này.' }); return;
  }
  const rows = (await queryAll(
    `${MESSAGE_SELECT} WHERE m.group_id = $1 AND ${visibleMessageCondition(user)}
     ORDER BY m.created_at ASC, m.id ASC LIMIT 500`,
    // Giảng viên: điều kiện là TRUE (không có $2) nên chỉ truyền groupId,
    // truyền thừa tham số sẽ làm PostgreSQL báo lỗi bind.
    user.role === 'lecturer' ? [groupId] : [groupId, user.id],
  )) as MessageRow[];
  // Đánh dấu đã đọc các tin mình được thấy (trừ tin của chính mình).
  await queryRun(
    `INSERT INTO message_reads (message_id, user_id)
     SELECT m.id, $2 FROM messages m
     WHERE m.group_id = $1 AND m.sender_id <> $2 AND ${visibleMessageCondition(user)}
     ON CONFLICT (message_id, user_id) DO NOTHING`,
    [groupId, user.id],
  );
  res.json({ messages: rows.map(serializeMessage) });
}));

app.post('/api/messages/groups/:groupId/read', authenticate, requireRole('lecturer', 'leader', 'member'), asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const groupId = Number(req.params.groupId);
  if (!Number.isFinite(groupId) || !(await canAccessGroup(user, groupId))) {
    res.status(403).json({ error: 'Bạn không thuộc nhóm này.' }); return;
  }
  await queryRun(
    `INSERT INTO message_reads (message_id, user_id)
     SELECT m.id, $2 FROM messages m
     WHERE m.group_id = $1 AND m.sender_id <> $2 AND ${visibleMessageCondition(user)}
     ON CONFLICT (message_id, user_id) DO NOTHING`,
    [groupId, user.id],
  );
  res.json({ ok: true });
}));

app.post('/api/messages/groups/:groupId', authenticate, requireRole('lecturer', 'leader', 'member'), asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const groupId = Number(req.params.groupId);
  const body = asString(req.body?.body);
  if (!body) { res.status(400).json({ error: 'Vui lòng nhập nội dung tin nhắn.' }); return; }
  if (body.length > 4000) { res.status(400).json({ error: 'Tin nhắn tối đa 4000 ký tự.' }); return; }
  if (!Number.isFinite(groupId) || !(await canAccessGroup(user, groupId))) {
    res.status(403).json({ error: 'Bạn không thuộc nhóm này.' }); return;
  }
  if (user.role !== 'lecturer' && !(await canContributeToGroup(user, groupId))) {
    res.status(403).json({ error: 'Bạn không thuộc nhóm này.' }); return;
  }
  const audience = user.role === 'lecturer' ? 'group' : 'lecturer';
  const inserted = (await queryOne(
    `INSERT INTO messages (group_id, project_id, sender_id, sender_role, audience, body)
     VALUES ($1, NULL, $2, $3, $4, $5) RETURNING id`,
    [groupId, user.id, user.role, audience, body],
  )) as { id: number };
  await queryRun(
    'INSERT INTO message_reads (message_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
    [inserted.id, user.id],
  );
  const row = (await queryOne(`${MESSAGE_SELECT} WHERE m.id = $1`, [inserted.id])) as MessageRow;
  const message = serializeMessage(row);
  const recipientIds = await messageRecipientIds(groupId, user);
  emitMessage(message, recipientIds);
  try { await notifyUsers(recipientIds, 'message', 'Tin nhắn mới', body.slice(0, 120), 'messages', user.id); } catch (e) { console.error('notify message failed', e); }
  res.status(201).json({ message });
}));
}
