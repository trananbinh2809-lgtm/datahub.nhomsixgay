import crypto from 'node:crypto';
import type express from 'express';
import * as XLSX from 'xlsx';
import { authenticate, canAccessGroup, canLeadGroup, getAccessibleGroupIds, type AuthedRequest } from '../auth.ts';
import { logActivity, queryAll, queryOne, queryRun, withTransaction } from '../db.ts';
import { asyncHandler, placeholders } from '../http.ts';
import { buildVietnamesePdf } from '../pdf.ts';
import { auditAdmin, notifyUsers, recordGroupSnapshot } from '../shared.ts';
import {
  computeScoreSummary,
  equalizeWeights,
  normalizeScoringMode,
  round1,
  type GroupMemberInput,
  type ScoreTaskInput,
  type ScoringMode,
} from '../scoring.ts';

type ScoreRow = ScoreTaskInput;

async function scoreScopeAllowed(user: { id: number; role: string }, scope: string, id: number): Promise<boolean> {
  if (user.role === 'admin') return true;
  if (scope === 'group') {
    if (user.role === 'lecturer') return canAccessGroup(user as never, id);
    return canLeadGroup(user as never, id);
  }
  if (scope === 'class') {
    if (user.role !== 'lecturer') return false;
    const row = await queryOne('SELECT id FROM classes WHERE id = $1 AND lecturer_id = $2', [id, user.id]);
    return Boolean(row);
  }
  return false;
}

async function fetchScoreRows(scope: string, id: number): Promise<ScoreRow[]> {
  const where = scope === 'class' ? 'g.class_id = $1' : 'g.id = $1';
  return (await queryAll(
    `SELECT t.id AS task_id, t.task_code, t.title, t.weight_percent, t.evaluated_percent,
            t.progress_percent, t.status, t.due_date, t.submitted_at, t.late_minutes,
            t.assignee_id, au.full_name AS assignee_name, au.student_code,
            p.id AS project_id, p.name AS project_name, p.lecturer_score, p.scoring_mode,
            g.id AS group_id, g.name AS group_name,
            cl.name AS class_name, ev.full_name AS evaluator_name, t.evaluated_at, t.evaluation_note
     FROM tasks t
     JOIN projects p ON p.id = t.project_id
     JOIN groups g ON g.id = p.group_id
     LEFT JOIN classes cl ON cl.id = g.class_id
     LEFT JOIN users au ON au.id = t.assignee_id
     LEFT JOIN users ev ON ev.id = t.evaluated_by
     WHERE ${where}
     ORDER BY g.name ASC, p.name ASC, t.task_code ASC, t.id ASC`,
    [id],
  )) as ScoreRow[];
}

async function fetchGroupMembers(groupIds: number[]): Promise<GroupMemberInput[]> {
  const unique = Array.from(new Set(groupIds.filter((gid) => Number.isFinite(gid) && gid > 0)));
  if (unique.length === 0) return [];
  const ph = placeholders(unique.length);
  return (await queryAll(
    `SELECT gm.group_id, gm.user_id, gm.group_role, u.full_name, u.student_code
     FROM group_members gm
     JOIN users u ON u.id = gm.user_id
     WHERE gm.group_id IN (${ph})
     ORDER BY gm.group_id ASC, u.full_name ASC`,
    unique,
  )) as GroupMemberInput[];
}

function scoreRowView(r: ScoreRow, effectiveWeight?: number) {
  const evaluated = r.evaluated_percent === null || r.evaluated_percent === undefined ? null : Number(r.evaluated_percent);
  const rawWeight = Number(r.weight_percent) || 0;
  return {
    taskId: r.task_id, taskCode: r.task_code || '', title: r.title,
    weightPercent: rawWeight,
    effectiveWeightPercent: round1(effectiveWeight ?? rawWeight),
    evaluatedPercent: evaluated,
    score: evaluated === null ? null : round1(evaluated / 10),
    progressPercent: r.progress_percent, status: r.status, dueDate: r.due_date,
    submittedAt: r.submitted_at, lateMinutes: Number(r.late_minutes) || 0,
    late: (Number(r.late_minutes) || 0) > 0,
    assigneeId: r.assignee_id, assigneeName: r.assignee_name || '', studentCode: r.student_code || '',
    projectId: r.project_id, projectName: r.project_name, groupId: r.group_id, groupName: r.group_name,
    className: r.class_name || '', evaluatorName: r.evaluator_name || '',
    evaluatedAt: r.evaluated_at, evaluationNote: r.evaluation_note || '',
  };
}


