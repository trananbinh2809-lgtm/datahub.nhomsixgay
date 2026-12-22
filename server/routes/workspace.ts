import type express from 'express';
import { authenticate, canAccessGroup, canContributeToGroup, canLeadGroup, getAccessibleGroupIds, type AuthedRequest } from '../auth.ts';
import { logActivity, queryAll, queryOne, queryRun, withTransaction } from '../db.ts';
import { asyncHandler, idsFromBody, placeholders } from '../http.ts';
import { countRows, dueInstantMs, formatDueForNotify, normalizeDueDate, notifyUsers } from '../shared.ts';

export function registerWorkspaceRoutes(app: express.Express): void {
app.get('/api/dashboard', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const groupIds = await getAccessibleGroupIds(user);

  if (groupIds.length === 0) {
    res.json({
      stats: {
        totalGroups: 0,
        totalProjects: 0,
        totalMembers: 0,
        totalTasks: 0,
        totalFiles: 0,
        totalVersions: 0,
        inProgressTasks: 0,
        completedTasks: 0,
        overdueTasks: 0,
        totalStorageBytes: 0,
      },
      recentActivities: [],
      upcomingDeadlines: [],
    });
    return;
  }

  const ph = placeholders(groupIds.length);
  const phAfterToday = placeholders(groupIds.length, 2);
  const todayIso = new Date().toISOString();

  const totalProjects = (
    await queryOne(`SELECT COUNT(*) as c FROM projects WHERE group_id IN (${ph})`, [...groupIds]) as { c: number }
  ).c;

  const totalMembers = (
    await queryOne(`SELECT COUNT(DISTINCT user_id) as c FROM group_members WHERE group_id IN (${ph})`, [...groupIds]) as { c: number }
  ).c;

  const taskStats = await queryOne(`SELECT
        COUNT(*) as "totalTasks",
        SUM(CASE WHEN t.status IN ('in_progress', 'submitted', 'needs_revision') THEN 1 ELSE 0 END) as "inProgressTasks",
        SUM(CASE WHEN t.status = 'approved' THEN 1 ELSE 0 END) as "completedTasks",
        SUM(CASE WHEN t.status != 'approved' AND (CASE WHEN length(t.due_date) = 10 THEN t.due_date || 'T23:59:59+07:00' ELSE t.due_date END)::timestamptz < $1::timestamptz THEN 1 ELSE 0 END) as "overdueTasks"
       FROM tasks t
       JOIN projects p ON p.id = t.project_id
       WHERE p.group_id IN (${phAfterToday})`, [todayIso, ...groupIds]) as {
    totalTasks: number;
    inProgressTasks: number | null;
    completedTasks: number | null;
    overdueTasks: number | null;
  };

  const totalFiles = (
    await queryOne(`SELECT COUNT(*) as c
         FROM file_assets fa
         JOIN projects p ON p.id = fa.project_id
         WHERE p.group_id IN (${ph})`, [...groupIds]) as { c: number }
  ).c;

  const versionStats = await queryOne(`SELECT COUNT(*) as "totalVersions", COALESCE(SUM(fv.file_size), 0) as "totalStorageBytes"
       FROM file_versions fv
       JOIN file_assets fa ON fa.id = fv.file_asset_id
       JOIN projects p ON p.id = fa.project_id
       WHERE p.group_id IN (${ph})`, [...groupIds]) as { totalVersions: number; totalStorageBytes: number };

  const recentActivities = await queryAll(`SELECT a.id, a.user_id, u.full_name as user_name, u.role as user_role, u.avatar_url as user_avatar,
              a.group_id, g.name as group_name,
              a.project_id, p.name as project_name,
              a.task_id, a.activity_type, a.description, a.target_type, a.target_id, a.target_label, a.created_at
       FROM activity_logs a
       JOIN users u ON u.id = a.user_id
       LEFT JOIN groups g ON g.id = a.group_id
       LEFT JOIN projects p ON p.id = a.project_id
       WHERE a.group_id IN (${ph}) OR a.group_id IS NULL
       ORDER BY a.id DESC
       LIMIT 12`, [...groupIds]);

  const upcomingDeadlines = await queryAll(`SELECT t.id, t.title, t.status, t.priority, t.progress_percent, t.due_date,
              p.id as project_id, p.name as project_name,
              u.full_name as assignee_name
       FROM tasks t
       JOIN projects p ON p.id = t.project_id
       LEFT JOIN users u ON u.id = t.assignee_id
       WHERE p.group_id IN (${ph}) AND t.status != 'approved'
         AND ($${groupIds.length + 1}::int = 0 OR t.assignee_id = $${groupIds.length + 2} OR t.assignee_id IS NULL)
       ORDER BY t.due_date ASC
       LIMIT 10`, [...groupIds, user.role === 'member' ? 1 : 0, user.id]);

  res.json({
    stats: {
      totalGroups: groupIds.length,
      totalProjects,
      totalMembers,
      totalTasks: taskStats.totalTasks || 0,
      totalFiles,
      totalVersions: versionStats.totalVersions || 0,
      inProgressTasks: taskStats.inProgressTasks || 0,
      completedTasks: taskStats.completedTasks || 0,
      overdueTasks: taskStats.overdueTasks || 0,
      totalStorageBytes: versionStats.totalStorageBytes || 0,
    },
    recentActivities,
    upcomingDeadlines,
  });
}));