function scoreSheetValues(rows: ScoreRow[], members: GroupMemberInput[]): Array<Array<string | number>> {
  const computed = computeScoreSummary(rows, members);
  const header = ['Mã sinh viên', 'Họ tên', 'Lớp học phần', 'Nhóm', 'Dự án', 'Mã nhiệm vụ', 'Nhiệm vụ',
    'Trọng số nhập %', 'Tỷ trọng chuẩn hóa %', 'Hoàn thành %', 'Điểm nhiệm vụ', 'Trạng thái', 'Nộp lúc', 'Trễ (phút)', 'Người đánh giá', 'Đánh giá lúc', 'Ghi chú'];
  const body = rows.map((r) => {
    const v = scoreRowView(r, computed.effectiveWeights.get(r.task_id));
    return [v.studentCode, v.assigneeName, v.className, v.groupName, v.projectName, v.taskCode, v.title,
      v.weightPercent, v.effectiveWeightPercent, v.evaluatedPercent ?? '', v.score ?? '', v.status,
      v.submittedAt ? new Date(v.submittedAt).toLocaleString('vi-VN') : '',
      v.lateMinutes, v.evaluatorName,
      v.evaluatedAt ? new Date(v.evaluatedAt).toLocaleString('vi-VN') : '', v.evaluationNote];
  });
  const tail: Array<Array<string | number>> = [
    [],
    ['Tổng hợp dự án'],
    ['Dự án', 'Nhóm', 'Tổng trọng số nhập %', 'Tiến độ nhóm %', 'Điểm tự tính', 'Điểm GV', 'Điểm nhóm áp dụng', 'Chế độ chấm'],
  ];
  for (const p of computed.projects) {
    tail.push([
      p.projectName, p.groupName, p.totalWeight, p.groupPercent, p.autoGroupScore,
      p.lecturerScore ?? '', p.groupScore, p.scoringMode === 'webpa_strict' ? 'WebPA chặt 100%' : 'WebPA mềm 50/50',
    ]);
  }
  tail.push(
    [],
    ['Điểm cá nhân theo độ đóng góp'],
    ['Mã sinh viên', 'Họ tên', 'Nhóm', 'Khối lượng nhận %', 'Chất lượng %', 'Đóng góp thực %', 'Hệ số đóng góp', 'Điểm cá nhân'],
  );
  for (const s of computed.students) {
    tail.push([
      s.studentCode, s.fullName, s.groupName, s.assignedWeightPercent,
      s.qualityPercent, s.contributionPercent, s.contributionFactor, s.score,
    ]);
  }
  return [header, ...body, ...tail];
}


// --- Google Sheets OAuth (một nút bấm, một chiều hệ thống -> Sheets) ---
const GOOGLE_OAUTH_ENDPOINT = 'https://oauth2.googleapis.com/token';

function googleConfig() {
  return {
    clientId: (process.env.GOOGLE_CLIENT_ID || '').trim(),
    clientSecret: (process.env.GOOGLE_CLIENT_SECRET || '').trim(),
    redirectUri: (process.env.GOOGLE_REDIRECT_URI || '').trim(),
  };
}
export function googleConfigured(): boolean {
  const c = googleConfig();
  return Boolean(c.clientId && c.clientSecret && c.redirectUri);
}
function requireGoogleCryptoSecret(): string {
  const secret = (process.env.JWT_SECRET || '').trim();
  if (!secret) throw new Error('Thiếu JWT_SECRET cho mã hóa phiên tích hợp.');
  return secret;
}
function encryptSecret(plain: string): string {
  const key = crypto.createHash('sha256').update(requireGoogleCryptoSecret()).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [iv.toString('base64'), cipher.getAuthTag().toString('base64'), enc.toString('base64')].join('.');
}
function decryptSecret(stored: string): string {
  if (!stored) return '';
  const [ivB64, tagB64, dataB64] = stored.split('.');
  const key = crypto.createHash('sha256').update(requireGoogleCryptoSecret()).digest();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8');
}
function googleState(userId: number): string {
  const payload = `${userId}.${Date.now() + 10 * 60 * 1000}`;
  const sig = crypto.createHmac('sha256', requireGoogleCryptoSecret()).update(payload).digest('base64url');
  return `${Buffer.from(payload).toString('base64url')}.${sig}`;
}
function parseGoogleState(state: string): number | null {
  const [payloadB64, sig] = state.split('.');
  if (!payloadB64 || !sig) return null;
  const payload = Buffer.from(payloadB64, 'base64url').toString('utf8');
  const expected = crypto.createHmac('sha256', requireGoogleCryptoSecret()).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  const [userId, exp] = payload.split('.');
  if (Number(exp) < Date.now()) return null;
  return Number(userId) || null;
}


async function googleAccessToken(userId: number): Promise<string | null> {
  const row = await queryOne(
    'SELECT refresh_token_encrypted, access_token_encrypted, token_expires_at FROM google_connections WHERE user_id = $1',
    [userId],
  ) as { refresh_token_encrypted: string; access_token_encrypted: string; token_expires_at: string } | undefined;
  if (!row) return null;
  if (row.access_token_encrypted && row.token_expires_at && new Date(row.token_expires_at).getTime() > Date.now() + 60000) {
    return decryptSecret(row.access_token_encrypted);
  }
  if (!row.refresh_token_encrypted || !googleConfigured()) return null;
  const c = googleConfig();
  const tokenRes = await fetch(GOOGLE_OAUTH_ENDPOINT, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      refresh_token: decryptSecret(row.refresh_token_encrypted),
      client_id: c.clientId, client_secret: c.clientSecret, grant_type: 'refresh_token',
    }),
  });
  const data = (await tokenRes.json()) as Record<string, unknown>;
  if (!tokenRes.ok || !data.access_token) return null;
  await queryRun(
    'UPDATE google_connections SET access_token_encrypted = $1, token_expires_at = $2, updated_at = now() WHERE user_id = $3',
    [encryptSecret(String(data.access_token)),
     new Date(Date.now() + (Number(data.expires_in) || 3600) * 1000).toISOString(), userId],
  );
  return String(data.access_token);
}