// ============================================================================
// GROUPS & DIRECTORY
// ============================================================================
app.get('/api/users/directory', authenticate, asyncHandler(async (_req: AuthedRequest, res) => {
  const users = await queryAll(`SELECT id, full_name, email, role, student_code, avatar_url, is_active
       FROM users
       WHERE is_active = 1
       ORDER BY full_name ASC`, []);
  res.json({ users });
}));

app.get('/api/projects', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const groupIds = await getAccessibleGroupIds(user);
  if (groupIds.length === 0) {
    res.json({ projects: [] });
    return;
  }

  const ph = placeholders(groupIds.length);
  const projects = await queryAll(`SELECT p.*, g.name as group_name, g.course_code, u.full_name as creator_name,
              (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id) as task_count,
              (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status = 'approved') as completed_task_count,
              (SELECT COUNT(*) FROM file_assets fa WHERE fa.project_id = p.id) as file_count
       FROM projects p
       JOIN groups g ON g.id = p.group_id
       JOIN users u ON u.id = p.created_by
       WHERE p.group_id IN (${ph})
       ORDER BY p.id DESC`, [...groupIds]) as Array<Record<string, unknown>>;

  const memberStmt = `
    SELECT pm.role_in_project, u.id, u.full_name, u.email, u.role, u.student_code, u.avatar_url
    FROM project_members pm
    JOIN users u ON u.id = pm.user_id
    WHERE pm.project_id = $1
  `;

  res.json({
    projects: await Promise.all(
      projects.map(async (p) => ({
        ...p,
        members: await queryAll(memberStmt, [p.id as number]),
      })),
    ),
  });
}));

app.post('/api/projects', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const groupId = Number(req.body?.groupId);
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
  const startDate = typeof req.body?.startDate === 'string' && req.body.startDate ? req.body.startDate : new Date().toISOString().slice(0, 10);
  const dueDate = normalizeDueDate(req.body?.dueDate, '2026-12-31T23:59:59+07:00');

  if (!Number.isFinite(groupId) || user.role !== 'leader' || !(await canLeadGroup(user, groupId))) {
    res.status(403).json({ error: 'Chỉ trưởng nhóm mới tạo được dự án.' });
    return;
  }
  if (!name || name.length < 3) {
    res.status(400).json({ error: 'Tên dự án phải có ít nhất 3 ký tự.' });
    return;
  }

  const projectId = Number(
    (await queryRun(`INSERT INTO projects (group_id, name, description, status, start_date, due_date, created_by)
         VALUES ($1, $2, $3, 'active', $4, $5, $6) RETURNING id`, [groupId, name, description, startDate, dueDate, user.id])).lastInsertRowid,
  );

  // Sync existing group members into the new project
  const gMembers = await queryAll('SELECT user_id, group_role FROM group_members WHERE group_id = $1', [groupId]) as Array<{ user_id: number; group_role: string }>;
  const insertPM = 'INSERT INTO project_members (project_id, user_id, role_in_project) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING';
  await queryRun(insertPM, [projectId, user.id, 'leader']);
  for (const gm of gMembers) {
    await queryRun(insertPM, [projectId, gm.user_id, gm.group_role]);
  }

  await logActivity({
    userId: user.id,
    groupId,
    projectId,
    activityType: 'create_project',
    description: `Khởi tạo dự án "${name}"`,
    targetType: 'project',
    targetId: projectId,
    targetLabel: name,
  });

  res.status(201).json({ id: projectId, name, groupId });
}));

app.post('/api/projects/:projectId/members', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const projectId = Number(req.params.projectId);
  const targetUserId = Number(req.body?.userId);

  const project = await queryOne('SELECT id, group_id, name FROM projects WHERE id = $1', [projectId]) as
    | { id: number; group_id: number; name: string }
    | undefined;
  if (!project) {
    res.status(404).json({ error: 'Không tìm thấy dự án.' });
    return;
  }
  if (!(await canLeadGroup(user, project.group_id))) {
    res.status(403).json({ error: 'Chỉ Trưởng nhóm hoặc Quản trị viên mới có quyền thêm thành viên vào dự án.' });
    return;
  }

  const target = await queryOne('SELECT id, full_name FROM users WHERE id = $1', [targetUserId]) as
    | { id: number; full_name: string }
    | undefined;
  if (!target) {
    res.status(404).json({ error: 'Không tìm thấy thành viên.' });
    return;
  }

  await queryRun(`INSERT INTO group_members (group_id, user_id, group_role) VALUES ($1, $2, 'member') ON CONFLICT DO NOTHING`, [project.group_id, targetUserId]);
  await queryRun(`INSERT INTO project_members (project_id, user_id, role_in_project) VALUES ($1, $2, 'member') ON CONFLICT DO NOTHING`, [projectId, targetUserId]);

  await logActivity({
    userId: user.id,
    groupId: project.group_id,
    projectId,
    activityType: 'invite_member',
    description: `Thêm ${target.full_name} vào dự án "${project.name}"`,
    targetType: 'project',
    targetId: projectId,
    targetLabel: project.name,
  });

  res.status(201).json({ ok: true });
}));