export function registerScoreRoutes(app: express.Express): void {
app.get('/api/scores', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const scope = typeof req.query.scope === 'string' ? req.query.scope : 'group';
  const id = Number(req.query.id);
  if (!['group', 'class'].includes(scope) || !Number.isFinite(id)) {
    res.status(400).json({ error: 'Phạm vi điểm không hợp lệ.' });
    return;
  }
  if (!(await scoreScopeAllowed(req.user!, scope, id))) {
    res.status(403).json({ error: 'Bạn không có quyền xem bảng điểm này.' });
    return;
  }
  const rows = await fetchScoreRows(scope, id);
  const groupIds = scope === 'group' ? [id] : Array.from(new Set(rows.map((r) => r.group_id)));
  const members = await fetchGroupMembers(groupIds);
  const computed = computeScoreSummary(rows, members);
  res.json({
    scope,
    id,
    rows: rows.map((r) => scoreRowView(r, computed.effectiveWeights.get(r.task_id))),
    summary: { projects: computed.projects, students: computed.students },
  });
}));

// Điểm của chính mình (sinh viên): đóng góp thực tế + điểm cá nhân/nhóm.
app.get('/api/scores/mine', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const groupIds = await getAccessibleGroupIds(user);
  if (groupIds.length === 0) {
    res.json({
      hasGroup: false, percent: null, score: null, contributionPercent: null,
      qualityPercent: null, assignedWeightPercent: null, contributionFactor: null,
      scoringMode: 'webpa_soft', groupPercent: null, groupScore: null, lecturerScore: null,
      rows: [], history: [],
    });
    return;
  }
  const ph = placeholders(groupIds.length);
  const [rows, members] = await Promise.all([
    queryAll(
      `SELECT t.id AS task_id, t.task_code, t.title, t.weight_percent, t.evaluated_percent,
              t.progress_percent, t.status, t.due_date, t.submitted_at, t.late_minutes,
              t.assignee_id, au.full_name AS assignee_name, au.student_code,
              p.id AS project_id, p.name AS project_name, p.lecturer_score, p.scoring_mode,
              g.id AS group_id, g.name AS group_name,
              cl.name AS class_name, ev.full_name AS evaluator_name, t.evaluated_at, t.evaluation_note
       FROM tasks t JOIN projects p ON p.id = t.project_id JOIN groups g ON g.id = p.group_id
       LEFT JOIN classes cl ON cl.id = g.class_id
       LEFT JOIN users au ON au.id = t.assignee_id LEFT JOIN users ev ON ev.id = t.evaluated_by
       WHERE g.id IN (${ph}) ORDER BY t.id DESC`,
      [...groupIds],
    ) as Promise<ScoreRow[]>,
    fetchGroupMembers(groupIds),
  ]);
  const mine = rows.filter((r) => r.assignee_id === user.id);
  const computed = computeScoreSummary(rows, members);
  const mySummary = computed.students.find((s) => s.userId === user.id) || null;
  const primaryProject = computed.projects[0] || null;
  const history = await queryAll(
    `SELECT e.*, t.title AS task_title, t.task_code, u.full_name AS evaluator_name
     FROM task_evaluations e JOIN tasks t ON t.id = e.task_id JOIN users u ON u.id = e.evaluator_id
     WHERE t.assignee_id = $1 ORDER BY e.id DESC LIMIT 50`,
    [user.id],
  );
  res.json({
    hasGroup: true,
    percent: mySummary ? mySummary.percent : null,
    score: mySummary ? mySummary.score : null,
    contributionPercent: mySummary ? mySummary.contributionPercent : null,
    qualityPercent: mySummary ? mySummary.qualityPercent : null,
    assignedWeightPercent: mySummary ? mySummary.assignedWeightPercent : null,
    contributionFactor: mySummary ? mySummary.contributionFactor : null,
    scoringMode: primaryProject ? primaryProject.scoringMode : 'webpa_soft',
    groupPercent: primaryProject ? primaryProject.groupPercent : null,
    groupScore: primaryProject ? primaryProject.groupScore : null,
    lecturerScore: primaryProject ? primaryProject.lecturerScore : null,
    rows: mine.map((r) => scoreRowView(r, computed.effectiveWeights.get(r.task_id))),
    history,
  });
}));