// ============================================================================
// TASKS & COMMENTS
// ============================================================================
app.get('/api/tasks', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const groupIds = await getAccessibleGroupIds(user);
  if (groupIds.length === 0) {
    res.json({ tasks: [] });
    return;
  }

  const ph = placeholders(groupIds.length);
  const projectId = req.query.projectId ? Number(req.query.projectId) : null;
  const status = typeof req.query.status === 'string' && req.query.status !== 'all' ? req.query.status : null;
  const assigneeId = req.query.assigneeId ? Number(req.query.assigneeId) : null;
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

  const where: string[] = [`p.group_id IN (${ph})`];
  const params: Array<string | number> = [...groupIds];

  if (projectId && Number.isFinite(projectId)) {
    where.push(`t.project_id = $${params.length + 1}`);
    params.push(projectId);
  }
  if (status) {
    where.push(`t.status = $${params.length + 1}`);
    params.push(status);
  }
  if (assigneeId && Number.isFinite(assigneeId)) {
    where.push(`t.assignee_id = $${params.length + 1}`);
    params.push(assigneeId);
  }
  if (search) {
    where.push(`(t.title ILIKE $${params.length + 1} OR t.description ILIKE $${params.length + 2})`);
    params.push(`%${search}%`, `%${search}%`);
  }

  const tasks = await queryAll(`SELECT t.*, p.name as project_name, p.group_id, g.name as group_name,
              au.full_name as assignee_name, au.avatar_url as assignee_avatar,
              cu.full_name as creator_name,
              ap.full_name as approver_name,
              (SELECT COUNT(*) FROM file_assets fa WHERE fa.task_id = t.id) as file_count,
              (SELECT COUNT(*) FROM task_comments tc WHERE tc.task_id = t.id) as comment_count
       FROM tasks t
       JOIN projects p ON p.id = t.project_id
       JOIN groups g ON g.id = p.group_id
       LEFT JOIN users au ON au.id = t.assignee_id
       JOIN users cu ON cu.id = t.created_by
       LEFT JOIN users ap ON ap.id = t.approved_by
       WHERE ${where.join(' AND ')}
       ORDER BY t.due_date ASC, t.id DESC`, [...params]);

  res.json({ tasks });
}));

// Chuẩn hóa hạn nộp: nhận datetime-local (giờ Asia/Bangkok) hoặc ISO kèm múi giờ;
// dữ liệu cũ chỉ có ngày được hiểu là 23:59:59 giờ Hà Nội hôm đó.