app.post('/api/tasks/:taskId/evaluate', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const taskId = Number(req.params.taskId);
  const percent = Number(req.body?.percent);
  const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
  const task = await queryOne(
    `SELECT t.*, p.group_id, p.name AS project_name FROM tasks t
     JOIN projects p ON p.id = t.project_id WHERE t.id = $1`,
    [taskId],
  ) as Record<string, unknown> | undefined;
  if (!task) { res.status(404).json({ error: 'Không tìm thấy nhiệm vụ.' }); return; }
  // Can thiệp giảng viên mặc định tắt: chỉ trưởng nhóm đánh giá.
  if (!(await canLeadGroup(user, Number(task.group_id))) || user.role === 'admin') {
    res.status(403).json({ error: 'Chỉ trưởng nhóm mới đánh giá phần trăm. Giảng viên xem và trao đổi qua tin nhắn.' });
    return;
  }
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
    res.status(400).json({ error: 'Phần trăm phải từ 0 đến 100.' });
    return;
  }
  const oldPercent = task.evaluated_percent === null || task.evaluated_percent === undefined ? null : Number(task.evaluated_percent);
  const roundedPercent = Math.round(percent);
  await withTransaction(async (tx) => {
    await tx.queryRun(
      `UPDATE tasks SET evaluated_percent = $1, evaluated_by = $2, evaluated_at = now(),
         evaluation_note = $3, progress_percent = $1, updated_at = now() WHERE id = $4`,
      [roundedPercent, user.id, note, taskId],
    );
    await tx.queryRun(
      `INSERT INTO task_evaluations (task_id, evaluator_id, old_percent, new_percent, old_weight, new_weight, note)
       VALUES ($1,$2,$3,$4,$5,$5,$6)`,
      [taskId, user.id, oldPercent, roundedPercent, Number(task.weight_percent) || 0, note],
    );
  });
  await recordGroupSnapshot(Number(task.group_id)).catch(() => undefined);
  await logActivity({
    userId: user.id, groupId: Number(task.group_id), projectId: Number(task.project_id), taskId,
    activityType: 'evaluate_task',
    description: `Đánh giá nhiệm vụ "${String(task.title)}" ${oldPercent ?? '-'}% -> ${roundedPercent}%${note ? `: ${note}` : ''}`,
    targetType: 'task', targetId: taskId, targetLabel: String(task.title),
  });
  if (task.assignee_id) {
    await notifyUsers([Number(task.assignee_id)], 'evaluation', 'Đã có đánh giá',
      `${String(task.task_code || task.title)}: ${roundedPercent}% (${round1(percent / 10)} điểm)`, 'members', user.id);
  }
  res.json({ ok: true, percent: roundedPercent, score: round1(percent / 10) });
}));

app.post('/api/projects/:projectId/weights/equalize', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const projectId = Number(req.params.projectId);
  const project = await queryOne(
    'SELECT id, group_id, name FROM projects WHERE id = $1',
    [projectId],
  ) as { id: number; group_id: number; name: string } | undefined;
  if (!project) {
    res.status(404).json({ error: 'Không tìm thấy dự án.' });
    return;
  }
  if (user.role !== 'leader' || !(await canLeadGroup(user, project.group_id))) {
    res.status(403).json({ error: 'Chỉ trưởng nhóm mới chia đều trọng số nhiệm vụ.' });
    return;
  }
  const tasks = (await queryAll(
    'SELECT id, weight_percent, evaluated_percent FROM tasks WHERE project_id = $1 ORDER BY id ASC',
    [projectId],
  )) as Array<{ id: number; weight_percent: number; evaluated_percent: number | null }>;
  if (tasks.length === 0) {
    res.status(400).json({ error: 'Dự án chưa có nhiệm vụ để chia trọng số.' });
    return;
  }
  const weights = equalizeWeights(tasks.length);
  await withTransaction(async (tx) => {
    for (let i = 0; i < tasks.length; i += 1) {
      const t = tasks[i];
      const nextWeight = weights[i];
      const oldWeight = Number(t.weight_percent) || 0;
      await tx.queryRun('UPDATE tasks SET weight_percent = $1, updated_at = now() WHERE id = $2', [nextWeight, t.id]);
      if (Math.abs(oldWeight - nextWeight) >= 0.01) {
        await tx.queryRun(
          `INSERT INTO task_evaluations (task_id, evaluator_id, old_percent, new_percent, old_weight, new_weight, note)
           VALUES ($1,$2,$3,$3,$4,$5,$6)`,
          [t.id, user.id, t.evaluated_percent ?? null, oldWeight, nextWeight, 'Chia đều trọng số 100%'],
        );
      }
    }
  });
  await logActivity({
    userId: user.id,
    groupId: project.group_id,
    projectId: project.id,
    activityType: 'equalize_weights',
    description: `Chia đều trọng số 100% cho ${tasks.length} nhiệm vụ trong dự án "${project.name}"`,
    targetType: 'project',
    targetId: project.id,
    targetLabel: project.name,
  });
  res.json({ ok: true, count: tasks.length, weights });
}));

app.patch('/api/projects/:projectId/scoring', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const projectId = Number(req.params.projectId);
  const project = await queryOne(
    'SELECT id, group_id, name, lecturer_score, scoring_mode FROM projects WHERE id = $1',
    [projectId],
  ) as { id: number; group_id: number; name: string; lecturer_score: number | null; scoring_mode: string } | undefined;
  if (!project) {
    res.status(404).json({ error: 'Không tìm thấy dự án.' });
    return;
  }

  const hasLecturerScore = Object.prototype.hasOwnProperty.call(req.body || {}, 'lecturerScore');
  const hasScoringMode = Object.prototype.hasOwnProperty.call(req.body || {}, 'scoringMode');
  if (!hasLecturerScore && !hasScoringMode) {
    res.status(400).json({ error: 'Không có thông tin chấm điểm cần cập nhật.' });
    return;
  }

  const canLecturer = user.role === 'admin' || (user.role === 'lecturer' && (await canAccessGroup(user, project.group_id)));
  const canLeader = user.role === 'leader' && (await canLeadGroup(user, project.group_id));

  if (hasLecturerScore && !canLecturer) {
    res.status(403).json({ error: 'Chỉ giảng viên phụ trách mới nhập được điểm sản phẩm nhóm.' });
    return;
  }
  if (hasScoringMode && !canLecturer && !canLeader) {
    res.status(403).json({ error: 'Bạn không có quyền đổi chế độ tính điểm của dự án này.' });
    return;
  }

  let nextLecturerScore: number | null = project.lecturer_score === null || project.lecturer_score === undefined ? null : Number(project.lecturer_score);
  if (hasLecturerScore) {
    const raw = req.body.lecturerScore;
    if (raw === null || raw === '') {
      nextLecturerScore = null;
    } else {
      const parsed = Number(raw);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 10) {
        res.status(400).json({ error: 'Điểm nhóm của giảng viên phải từ 0 đến 10.' });
        return;
      }
      nextLecturerScore = Math.round(parsed * 100) / 100;
    }
  }

  let nextMode: ScoringMode = normalizeScoringMode(project.scoring_mode);
  if (hasScoringMode) {
    const rawMode = String(req.body.scoringMode || '');
    if (rawMode !== 'webpa_soft' && rawMode !== 'webpa_strict') {
      res.status(400).json({ error: 'Chế độ tính điểm không hợp lệ.' });
      return;
    }
    nextMode = rawMode;
  }

  await queryRun(
    'UPDATE projects SET lecturer_score = $1, scoring_mode = $2 WHERE id = $3',
    [nextLecturerScore, nextMode, projectId],
  );
  await recordGroupSnapshot(project.group_id).catch(() => undefined);
  await logActivity({
    userId: user.id,
    groupId: project.group_id,
    projectId: project.id,
    activityType: 'update_project_scoring',
    description: `Cập nhật cấu hình điểm dự án "${project.name}" (chế độ: ${nextMode === 'webpa_strict' ? 'WebPA chặt 100%' : 'WebPA mềm 50/50'}${nextLecturerScore !== null ? `, điểm GV: ${nextLecturerScore}` : ''})`,
    targetType: 'project',
    targetId: project.id,
    targetLabel: project.name,
  });
  res.json({ ok: true, lecturerScore: nextLecturerScore, scoringMode: nextMode });
}));

app.get('/api/tasks/:taskId/evaluations', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const taskId = Number(req.params.taskId);
  const task = await queryOne(
    'SELECT t.id, p.group_id FROM tasks t JOIN projects p ON p.id = t.project_id WHERE t.id = $1',
    [taskId],
  ) as { id: number; group_id: number } | undefined;
  if (!task) { res.status(404).json({ error: 'Không tìm thấy nhiệm vụ.' }); return; }
  if (!(await canAccessGroup(req.user!, task.group_id))) {
    res.status(403).json({ error: 'Bạn không có quyền xem lịch sử đánh giá này.' });
    return;
  }
  const history = await queryAll(
    `SELECT e.*, u.full_name AS evaluator_name FROM task_evaluations e
     JOIN users u ON u.id = e.evaluator_id WHERE e.task_id = $1 ORDER BY e.id DESC`,
    [taskId],
  );
  res.json({ history });
}));