app.post('/api/tasks', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const projectId = Number(req.body?.projectId);
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
  let assigneeId = req.body?.assigneeId ? Number(req.body.assigneeId) : null;
  const assigneeStudentCode = typeof req.body?.assigneeStudentCode === 'string' ? req.body.assigneeStudentCode.trim() : '';
  const taskCode = typeof req.body?.taskCode === 'string' ? req.body.taskCode.trim().toUpperCase() : '';
  const weightPercent = Number(req.body?.weightPercent) || 0;
  // Ưu tiên đã bỏ khỏi giao diện; cột cũ giữ mặc định để không phá dữ liệu.
  const priority = 'medium';
  const dueDate = normalizeDueDate(req.body?.dueDate, '2026-12-30T23:59:59+07:00');
  if (Number.isNaN(dueInstantMs(dueDate))) {
    res.status(400).json({ error: 'Thời hạn không hợp lệ.' });
    return;
  }

  // Giảng viên giao bài chỉ chọn nhóm: tự gắn dự án của nhóm, chưa có thì tự tạo.
  let resolvedProjectId = projectId;
  const requestedGroupId = Number(req.body?.groupId);
  if ((!Number.isFinite(resolvedProjectId) || resolvedProjectId <= 0) && Number.isFinite(requestedGroupId) && requestedGroupId > 0) {
    const group = await queryOne(
      `SELECT g.id, g.name, c.name AS class_name FROM groups g
       LEFT JOIN classes c ON c.id = g.class_id WHERE g.id = $1`,
      [requestedGroupId],
    ) as { id: number; name: string; class_name: string | null } | undefined;
    if (!group) {
      res.status(404).json({ error: 'Không tìm thấy nhóm nhận bài.' });
      return;
    }
    if (user.role !== 'leader' || !(await canLeadGroup(user, requestedGroupId))) {
      res.status(403).json({ error: 'Chỉ trưởng nhóm mới tạo/quản lý được nhiệm vụ. Giảng viên chỉ xem.' });
      return;
    }
    const existing = await queryOne(
      'SELECT id FROM projects WHERE group_id = $1 ORDER BY id DESC LIMIT 1', [requestedGroupId],
    ) as { id: number } | undefined;
    if (existing) {
      resolvedProjectId = existing.id;
    } else {
      const projectName = group.class_name ? `Bài tập ${group.class_name}` : `Bài tập ${group.name}`;
      resolvedProjectId = Number(
        (await queryRun(
          `INSERT INTO projects (group_id, name, description, status, start_date, due_date, created_by)
           VALUES ($1, $2, '', 'active', $3, $4, $5) RETURNING id`,
          [requestedGroupId, projectName, new Date().toISOString().slice(0, 10), dueDate, user.id],
        )).lastInsertRowid,
      );
      const gMembers = await queryAll(
        'SELECT user_id, group_role FROM group_members WHERE group_id = $1', [requestedGroupId],
      ) as Array<{ user_id: number; group_role: string }>;
      for (const gm of gMembers) {
        await queryRun(
          'INSERT INTO project_members (project_id, user_id, role_in_project) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
          [resolvedProjectId, gm.user_id, gm.group_role],
        );
      }
    }
  }

  const project = await queryOne('SELECT id, group_id, name FROM projects WHERE id = $1', [resolvedProjectId]) as
    | { id: number; group_id: number; name: string }
    | undefined;

  if (!project) {
    res.status(404).json({ error: 'Không tìm thấy dự án.' });
    return;
  }

  if (user.role !== 'leader' || !(await canLeadGroup(user, project.group_id))) {
    res.status(403).json({ error: 'Chỉ trưởng nhóm mới tạo/quản lý được nhiệm vụ. Giảng viên chỉ xem.' });
    return;
  }

  if (!title || title.length < 3) {
    res.status(400).json({ error: 'Tiêu đề nhiệm vụ phải có ít nhất 3 ký tự.' });
    return;
  }
  if (weightPercent < 0 || weightPercent > 100) {
    res.status(400).json({ error: 'Trọng số phải từ 0 đến 100%.' });
    return;
  }
  if (!assigneeId && assigneeStudentCode) {
    const target = await queryOne(
      `SELECT u.id FROM users u JOIN group_members gm ON gm.user_id = u.id
       WHERE gm.group_id = $1 AND lower(u.student_code) = lower($2)`,
      [project.group_id, assigneeStudentCode],
    ) as { id: number } | undefined;
    if (!target) {
      res.status(400).json({ error: 'Mã sinh viên phụ trách không thuộc nhóm này.' });
      return;
    }
    assigneeId = target.id;
  }
  let finalTaskCode = taskCode;
  if (!finalTaskCode) {
    const countRow = await queryOne('SELECT COUNT(*) AS c FROM tasks WHERE project_id = $1', [resolvedProjectId]) as { c: number };
    finalTaskCode = `NV${String((Number(countRow.c) || 0) + 1).padStart(2, '0')}`;
  }
  const dupCode = await queryOne(
    'SELECT id FROM tasks WHERE project_id = $1 AND lower(task_code) = lower($2)', [resolvedProjectId, finalTaskCode],
  );
  if (dupCode) {
    res.status(400).json({ error: `Mã nhiệm vụ ${finalTaskCode} đã tồn tại trong dự án.` });
    return;
  }

  const taskId = Number(
    (await queryRun(`INSERT INTO tasks (project_id, title, description, assignee_id, created_by, status, priority, progress_percent, due_date, task_code, weight_percent)
         VALUES ($1, $2, $3, $4, $5, 'todo', $6, 0, $7, $8, $9) RETURNING id`,
      [resolvedProjectId, title, description, assigneeId, user.id, priority, dueDate, finalTaskCode, weightPercent])).lastInsertRowid,
  );
  if (assigneeId && assigneeId !== user.id) {
    await notifyUsers([assigneeId], 'task_assigned', 'Nhiệm vụ mới', `${finalTaskCode} · ${title} · hạn ${formatDueForNotify(dueDate)}`, 'tasks', user.id);
  } else if (!assigneeId) {
    const members = await queryAll(
      'SELECT user_id FROM group_members WHERE group_id = $1', [project.group_id],
    ) as Array<{ user_id: number }>;
    await notifyUsers(
      members.map((m) => m.user_id).filter((id) => id !== user.id),
      'task_assigned', (user.role as string) === 'lecturer' ? 'Bài tập mới' : 'Nhiệm vụ mới',
      `${title} · hạn ${formatDueForNotify(dueDate)}`, 'tasks',
    );
  }

  await logActivity({
    userId: user.id,
    groupId: project.group_id,
    projectId: resolvedProjectId,
    taskId,
    activityType: 'create_task',
    description: `Tạo nhiệm vụ "${title}" trong dự án ${project.name}`,
    targetType: 'task',
    targetId: taskId,
    targetLabel: title,
  });

  res.status(201).json({ id: taskId, title, projectId: resolvedProjectId, groupId: project.group_id, taskCode: finalTaskCode, weightPercent });
}));