app.get('/api/scores/export.xlsx', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const scope = typeof req.query.scope === 'string' ? req.query.scope : 'group';
  const id = Number(req.query.id);
  if (!['group', 'class'].includes(scope) || !Number.isFinite(id)) {
    res.status(400).json({ error: 'Phạm vi điểm không hợp lệ.' });
    return;
  }
  if (!(await scoreScopeAllowed(req.user!, scope, id))) {
    res.status(403).json({ error: 'Bạn không có quyền xuất bảng điểm này.' });
    return;
  }
  const rows = await fetchScoreRows(scope, id);
  const groupIds = scope === 'group' ? [id] : Array.from(new Set(rows.map((r) => r.group_id)));
  const members = await fetchGroupMembers(groupIds);
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(scoreSheetValues(rows, members));
  ws['!cols'] = [14, 22, 20, 18, 20, 12, 30, 14, 16, 12, 12, 14, 20, 12, 20, 20, 30].map((wch) => ({ wch }));
  ws['!freeze'] = { xSplit: 0, ySplit: 1 };
  ws['!autofilter'] = { ref: `A1:Q${Math.max(1, rows.length + 1)}` };
  XLSX.utils.book_append_sheet(wb, ws, 'Bảng điểm');
  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  await logActivity({
    userId: req.user!.id, activityType: 'export_scores',
    description: `Xuất Excel bảng điểm ${scope} ${id}`, targetType: scope, targetId: id, targetLabel: 'Bảng điểm',
  });
  if (req.user!.role === 'admin') await auditAdmin(req.user!.id, 'export_scores', `${scope}:${id}`);
  const date = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="datahub-bang-diem-${scope}-${id}-${date}.xlsx"`);
  res.send(buffer);
}));


app.get('/api/integrations/google/status', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const row = await queryOne('SELECT google_email, updated_at FROM google_connections WHERE user_id = $1', [req.user!.id]) as
    | { google_email: string; updated_at: string } | undefined;
  res.json({
    configured: googleConfigured(),
    connected: Boolean(row),
    googleEmail: row?.google_email || '',
  });
}));

app.get('/api/integrations/google/connect', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  if (!googleConfigured()) {
    res.status(400).json({ error: 'Tính năng đồng bộ Google Sheets chưa được kích hoạt trên hệ thống.' });
    return;
  }
  const c = googleConfig();
  const params = new URLSearchParams({
    client_id: c.clientId, redirect_uri: c.redirectUri, response_type: 'code',
    scope: 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/userinfo.email',
    access_type: 'offline', prompt: 'consent', state: googleState(req.user!.id),
  });
  res.json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}` });
}));

app.get('/api/integrations/google/callback', asyncHandler(async (req: AuthedRequest, res) => {
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';
  const userId = parseGoogleState(state);
  if (!code || !userId || !googleConfigured()) {
    res.redirect('/?google=error');
    return;
  }
  const c = googleConfig();
  const tokenRes = await fetch(GOOGLE_OAUTH_ENDPOINT, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code, client_id: c.clientId, client_secret: c.clientSecret,
      redirect_uri: c.redirectUri, grant_type: 'authorization_code',
    }),
  });
  const tokenData = (await tokenRes.json()) as Record<string, unknown>;
  if (!tokenRes.ok || !tokenData.access_token) { res.redirect('/?google=error'); return; }
  let email = '';
  try {
    const info = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${String(tokenData.access_token)}` },
    });
    const infoData = (await info.json()) as Record<string, unknown>;
    email = typeof infoData.email === 'string' ? infoData.email : '';
  } catch { /* email chỉ để hiển thị */ }
  const expiresAt = new Date(Date.now() + (Number(tokenData.expires_in) || 3600) * 1000).toISOString();
  await queryRun(
    `INSERT INTO google_connections (user_id, google_email, refresh_token_encrypted, access_token_encrypted, token_expires_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,now())
     ON CONFLICT (user_id) DO UPDATE SET google_email = EXCLUDED.google_email,
       refresh_token_encrypted = CASE WHEN EXCLUDED.refresh_token_encrypted <> '' THEN EXCLUDED.refresh_token_encrypted ELSE google_connections.refresh_token_encrypted END,
       access_token_encrypted = EXCLUDED.access_token_encrypted,
       token_expires_at = EXCLUDED.token_expires_at, updated_at = now()`,
    [userId, email,
     tokenData.refresh_token ? encryptSecret(String(tokenData.refresh_token)) : '',
     encryptSecret(String(tokenData.access_token)), expiresAt],
  );
  res.redirect('/?google=connected');
}));

app.delete('/api/integrations/google', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const row = await queryOne('SELECT refresh_token_encrypted FROM google_connections WHERE user_id = $1', [req.user!.id]) as
    | { refresh_token_encrypted: string } | undefined;
  if (row?.refresh_token_encrypted) {
    try {
      await fetch('https://oauth2.googleapis.com/revoke', {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: decryptSecret(row.refresh_token_encrypted) }),
      });
    } catch { /* vẫn xóa kết nối phía hệ thống */ }
  }
  await queryRun('DELETE FROM google_connections WHERE user_id = $1', [req.user!.id]);
  res.json({ ok: true });
}));


app.get('/api/scores/sheets/status', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const scope = typeof req.query.scope === 'string' ? req.query.scope : 'group';
  const id = Number(req.query.id);
  const row = await queryOne(
    'SELECT * FROM sheets_syncs WHERE user_id = $1 AND scope_type = $2 AND scope_id = $3',
    [req.user!.id, scope, id],
  ) as Record<string, unknown> | undefined;
  res.json({ sync: row ? {
    spreadsheetUrl: row.spreadsheet_url, lastStatus: row.last_status,
    lastError: row.last_error, lastSyncedAt: row.last_synced_at,
  } : null });
}));

app.post('/api/scores/sheets/sync', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const scope = typeof req.body?.scope === 'string' ? req.body.scope : 'group';
  const id = Number(req.body?.id);
  if (!['group', 'class'].includes(scope) || !Number.isFinite(id)) {
    res.status(400).json({ error: 'Phạm vi đồng bộ không hợp lệ.' });
    return;
  }
  if (!(await scoreScopeAllowed(user, scope, id))) {
    res.status(403).json({ error: 'Bạn không có quyền đồng bộ bảng điểm này.' });
    return;
  }
  if (!googleConfigured()) {
    res.status(400).json({ error: 'Tính năng đồng bộ Google Sheets chưa được kích hoạt trên hệ thống.' });
    return;
  }
  const accessToken = await googleAccessToken(user.id);
  if (!accessToken) {
    res.status(409).json({ error: 'Chưa kết nối Google. Bấm Kết nối Google và đồng ý cấp quyền một lần.' });
    return;
  }
  const rows = await fetchScoreRows(scope, id);
  const groupIds = scope === 'group' ? [id] : Array.from(new Set(rows.map((r) => r.group_id)));
  const members = await fetchGroupMembers(groupIds);
  const values = scoreSheetValues(rows, members);
  values.push([], [`Đồng bộ lúc ${new Date().toLocaleString('vi-VN')} từ DATAHUB`]);
  const existing = await queryOne(
    'SELECT * FROM sheets_syncs WHERE user_id = $1 AND scope_type = $2 AND scope_id = $3',
    [user.id, scope, id],
  ) as Record<string, unknown> | undefined;
  let spreadsheetId = existing ? String(existing.spreadsheet_id || '') : '';
  try {
    if (!spreadsheetId) {
      const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ properties: { title: `DATAHUB Bảng điểm ${scope} ${id}` } }),
      });
      const created = (await createRes.json()) as Record<string, unknown>;
      if (!createRes.ok || !created.spreadsheetId) throw new Error('Không tạo được bảng tính Google.');
      spreadsheetId = String(created.spreadsheetId);
    }
    const clearRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/A1:Z2000:clear`,
      { method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }, body: '{}' },
    );
    if (!clearRes.ok) throw new Error('Bảng tính không còn quyền truy cập. Kết nối lại Google hoặc kiểm tra bảng tính.');
    const updateRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/A1?valueInputOption=USER_ENTERED`,
      { method: 'PUT', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ range: 'A1', majorDimension: 'ROWS', values }) },
    );
    if (!updateRes.ok) throw new Error('Không ghi được dữ liệu vào bảng tính Google.');
    const url = `https://docs.google.com/spreadsheets/d/${spreadsheetId}`;
    await queryRun(
      `INSERT INTO sheets_syncs (user_id, scope_type, scope_id, spreadsheet_id, spreadsheet_url, last_status, last_error, last_synced_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,'ok','',now(),now())
       ON CONFLICT (user_id, scope_type, scope_id) DO UPDATE SET spreadsheet_id = EXCLUDED.spreadsheet_id,
         spreadsheet_url = EXCLUDED.spreadsheet_url, last_status = 'ok', last_error = '',
         last_synced_at = now(), updated_at = now()`,
      [user.id, scope, id, spreadsheetId, url],
    );
    res.json({ ok: true, spreadsheetUrl: url, lastSyncedAt: new Date().toISOString() });
  } catch (err) {
    console.error('Google Sheets sync failed:', err);
    const safeMessage = 'Không thể đồng bộ với Google Sheets lúc này. Vui lòng thử lại hoặc xuất Excel.';
    await queryRun(
      `INSERT INTO sheets_syncs (user_id, scope_type, scope_id, spreadsheet_id, spreadsheet_url, last_status, last_error, updated_at)
       VALUES ($1,$2,$3,$4,$5,'error',$6,now())
       ON CONFLICT (user_id, scope_type, scope_id) DO UPDATE SET last_status = 'error',
         last_error = EXCLUDED.last_error, updated_at = now()`,
      [user.id, scope, id, spreadsheetId, spreadsheetId ? `https://docs.google.com/spreadsheets/d/${spreadsheetId}` : '', safeMessage],
    );
    res.status(502).json({ error: safeMessage });
  }
}));