app.patch('/api/tasks/:taskId', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const taskId = Number(req.params.taskId);

  const task = await queryOne(`SELECT t.*, p.group_id, p.name as project_name
       FROM tasks t
       JOIN projects p ON p.id = t.project_id
       WHERE t.id = $1`, [taskId]) as
    | {
        id: number;
        project_id: number;
        group_id: number;
        project_name: string;
        title: string;
        description: string;
        assignee_id: number | null;
        status: string;
        progress_percent: number;
        due_date: string;
        priority: string;
      }
    | undefined;

  if (!task) {
    res.status(404).json({ error: 'Không tìm thấy nhiệm vụ.' });
    return;
  }

  if (!(await canContributeToGroup(user, task.group_id))) {
    res.status(403).json({ error: 'Bạn không có quyền chỉnh sửa nhiệm vụ trong nhóm này.' });
    return;
  }

  const isLeader = await canLeadGroup(user, task.group_id);
  const action = typeof req.body?.action === 'string' ? req.body.action : '';

  if (['claim', 'unclaim', 'submit'].includes(action) && user.role !== 'leader' && user.role !== 'member') {
    res.status(403).json({ error: 'Chỉ thành viên nhóm mới chọn/nộp nhiệm vụ. Giảng viên chỉ xem.' }); return;
  }

  if (action === 'claim') {
    if (task.assignee_id === user.id) { res.json({ ok: true }); return; }
    if (['submitted', 'approved'].includes(task.status)) {
      res.status(409).json({ error: 'Nhiệm vụ đã nộp/duyệt, không chọn lại được.' }); return;
    }
    const claimed = await queryRun(`UPDATE tasks SET assignee_id = $1, status = CASE WHEN status = 'todo' THEN 'in_progress' ELSE status END, updated_at = now() WHERE id = $2 AND assignee_id IS NULL`, [user.id, taskId]);
    if (!claimed.rowCount) {
      const holder = await queryOne('SELECT u.full_name FROM tasks t JOIN users u ON u.id = t.assignee_id WHERE t.id = $1', [taskId]) as { full_name: string } | undefined;
      res.status(409).json({ error: holder ? `Nhiệm vụ đã có người chọn: ${holder.full_name}.` : 'Nhiệm vụ đã có người chọn.' });
      return;
    }
    await logActivity({
      userId: user.id,
      groupId: task.group_id,
      projectId: task.project_id,
      taskId,
      activityType: 'claim_task',
      description: `${user.fullName} nhận thực hiện nhiệm vụ "${task.title}"`,
      targetType: 'task',
      targetId: taskId,
      targetLabel: task.title,
    });
    res.json({ ok: true });
    return;
  }

  if (action === 'unclaim') {
    if (task.assignee_id !== user.id) {
      res.status(403).json({ error: 'Chỉ người đang làm mới hủy chọn được nhiệm vụ này.' }); return;
    }
    if (['submitted', 'approved'].includes(task.status)) {
      res.status(409).json({ error: 'Đã nộp bài thì không hủy chọn được; hãy liên hệ trưởng nhóm.' }); return;
    }
    await queryRun(`UPDATE tasks SET assignee_id = NULL, status = 'todo', progress_percent = 0, updated_at = now() WHERE id = $1 AND assignee_id = $2`, [taskId, user.id]);
    await logActivity({
      userId: user.id, groupId: task.group_id, projectId: task.project_id, taskId,
      activityType: 'unclaim_task',
      description: `${user.fullName} hủy chọn nhiệm vụ "${task.title}", nhiệm vụ trống lại cho thành viên khác`,
      targetType: 'task', targetId: taskId, targetLabel: task.title,
    });
    res.json({ ok: true });
    return;
  }

  if (action === 'submit') {
    const dueEnd = dueInstantMs(task.due_date);
    const lateMinutes = Math.max(0, Math.floor((Date.now() - dueEnd) / 60000));
    await queryRun(
      `UPDATE tasks SET status = 'submitted', progress_percent = GREATEST(progress_percent, 90),
         submitted_at = now(), late_minutes = $2, updated_at = now() WHERE id = $1`,
      [taskId, lateMinutes],
    );
    const leaders = await queryAll(
      "SELECT user_id FROM group_members WHERE group_id = $1 AND group_role = 'leader'", [task.group_id],
    ) as Array<{ user_id: number }>;
    await notifyUsers(leaders.map((l) => l.user_id).filter((id) => id !== user.id),
      'task_submitted', 'Có bài nộp mới',
      `${task.title}${lateMinutes > 0 ? ` · trễ ${lateMinutes} phút` : ' · đúng hạn'}`, 'tasks');
    await logActivity({
      userId: user.id,
      groupId: task.group_id,
      projectId: task.project_id,
      taskId,
      activityType: 'submit_task',
      description: `${user.fullName} nộp bài cho nhiệm vụ "${task.title}"`,
      targetType: 'task',
      targetId: taskId,
      targetLabel: task.title,
    });
    res.json({ ok: true });
    return;
  }

  if (action === 'approve') {
    if (!isLeader) {
      res.status(403).json({ error: 'Chỉ Trưởng nhóm hoặc Quản trị viên mới có quyền duyệt nhiệm vụ.' });
      return;
    }
    await queryRun(`UPDATE tasks SET status = 'approved', progress_percent = 100, approved_by = $1, approved_at = now(), updated_at = now() WHERE id = $2`, [user.id, taskId]);
    await logActivity({
      userId: user.id,
      groupId: task.group_id,
      projectId: task.project_id,
      taskId,
      activityType: 'approve_task',
      description: `Trưởng nhóm ${user.fullName} đã duyệt hoàn thành nhiệm vụ "${task.title}"`,
      targetType: 'task',
      targetId: taskId,
      targetLabel: task.title,
    });
    res.json({ ok: true });
    return;
  }

  if (action === 'request_revision') {
    if (!isLeader) {
      res.status(403).json({ error: 'Chỉ Trưởng nhóm mới có quyền yêu cầu chỉnh sửa.' });
      return;
    }
    await queryRun(`UPDATE tasks SET status = 'needs_revision', updated_at = now() WHERE id = $1`, [taskId]);
    await logActivity({
      userId: user.id,
      groupId: task.group_id,
      projectId: task.project_id,
      taskId,
      activityType: 'approve_task',
      description: `Trưởng nhóm ${user.fullName} yêu cầu chỉnh sửa nhiệm vụ "${task.title}"`,
      targetType: 'task',
      targetId: taskId,
      targetLabel: task.title,
    });
    res.json({ ok: true });
    return;
  }

  // General field update
  const nextStatus =
    typeof req.body?.status === 'string' &&
    ['todo', 'in_progress', 'submitted', 'approved', 'needs_revision'].includes(req.body.status)
      ? req.body.status
      : task.status;

  if (nextStatus === 'approved' && !isLeader) {
    res.status(403).json({ error: 'Chỉ Trưởng nhóm hoặc Quản trị viên mới có thể duyệt trạng thái hoàn thành.' });
    return;
  }

  const nextProgress =
    typeof req.body?.progressPercent === 'number'
      ? Math.max(0, Math.min(100, Math.round(req.body.progressPercent)))
      : task.progress_percent;

  const nextAssignee =
    isLeader && req.body?.assigneeId !== undefined
      ? req.body.assigneeId
        ? Number(req.body.assigneeId)
        : null
      : task.assignee_id;

  const nextTitle = isLeader && typeof req.body?.title === 'string' && req.body.title.trim() ? req.body.title.trim() : task.title;
  const nextDueDate = isLeader && typeof req.body?.dueDate === 'string' && req.body.dueDate ? normalizeDueDate(req.body.dueDate, task.due_date) : task.due_date;
  const taskExtra = task as unknown as { task_code?: string; weight_percent?: number; evaluated_percent?: number | null };
  const nextWeight = isLeader && req.body?.weightPercent !== undefined
    ? Math.max(0, Math.min(100, Number(req.body.weightPercent) || 0))
    : Number(taskExtra.weight_percent) || 0;
  const nextCode = isLeader && typeof req.body?.taskCode === 'string' && req.body.taskCode.trim()
    ? req.body.taskCode.trim().toUpperCase() : (taskExtra.task_code || '');

  await queryRun(`UPDATE tasks
     SET title = $1, assignee_id = $2, status = $3, progress_percent = $4, due_date = $5,
         weight_percent = $6, task_code = $7, updated_at = now()
     WHERE id = $8`, [nextTitle, nextAssignee, nextStatus, nextProgress, nextDueDate, nextWeight, nextCode, taskId]);
  if (isLeader && nextWeight !== (Number(taskExtra.weight_percent) || 0)) {
    await queryRun(
      `INSERT INTO task_evaluations (task_id, evaluator_id, old_percent, new_percent, old_weight, new_weight, note)
       VALUES ($1,$2,$3,$3,$4,$5,$6)`,
      [taskId, user.id, taskExtra.evaluated_percent ?? null,
       Number(taskExtra.weight_percent) || 0, nextWeight, 'Đổi trọng số'],
    );
  }

  await logActivity({
    userId: user.id,
    groupId: task.group_id,
    projectId: task.project_id,
    taskId,
    activityType: nextStatus === 'submitted' ? 'submit_task' : 'complete_task',
    description: `Cập nhật tiến độ nhiệm vụ "${nextTitle}" (${nextProgress}%, trạng thái: ${nextStatus})`,
    targetType: 'task',
    targetId: taskId,
    targetLabel: nextTitle,
  });

  res.json({ ok: true });
}));