app.get('/api/progress/chart', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const groupId = Number(req.query.groupId);
  const classId = Number(req.query.classId);
  let groupIds: number[] = [];
  if (Number.isFinite(groupId) && groupId > 0) {
    if (!(await canAccessGroup(user, groupId))) {
      res.status(403).json({ error: 'Bạn không có quyền xem biểu đồ nhóm này.' });
      return;
    }
    groupIds = [groupId];
  } else if (Number.isFinite(classId) && classId > 0) {
    if (user.role !== 'lecturer') {
      res.status(403).json({ error: 'Chỉ giảng viên phụ trách lớp mới xem biểu đồ lớp.' });
      return;
    }
    const rows = await queryAll(
      'SELECT g.id FROM groups g JOIN classes c ON c.id = g.class_id WHERE g.class_id = $1 AND c.lecturer_id = $2',
      [classId, user.id],
    ) as Array<{ id: number }>;
    groupIds = rows.map((r) => r.id);
    if (groupIds.length === 0) { res.json({ points: [] }); return; }
  } else {
    groupIds = await getAccessibleGroupIds(user);
    if (groupIds.length === 0) { res.json({ points: [] }); return; }
  }
  for (const gid of groupIds) await recordGroupSnapshot(gid);
  const ph = placeholders(groupIds.length);
  const points = await queryAll(
    `SELECT recorded_date AS date,
            ROUND(AVG(progress_percent))::INTEGER AS progress_percent,
            ROUND(AVG(approved_percent))::INTEGER AS approved_percent,
            SUM(overdue_count)::INTEGER AS overdue_count
     FROM group_progress_snapshots WHERE group_id IN (${ph})
       AND recorded_date >= CURRENT_DATE - interval '56 days'
     GROUP BY recorded_date ORDER BY recorded_date ASC`,
    [...groupIds],
  );
  res.json({ points });
}));

app.get('/api/progress/export.pdf', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const groupId = Number(req.query.groupId);
  const classId = Number(req.query.classId);
  const exportedAt = new Date().toLocaleString('vi-VN');
  let title = 'Báo cáo tiến độ DATAHUB';
  const sections: Array<{ heading?: string; lines: string[] }> = [];

  if (Number.isFinite(classId) && classId > 0) {
    if (!(await scoreScopeAllowed(user, 'class', classId))) {
      res.status(403).json({ error: 'Bạn không có quyền xuất tiến độ lớp này.' });
      return;
    }
    const cls = (await queryOne('SELECT name FROM classes WHERE id = $1', [classId])) as { name: string } | undefined;
    const groups = (await queryAll(
      `SELECT g.name, COALESCE(gp.task_count,0) AS task_count, COALESCE(gp.progress_percent,0) AS progress_percent,
              COALESCE(gp.approved_percent,0) AS approved_percent, COALESCE(gp.overdue_count,0) AS overdue_count
       FROM groups g LEFT JOIN group_progress gp ON gp.group_id = g.id
       WHERE g.class_id = $1 ORDER BY g.name ASC`,
      [classId],
    )) as Array<Record<string, unknown>>;
    title = `Báo cáo tiến độ lớp: ${cls?.name || `#${classId}`}`;
    sections.push({
      heading: `Danh sách nhóm (${groups.length})`,
      lines: groups.map(
        (g) =>
          `- ${String(g.name)}: tiến độ ${g.progress_percent}%, đã duyệt ${g.approved_percent}%, số việc ${g.task_count}, quá hạn ${g.overdue_count}`,
      ),
    });
  } else if (Number.isFinite(groupId) && groupId > 0) {
    if (!(await canAccessGroup(user, groupId))) {
      res.status(403).json({ error: 'Bạn không có quyền xuất tiến độ nhóm này.' });
      return;
    }
    const grp = (await queryOne('SELECT name FROM groups WHERE id = $1', [groupId])) as { name: string } | undefined;
    const rows = await fetchScoreRows('group', groupId);
    const members = await fetchGroupMembers([groupId]);
    const summary = computeScoreSummary(rows, members);
    title = `Báo cáo tiến độ nhóm: ${grp?.name || `#${groupId}`}`;
    sections.push({
      heading: 'Tổng hợp dự án',
      lines: summary.projects.map(
        (p) => `- ${p.projectName}: tiến độ ${p.groupPercent}%, điểm nhóm ${p.groupScore}${p.lecturerScore !== null ? ' (GV)' : ''}, trọng số nhập ${p.totalWeight}%`,
      ),
    });
    if (summary.students.length > 0) {
      sections.push({
        heading: 'Điểm cá nhân theo độ đóng góp',
        lines: summary.students.map(
          (s) => `- ${s.studentCode ? `${s.studentCode} - ` : ''}${s.fullName}: đóng góp ${s.contributionPercent}%, chất lượng ${s.qualityPercent}%, điểm ${s.score}`,
        ),
      });
    }
    sections.push({
      heading: `Chi tiết nhiệm vụ (${rows.length})`,
      lines: rows.map((r) => {
        const v = scoreRowView(r, summary.effectiveWeights.get(r.task_id));
        const lateText = v.late ? ` - trễ ${v.lateMinutes} phút` : '';
        return `- [${v.taskCode || '-'}] ${v.title}: ${v.evaluatedPercent ?? '-'}% (trọng số ${v.effectiveWeightPercent}%) - ${v.studentCode} ${v.assigneeName}${lateText}`;
      }),
    });
  } else {
    res.status(400).json({ error: 'Thiếu groupId hoặc classId.' });
    return;
  }

  const pdf = await buildVietnamesePdf({ title, subtitle: `Xuất lúc: ${exportedAt}`, sections });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="datahub-tien-do-${new Date().toISOString().slice(0, 10)}.pdf"`);
  res.send(pdf);
}));
}