app.get('/api/tasks/:taskId/comments', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const taskId = Number(req.params.taskId);
  const task = await queryOne('SELECT t.id, p.group_id FROM tasks t JOIN projects p ON p.id = t.project_id WHERE t.id = $1', [taskId]) as { id: number; group_id: number } | undefined;

  if (!task) {
    res.status(404).json({ error: 'Không tìm thấy nhiệm vụ.' });
    return;
  }
  if (!(await canAccessGroup(user, task.group_id))) {
    res.status(403).json({ error: 'Không có quyền truy cập nhóm này.' });
    return;
  }

  const comments = await queryAll(`SELECT tc.*, u.full_name as user_name, u.role as user_role, u.avatar_url as user_avatar
       FROM task_comments tc
       JOIN users u ON u.id = tc.user_id
       WHERE tc.task_id = $1
       ORDER BY tc.id ASC`, [taskId]);

  res.json({ comments });
}));

app.post('/api/tasks/:taskId/comments', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const taskId = Number(req.params.taskId);
  const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';

  if (!content) {
    res.status(400).json({ error: 'Nội dung bình luận không được để trống.' });
    return;
  }

  const task = await queryOne('SELECT t.id, t.title, t.project_id, p.group_id FROM tasks t JOIN projects p ON p.id = t.project_id WHERE t.id = $1', [taskId]) as { id: number; title: string; project_id: number; group_id: number } | undefined;

  if (!task) {
    res.status(404).json({ error: 'Không tìm thấy nhiệm vụ.' });
    return;
  }
  if (!(await canAccessGroup(user, task.group_id))) {
    res.status(403).json({ error: 'Không có quyền truy cập nhóm này.' });
    return;
  }

  const commentId = Number(
    (await queryRun('INSERT INTO task_comments (task_id, user_id, content) VALUES ($1, $2, $3) RETURNING id', [taskId, user.id, content])).lastInsertRowid,
  );

  await logActivity({
    userId: user.id,
    groupId: task.group_id,
    projectId: task.project_id,
    taskId,
    activityType: 'comment',
    description: `${user.fullName} viết bình luận trên nhiệm vụ "${task.title}"`,
    targetType: 'task',
    targetId: taskId,
    targetLabel: task.title,
  });

  res.status(201).json({ id: commentId });
}));

app.get('/api/activities', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const groupIds = await getAccessibleGroupIds(user);
  if (groupIds.length === 0) {
    res.json({ activities: [] });
    return;
  }

  const ph = placeholders(groupIds.length);
  const projectId = req.query.projectId ? Number(req.query.projectId) : null;
  const userId = req.query.userId ? Number(req.query.userId) : null;
  const activityType = typeof req.query.activityType === 'string' && req.query.activityType !== 'all' ? req.query.activityType : null;

  const where: string[] = [`(a.group_id IN (${ph}) OR a.group_id IS NULL)`];
  const params: Array<string | number> = [...groupIds];

  if (projectId && Number.isFinite(projectId)) {
    where.push(`a.project_id = $${params.length + 1}`);
    params.push(projectId);
  }
  if (userId && Number.isFinite(userId)) {
    where.push(`a.user_id = $${params.length + 1}`);
    params.push(userId);
  }
  if (activityType) {
    where.push(`a.activity_type = $${params.length + 1}`);
    params.push(activityType);
  }

  const activities = await queryAll(`SELECT a.*, u.full_name as user_name, u.role as user_role, u.avatar_url as user_avatar,
              g.name as group_name, p.name as project_name, t.title as task_title
       FROM activity_logs a
       JOIN users u ON u.id = a.user_id
       LEFT JOIN groups g ON g.id = a.group_id
       LEFT JOIN projects p ON p.id = a.project_id
       LEFT JOIN tasks t ON t.id = a.task_id
       WHERE ${where.join(' AND ')}
       ORDER BY a.id DESC
       LIMIT 200`, [...params]);

  res.json({ activities });
}));

// ============================================================================
// MEMBER CONTRIBUTIONS
// ============================================================================
app.get('/api/members/contributions', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const groupIds = await getAccessibleGroupIds(user);
  if (groupIds.length === 0) {
    res.json({ members: [] });
    return;
  }

  const ph = placeholders(groupIds.length);
  const todayIso = new Date().toISOString();

  const members = await queryAll(`SELECT DISTINCT u.id, u.full_name, u.email, u.role, u.student_code, u.avatar_url
       FROM users u
       JOIN group_members gm ON gm.user_id = u.id
       WHERE gm.group_id IN (${ph}) AND u.is_active = 1
       ORDER BY u.full_name ASC`, [...groupIds]) as Array<{
    id: number;
    full_name: string;
    email: string;
    role: string;
    student_code: string;
    avatar_url: string;
  }>;

  const phAfterTwo = placeholders(groupIds.length, 3);
  const phAfterOne = placeholders(groupIds.length, 2);
  const taskAggStmt = `
    SELECT
      COUNT(*) as assigned_tasks,
      SUM(CASE WHEN t.status = 'approved' THEN 1 ELSE 0 END) as completed_tasks,
      SUM(CASE WHEN t.status != 'approved' AND (CASE WHEN length(t.due_date) = 10 THEN t.due_date || 'T23:59:59+07:00' ELSE t.due_date END)::timestamptz < $1::timestamptz THEN 1 ELSE 0 END) as overdue_tasks,
      COALESCE(AVG(t.progress_percent), 0) as avg_progress
    FROM tasks t
    JOIN projects p ON p.id = t.project_id
    WHERE t.assignee_id = $2 AND p.group_id IN (${ph})
  `;

  const fileAggStmt = `
    SELECT
      COUNT(DISTINCT fa.id) as uploaded_files,
      COUNT(fv.id) as created_versions,
      COALESCE(SUM(fv.file_size), 0) as total_bytes
    FROM file_versions fv
    JOIN file_assets fa ON fa.id = fv.file_asset_id
    JOIN projects p ON p.id = fa.project_id
    WHERE fv.uploaded_by = $1 AND p.group_id IN (${phAfterOne})
  `;

  const result = await Promise.all(members.map(async (m) => {
    const tStats = await queryOne(taskAggStmt, [todayIso, m.id, ...groupIds]) as {
      assigned_tasks: number;
      completed_tasks: number | null;
      overdue_tasks: number | null;
      avg_progress: number;
    };
    const fStats = await queryOne(fileAggStmt, [m.id, ...groupIds]) as {
      uploaded_files: number;
      created_versions: number;
      total_bytes: number;
    };
    const assigned = tStats.assigned_tasks || 0;
    const completed = tStats.completed_tasks || 0;
    const completionRate = assigned > 0 ? Math.round((completed / assigned) * 100) : Math.round(tStats.avg_progress || 0);

    return {
      ...m,
      assignedTasks: assigned,
      completedTasks: completed,
      overdueTasks: tStats.overdue_tasks || 0,
      uploadedFiles: fStats.uploaded_files || 0,
      createdVersions: fStats.created_versions || 0,
      totalBytes: fStats.total_bytes || 0,
      completionRate,
    };
  }));

  res.json({ members: result });
}));

app.get('/api/members/:userId/contributions', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const viewer = req.user!;
  const targetUserId = Number(req.params.userId);
  const groupIds = await getAccessibleGroupIds(viewer);

  if (!Number.isFinite(targetUserId) || groupIds.length === 0) {
    res.status(404).json({ error: 'Không tìm thấy thông tin thành viên.' });
    return;
  }

  const ph = placeholders(groupIds.length, 2);
  const member = await queryOne(`SELECT DISTINCT u.id, u.full_name, u.email, u.role, u.student_code, u.avatar_url, u.created_at
       FROM users u
       JOIN group_members gm ON gm.user_id = u.id
       WHERE u.id = $1 AND gm.group_id IN (${ph})`, [targetUserId, ...groupIds]) as Record<string, unknown> | undefined;

  if (!member) {
    res.status(403).json({ error: 'Bạn không có quyền xem hồ sơ thành viên ngoài nhóm của mình.' });
    return;
  }

  const tasks = await queryAll(`SELECT t.*, p.name as project_name
       FROM tasks t
       JOIN projects p ON p.id = t.project_id
       WHERE t.assignee_id = $1 AND p.group_id IN (${ph})
       ORDER BY t.due_date ASC`, [targetUserId, ...groupIds]);

  const versions = await queryAll(`SELECT fv.*, fa.logical_name, fa.extension, p.name as project_name, t.title as task_title
       FROM file_versions fv
       JOIN file_assets fa ON fa.id = fv.file_asset_id
       JOIN projects p ON p.id = fa.project_id
       LEFT JOIN tasks t ON t.id = fa.task_id
       WHERE fv.uploaded_by = $1 AND p.group_id IN (${ph})
       ORDER BY fv.id DESC`, [targetUserId, ...groupIds]);

  const activities = await queryAll(`SELECT a.*, p.name as project_name
       FROM activity_logs a
       LEFT JOIN projects p ON p.id = a.project_id
       WHERE a.user_id = $1 AND (a.group_id IN (${ph}) OR a.group_id IS NULL)
       ORDER BY a.id DESC
       LIMIT 50`, [targetUserId, ...groupIds]);

  res.json({ member, tasks, versions, activities });
}));

async function deleteTaskById(user: { id: number; role: string }, taskId: number): Promise<string | null> {
  const task = await queryOne(`SELECT t.id, t.title, t.created_by, p.group_id FROM tasks t JOIN projects p ON p.id=t.project_id WHERE t.id=$1`, [taskId]) as { id:number; title:string; created_by:number; group_id:number } | undefined;
  if (!task) return 'Không tìm thấy nhiệm vụ.';
  const allowed = (user.role === 'leader' && await canLeadGroup(user as never, task.group_id)) || (user.role === 'lecturer' && task.created_by === user.id);
  if (!allowed) return 'Chỉ trưởng nhóm của nhóm hoặc giảng viên giao bài mới xóa được nhiệm vụ này.';
  await withTransaction(async (tx) => {
    await tx.queryRun('DELETE FROM task_comments WHERE task_id=$1', [taskId]);
    await tx.queryRun('DELETE FROM task_evaluations WHERE task_id=$1', [taskId]);
    await tx.queryRun('UPDATE file_assets SET task_id=NULL WHERE task_id=$1', [taskId]);
    await tx.queryRun('DELETE FROM tasks WHERE id=$1', [taskId]);
  });
  return null;
}
app.delete('/api/tasks/:taskId', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const err = await deleteTaskById(req.user!, Number(req.params.taskId));
  if (err) { res.status(err.includes('Không tìm thấy') ? 404 : 403).json({ error: err }); return; }
  res.json({ ok: true });
}));
app.post('/api/tasks/delete-many', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const ids = idsFromBody(req); const errors: string[] = []; let deleted = 0;
  for (const id of ids) { const e = await deleteTaskById(req.user!, id); if (e) errors.push(`#${id}: ${e}`); else deleted++; }
  res.json({ ok: errors.length === 0, deleted, errors });
}));
async function deleteProjectById(user: { id: number; role: string }, projectId: number): Promise<string | null> {
  const pr = await queryOne('SELECT id, name, group_id FROM projects WHERE id=$1', [projectId]) as { id:number; name:string; group_id:number } | undefined;
  if (!pr) return 'Không tìm thấy dự án.';
  if (!(user.role === 'leader' && await canLeadGroup(user as never, pr.group_id))) return 'Chỉ trưởng nhóm của nhóm mới xóa được dự án.';
  const submitted = await countRows(`SELECT COUNT(*) AS c FROM tasks WHERE project_id=$1 AND status IN ('submitted','approved')`, [projectId]);
  if (submitted > 0) return `Dự án "${pr.name}" có ${submitted} nhiệm vụ đã nộp/duyệt nên không xóa được.`;
  await withTransaction(async (tx) => {
    const taskIds = (await tx.queryAll('SELECT id FROM tasks WHERE project_id=$1', [projectId])) as Array<{ id: number }>;
    for (const t of taskIds) {
      await tx.queryRun('DELETE FROM task_comments WHERE task_id=$1', [t.id]);
      await tx.queryRun('DELETE FROM task_evaluations WHERE task_id=$1', [t.id]);
      await tx.queryRun('UPDATE file_assets SET task_id=NULL WHERE task_id=$1', [t.id]);
      await tx.queryRun('DELETE FROM tasks WHERE id=$1', [t.id]);
    }
    await tx.queryRun('DELETE FROM project_members WHERE project_id=$1', [projectId]);
    await tx.queryRun('DELETE FROM projects WHERE id=$1', [projectId]);
  });
  return null;
}
app.delete('/api/projects/:projectId', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const err = await deleteProjectById(req.user!, Number(req.params.projectId));
  if (err) { res.status(err.includes('Không tìm thấy') ? 404 : 409).json({ error: err }); return; }
  res.json({ ok: true });
}));
app.post('/api/projects/delete-many', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const ids = idsFromBody(req); const errors: string[] = []; let deleted = 0;
  for (const id of ids) { const e = await deleteProjectById(req.user!, id); if (e) errors.push(`#${id}: ${e}`); else deleted++; }
  res.json({ ok: errors.length === 0, deleted, errors });
}));
}
