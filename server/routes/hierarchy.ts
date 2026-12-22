import crypto from 'node:crypto';
import type express from 'express';
import multer from 'multer';
import * as XLSX from 'xlsx';
import { authenticate, canLeadGroup, getAccessibleGroupIds, hashPassword, requireRole, type AuthedRequest } from '../auth.ts';
import { logActivity, queryAll, queryOne, queryRun, withTransaction } from '../db.ts';
import { asString, asyncHandler, idsFromBody, isPlaceholderEmail, isUniqueViolation, isValidEmail, PLACEHOLDER_EMAIL_DOMAIN, placeholders } from '../http.ts';
import { countRows, publicUser, USER_COLUMNS, type UserRow } from '../shared.ts';

// --- Cấp tài khoản (admin) -------------------------------------------------
type ProvisionRole = 'lecturer' | 'leader' | 'member';

interface NormalizedAccount {
  role: ProvisionRole;
  fullName: string;
  email: string;
  studentCode: string;
  password: string;
}

function normalizeProvisionRole(value: unknown): ProvisionRole | null {
  const role = asString(value).toLowerCase();
  if (role === 'lecturer' || role === 'leader' || role === 'member') return role;
  if (role === 'student') return 'member';
  return null;
}

function validateAccountInput(
  role: ProvisionRole,
  input: { fullName?: unknown; email?: unknown; studentCode?: unknown; password?: unknown },
): { account: NormalizedAccount | null; errors: string[] } {
  const errors: string[] = [];
  const fullName = asString(input.fullName);
  const emailInput = asString(input.email).toLowerCase();
  const studentCode = asString(input.studentCode);
  const passwordInput = typeof input.password === 'string' ? input.password : '';

  if (!fullName || fullName.length < 2) errors.push('Họ tên phải có ít nhất 2 ký tự.');

  let email = emailInput;
  if (role === 'lecturer') {
    if (!email) errors.push('Giảng viên bắt buộc có email (Gmail được cấp).');
    else if (!isValidEmail(email) || isPlaceholderEmail(email)) errors.push('Email giảng viên không hợp lệ.');
  } else {
    if (!studentCode) errors.push('Sinh viên bắt buộc có mã sinh viên.');
    else if (/\s/.test(studentCode)) errors.push('Mã sinh viên không được chứa khoảng trắng.');
    if (email && (!isValidEmail(email) || isPlaceholderEmail(email))) {
      errors.push('Gmail sinh viên không hợp lệ (có thể để trống).');
    }
    if (!email && studentCode) email = `${studentCode.toLowerCase()}${PLACEHOLDER_EMAIL_DOMAIN}`;
  }
  if (studentCode && /\s/.test(studentCode) && role === 'lecturer') {
    errors.push('Mã sinh viên không được chứa khoảng trắng.');
  }

  // Không còn mật khẩu mặc định: admin đặt mật khẩu ban đầu khi tạo tài
  // khoản (form tạo tài khoản, hoặc cột Mật khẩu trong file nhập Excel).
  if (!passwordInput) errors.push('Admin phải nhập mật khẩu ban đầu cho tài khoản.');

  if (errors.length > 0) return { account: null, errors };
  return { account: { role, fullName, email, studentCode, password: passwordInput }, errors };
}

async function findExistingAccount(email: string, studentCode: string): Promise<UserRow | undefined> {
  return (await queryOne(
    `SELECT ${USER_COLUMNS} FROM users
     WHERE lower(email) = $1
        OR ($2 <> '' AND lower(student_code) = lower($2))
     LIMIT 1`,
    [email.toLowerCase(), studentCode],
  )) as UserRow | undefined;
}

async function createProvisionedAccount(adminId: number, account: NormalizedAccount): Promise<UserRow> {
  const inserted = (await queryOne(
    `INSERT INTO users (full_name, email, password_hash, role, student_code, avatar_url, is_active, must_change_password, password_is_default, created_by)
     VALUES ($1, $2, $3, $4, $5, '', 1, 1, $6, $7)
     RETURNING ${USER_COLUMNS}`,
    [account.fullName, account.email, hashPassword(account.password), account.role, account.studentCode, 0, adminId],
  )) as UserRow;
  return inserted;
}


// --- Khoa / Khóa ------------------------------------------------------------
interface CourseRow {
  id: number;
  code: string;
  name: string;
  description: string;
  faculty_id: number | null;
  faculty_code: string | null;
  faculty_name: string | null;
  created_by: number | null;
  is_active: number;
  created_at: string;
  updated_at: string;
  class_count: number;
  lecturers: Array<{ id: number; fullName: string; email: string }> | null;
}

const COURSE_SELECT = `
  SELECT c.id, c.code, c.name, c.description, c.faculty_id,
         f.code AS faculty_code, f.name AS faculty_name,
         c.created_by, c.is_active, c.created_at, c.updated_at,
         (SELECT COUNT(*) FROM classes cl WHERE cl.course_id = c.id) AS class_count,
         COALESCE((
           SELECT json_agg(json_build_object('id', u.id, 'fullName', u.full_name, 'email', u.email) ORDER BY u.full_name)
           FROM course_lecturers col JOIN users u ON u.id = col.lecturer_id
           WHERE col.course_id = c.id
         ), '[]'::json) AS lecturers
  FROM courses c
  LEFT JOIN faculties f ON f.id = c.faculty_id`;

function serializeCourse(row: CourseRow) {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    description: row.description,
    facultyId: row.faculty_id,
    faculty: row.faculty_id
      ? { id: row.faculty_id, code: row.faculty_code || '', name: row.faculty_name || '' }
      : null,
    facultyName: row.faculty_name || '',
    lecturers: row.lecturers || [],
    classCount: Number(row.class_count) || 0,
    isActive: row.is_active === 1,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function getCourseById(courseId: number): Promise<CourseRow | undefined> {
  return (await queryOne(`${COURSE_SELECT} WHERE c.id = $1`, [courseId])) as CourseRow | undefined;
}

async function isLecturerAssignedToCourse(courseId: number, lecturerId: number): Promise<boolean> {
  const row = await queryOne(
    'SELECT id FROM course_lecturers WHERE course_id = $1 AND lecturer_id = $2',
    [courseId, lecturerId],
  );
  return Boolean(row);
}

// --- Lớp học phần -----------------------------------------------------------
interface ClassRow {
  id: number;
  course_id: number | null;
  lecturer_id: number;
  name: string;
  course_code: string;
  semester: string;
  description: string;
  invite_code: string | null;
  is_active: number;
  created_at: string;
  updated_at: string;
  lecturer_name: string;
  lecturer_email: string;
  cohort_code: string | null;
  cohort_name: string | null;
  faculty_id: number | null;
  faculty_name: string | null;
  member_count: number;
  group_count: number;
}

const CLASS_SELECT = `
  SELECT cl.id, cl.course_id, cl.lecturer_id, cl.name, cl.course_code, cl.semester,
         cl.description, cl.invite_code, cl.is_active, cl.created_at, cl.updated_at,
         u.full_name AS lecturer_name, u.email AS lecturer_email,
         co.code AS cohort_code, co.name AS cohort_name,
         co.faculty_id AS faculty_id, f.name AS faculty_name,
         (SELECT COUNT(*) FROM class_members cm WHERE cm.class_id = cl.id AND cm.status = 'active') AS member_count,
         (SELECT COUNT(*) FROM groups g WHERE g.class_id = cl.id) AS group_count
  FROM classes cl
  JOIN users u ON u.id = cl.lecturer_id
  LEFT JOIN courses co ON co.id = cl.course_id
  LEFT JOIN faculties f ON f.id = co.faculty_id`;

function serializeClass(row: ClassRow, includeInviteCode = false) {
  return {
    id: row.id,
    name: row.name,
    courseId: row.course_id,
    courseCode: row.course_code,
    subjectCode: row.course_code,
    cohortCode: row.cohort_code || '',
    courseName: row.cohort_name || '',
    course: row.course_id
      ? {
          id: row.course_id,
          code: row.cohort_code || '',
          name: row.cohort_name || '',
          facultyId: row.faculty_id,
          facultyName: row.faculty_name || '',
        }
      : null,
    facultyId: row.faculty_id,
    facultyName: row.faculty_name || '',
    semester: row.semester,
    description: row.description,
    lecturerId: row.lecturer_id,
    lecturerName: row.lecturer_name,
    lecturerEmail: row.lecturer_email,
    memberCount: Number(row.member_count) || 0,
    groupCount: Number(row.group_count) || 0,
    ...(includeInviteCode ? { inviteCode: row.invite_code || '' } : {}),
    isActive: row.is_active === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function getClassById(classId: number): Promise<ClassRow | undefined> {
  return (await queryOne(`${CLASS_SELECT} WHERE cl.id = $1`, [classId])) as ClassRow | undefined;
}

async function getClassMemberRole(userId: number, classId: number): Promise<string | null> {
  const row = (await queryOne(
    "SELECT member_role FROM class_members WHERE class_id = $1 AND user_id = $2 AND status = 'active'",
    [classId, userId],
  )) as { member_role: string } | undefined;
  return row ? row.member_role : null;
}

async function findStudentTarget(input: { userId?: unknown; studentCode?: unknown; email?: unknown }): Promise<UserRow | undefined> {
  const userId = Number(input.userId);
  if (Number.isFinite(userId) && userId > 0) {
    return (await queryOne(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [userId])) as UserRow | undefined;
  }
  const studentCode = asString(input.studentCode);
  if (studentCode) {
    return (await queryOne(
      `SELECT ${USER_COLUMNS} FROM users WHERE lower(student_code) = lower($1) LIMIT 1`,
      [studentCode],
    )) as UserRow | undefined;
  }
  const email = asString(input.email).toLowerCase();
  if (email) {
    return (await queryOne(
      `SELECT ${USER_COLUMNS} FROM users WHERE lower(email) = $1 LIMIT 1`,
      [email],
    )) as UserRow | undefined;
  }
  return undefined;
}


// Thêm/cập nhật thành viên: một câu INSERT dùng chung cho mọi luồng
// (tạo nhóm, thêm tay, QR lớp, chọn nhóm). Vai trò leader ghi đè;
// student chỉ kích hoạt lại, không hạ trưởng nhóm của lớp.
async function upsertGroupMember(groupId: number, userId: number, role: 'leader' | 'member'): Promise<void> {
  await queryRun(
    `INSERT INTO group_members (group_id, user_id, group_role)
     VALUES ($1, $2, $3)
     ON CONFLICT (group_id, user_id) DO UPDATE SET group_role = EXCLUDED.group_role`,
    [groupId, userId, role],
  );
}

async function upsertClassMember(
  classId: number,
  userId: number,
  role: 'leader' | 'student',
  addedBy: number,
): Promise<void> {
  await queryRun(
    `INSERT INTO class_members (class_id, user_id, member_role, status, added_by)
     VALUES ($1, $2, $3, 'active', $4)
     ON CONFLICT (class_id, user_id) DO UPDATE SET
       member_role = CASE WHEN $3 = 'leader' THEN 'leader' ELSE class_members.member_role END,
       status = 'active',
       added_by = CASE WHEN $3 = 'leader' THEN EXCLUDED.added_by ELSE class_members.added_by END`,
    [classId, userId, role, addedBy],
  );
}

async function addToGroupProjects(groupId: number, userId: number, role: string): Promise<void> {
  const groupProjects = (await queryAll('SELECT id FROM projects WHERE group_id = $1', [groupId])) as Array<{
    id: number;
  }>;
  for (const proj of groupProjects) {
    await queryRun(
      'INSERT INTO project_members (project_id, user_id, role_in_project) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
      [proj.id, userId, role],
    );
  }
}



// Chế độ đăng nhập do giao diện chọn (Admin / Giảng viên / Sinh viên).
// Máy chủ kiểm tra vai trò thật khớp chế độ; sinh viên gồm leader và member.

export function registerHierarchyRoutes(app: express.Express): void {
app.get('/api/groups', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const groupIds = await getAccessibleGroupIds(user);
  if (groupIds.length === 0) {
    res.json({ groups: [] });
    return;
  }

  const ph = placeholders(groupIds.length);
  const groups = await queryAll(`SELECT g.*, u.full_name as creator_name,
              (SELECT COUNT(*) FROM projects p WHERE p.group_id = g.id) as project_count
       FROM groups g
       JOIN users u ON u.id = g.created_by
       WHERE g.id IN (${ph})
       ORDER BY g.id DESC`, [...groupIds]) as Array<Record<string, unknown>>;

  const memberStmt = `
    SELECT gm.group_role, gm.joined_at, u.id, u.full_name, u.email, u.role, u.student_code, u.avatar_url
    FROM group_members gm
    JOIN users u ON u.id = gm.user_id
    WHERE gm.group_id = $1
    ORDER BY CASE gm.group_role WHEN 'leader' THEN 1 WHEN 'member' THEN 2 ELSE 3 END, u.full_name ASC
  `;

  const enriched = await Promise.all(
    groups.map(async (g) => {
      const members = (await queryAll(memberStmt, [g.id as number])) as Array<{ id: number; group_role: string }>;
      const canSeeInvite =
        user.role === 'lecturer' ||
        members.some((m) => Number(m.id) === user.id && m.group_role === 'leader');
      if (!canSeeInvite) {
        const { invite_code: _hidden, ...rest } = g;
        return { ...rest, members };
      }
      return { ...g, members };
    }),
  );

  res.json({ groups: enriched });
}));

app.post('/api/groups', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const name = asString(req.body?.name);
  const courseCode = asString(req.body?.courseCode);
  const description = asString(req.body?.description);
  const classIdRaw = req.body?.classId ?? req.body?.class_id;
  const classId =
    classIdRaw === undefined || classIdRaw === null || classIdRaw === '' ? null : Number(classIdRaw);

  if (!name || name.length < 3) {
    res.status(400).json({ error: 'Tên nhóm phải có ít nhất 3 ký tự.' });
    return;
  }
  if (classId !== null && !Number.isFinite(classId)) {
    res.status(400).json({ error: 'Mã lớp không hợp lệ.' });
    return;
  }

  let classRow: ClassRow | undefined;
  if (classId !== null) {
    classRow = await getClassById(classId);
    if (!classRow) {
      res.status(404).json({ error: 'Không tìm thấy lớp học phần.' });
      return;
    }
    // Có lớp thì siết theo chuỗi: admin, hoặc trưởng nhóm của chính lớp đó.
    const memberRole = await getClassMemberRole(user.id, classId);
    if (user.role !== 'admin' && memberRole !== 'leader') {
      res.status(403).json({ error: 'Chỉ trưởng nhóm của lớp này hoặc quản trị viên mới tạo được group trong lớp.' });
      return;
    }
  } else if (user.role !== 'admin' && user.role !== 'leader') {
    // Group cũ không gắn lớp giữ nguyên quyền như trước, không phá dữ liệu cũ.
    res.status(403).json({ error: 'Chỉ trưởng nhóm hoặc quản trị viên mới tạo được group.' });
    return;
  }

  const inserted = (await queryOne(
    `INSERT INTO groups (name, course_code, description, created_by, class_id)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id`,
    [name, courseCode || classRow?.course_code || '', description, user.id, classId],
  )) as { id: number };
  const groupId = inserted.id;

  await upsertGroupMember(groupId, user.id, 'leader');

  await logActivity({
    userId: user.id,
    groupId,
    activityType: 'create_group',
    description: classRow
      ? `Tạo group "${name}" trong lớp học phần "${classRow.name}"`
      : `Tạo nhóm làm việc mới "${name}"`,
    targetType: 'group',
    targetId: groupId,
    targetLabel: name,
  });

  res.status(201).json({ id: groupId, name, courseCode: courseCode || classRow?.course_code || '', description, classId });
}));

app.post('/api/groups/:groupId/members', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const groupId = Number(req.params.groupId);
  const groupRole = req.body?.groupRole === 'leader' ? 'leader' : 'member';

  if (!Number.isFinite(groupId)) {
    res.status(400).json({ error: 'Mã nhóm không hợp lệ.' });
    return;
  }

  const group = (await queryOne(
    'SELECT id, name, class_id FROM groups WHERE id = $1',
    [groupId],
  )) as { id: number; name: string; class_id: number | null } | undefined;
  if (!group) {
    res.status(404).json({ error: 'Không tìm thấy nhóm.' });
    return;
  }

  if (!(await canLeadGroup(user, groupId))) {
    res.status(403).json({ error: 'Chỉ trưởng nhóm của nhóm này hoặc quản trị viên mới thêm được thành viên.' });
    return;
  }

  if (!req.body?.userId && !asString(req.body?.studentCode) && !asString(req.body?.email)) {
    res.status(400).json({ error: 'Vui lòng chỉ định sinh viên bằng userId, studentCode hoặc email.' });
    return;
  }
  const targetUser = await findStudentTarget(req.body || {});
  if (!targetUser) {
    res.status(404).json({ error: 'Không tìm thấy tài khoản sinh viên.' });
    return;
  }
  if ((targetUser.role !== 'member' && targetUser.role !== 'leader') || targetUser.is_active !== 1) {
    res.status(400).json({ error: 'Thành viên nhóm phải là tài khoản sinh viên đang hoạt động.' });
    return;
  }

  await upsertGroupMember(groupId, targetUser.id, groupRole);

  // Nhóm thuộc lớp học phần thì thành viên đồng thời là sinh viên của lớp,
  // nhưng không hạ trưởng nhóm của lớp xuống thành viên thường.
  if (group.class_id) {
    await upsertClassMember(group.class_id, targetUser.id, 'student', user.id);
  }

  // Thêm vào các dự án sẵn có của nhóm để cộng tác ngay như trước.
  await addToGroupProjects(groupId, targetUser.id, groupRole);

  await logActivity({
    userId: user.id,
    groupId,
    activityType: 'invite_member',
    description: `Thêm ${targetUser.full_name} (${groupRole}) vào nhóm "${group.name}"`,
    targetType: 'user',
    targetId: targetUser.id,
    targetLabel: targetUser.student_code || targetUser.email,
  });

  res.status(201).json({
    ok: true,
    member: {
      id: targetUser.id,
      fullName: targetUser.full_name,
      email: targetUser.email,
      role: targetUser.role,
      studentCode: targetUser.student_code || '',
    },
    groupRole,
  });
}));

app.get('/api/admin/overview', authenticate, requireRole('admin'), asyncHandler(async (_req: AuthedRequest, res) => {
  const row = (await queryOne(`SELECT
      (SELECT COUNT(*) FROM faculties WHERE is_active = 1) AS "totalFaculties",
      (SELECT COUNT(*) FROM courses) AS "totalCourses",
      (SELECT COUNT(*) FROM users WHERE role = 'lecturer' AND is_active = 1) AS "lecturerAccounts",
      (SELECT COUNT(*) FROM users WHERE role IN ('leader', 'member') AND is_active = 1) AS "studentAccounts",
      (SELECT COUNT(*) FROM users WHERE must_change_password = 1 AND is_active = 1) AS "pendingFirstChange",
      (SELECT COUNT(*) FROM course_lecturers) AS "lecturerAssignments",
      (SELECT COUNT(*) FROM courses c WHERE NOT EXISTS (SELECT 1 FROM course_lecturers col WHERE col.course_id = c.id)) AS "coursesWithoutLecturer"`, [])) as Record<string, number>;
  res.json({
    stats: {
      totalFaculties: Number(row.totalFaculties) || 0,
      totalCourses: Number(row.totalCourses) || 0,
      lecturerAccounts: Number(row.lecturerAccounts) || 0,
      studentAccounts: Number(row.studentAccounts) || 0,
      pendingFirstChange: Number(row.pendingFirstChange) || 0,
      lecturerAssignments: Number(row.lecturerAssignments) || 0,
      coursesWithoutLecturer: Number(row.coursesWithoutLecturer) || 0,
    },
  });
}));

app.get('/api/faculties', authenticate, requireRole('admin'), asyncHandler(async (_req: AuthedRequest, res) => {
  const rows = (await queryAll(
    `SELECT f.id, f.code, f.name, f.description, f.created_by, f.is_active, f.created_at, f.updated_at,
            (SELECT COUNT(*) FROM courses c WHERE c.faculty_id = f.id) AS course_count
     FROM faculties f
     ORDER BY f.name ASC`,
    [],
  )) as Array<Record<string, unknown>>;
  res.json({
    faculties: rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      description: r.description,
      courseCount: Number(r.course_count) || 0,
      isActive: r.is_active === 1,
      createdBy: r.created_by,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    })),
  });
}));

app.post('/api/faculties', authenticate, requireRole('admin'), asyncHandler(async (req: AuthedRequest, res) => {
  const admin = req.user!;
  const name = asString(req.body?.name);
  // Mã khóa nội bộ tự sinh từ tên khóa (giao diện chỉ dùng tên khóa, ví dụ K11).
  const code = asString(req.body?.code) || name.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const description = asString(req.body?.description);
  if (!name || name.length < 2) {
    res.status(400).json({ error: 'Tên khoa phải có ít nhất 2 ký tự.' });
    return;
  }
  if (code) {
    const existing = await queryOne('SELECT id FROM faculties WHERE lower(code) = lower($1)', [code]);
    if (existing) {
      res.status(409).json({ error: `Mã khoa "${code}" đã tồn tại.` });
      return;
    }
  }
  try {
    const row = (await queryOne(
      `INSERT INTO faculties (code, name, description, created_by)
       VALUES ($1, $2, $3, $4)
       RETURNING id, code, name, description, created_by, is_active, created_at, updated_at`,
      [code, name, description, admin.id],
    )) as Record<string, unknown>;
    await logActivity({
      userId: admin.id,
      activityType: 'create_faculty',
      description: `Tạo khoa "${name}"`,
      targetType: 'faculty',
      targetId: Number(row.id),
      targetLabel: name,
    });
    res.status(201).json({
      faculty: {
        id: row.id,
        code: row.code,
        name: row.name,
        description: row.description,
        courseCount: 0,
        isActive: row.is_active === 1,
        createdBy: row.created_by,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      },
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      res.status(409).json({ error: `Mã khoa "${code}" đã tồn tại.` });
      return;
    }
    throw err;
  }
}));

app.get('/api/courses', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  if (user.role === 'admin') {
    const rows = (await queryAll(`${COURSE_SELECT} ORDER BY c.code ASC, c.name ASC`, [])) as CourseRow[];
    res.json({ courses: rows.map(serializeCourse) });
    return;
  }
  if (user.role === 'lecturer') {
    // Giảng viên chỉ thấy khóa mình được phân công phụ trách.
    const rows = (await queryAll(
      `${COURSE_SELECT}
       WHERE EXISTS (
         SELECT 1 FROM course_lecturers col
         WHERE col.course_id = c.id AND col.lecturer_id = $1
       )
       ORDER BY c.code ASC, c.name ASC`,
      [user.id],
    )) as CourseRow[];
    res.json({ courses: rows.map(serializeCourse) });
    return;
  }
  res.status(403).json({ error: 'Bạn không có quyền xem danh sách khóa.' });
}));

app.post('/api/courses', authenticate, requireRole('admin'), asyncHandler(async (req: AuthedRequest, res) => {
  const admin = req.user!;
  const name = asString(req.body?.name);
  // Mã khóa nội bộ tự sinh từ tên khóa (giao diện chỉ dùng tên khóa, ví dụ K11).
  const code = asString(req.body?.code) || name.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const description = asString(req.body?.description);
  const facultyIdRaw = req.body?.facultyId;
  const facultyId = facultyIdRaw === null || facultyIdRaw === undefined || facultyIdRaw === '' ? null : Number(facultyIdRaw);

  if (!name || name.length < 2) {
    res.status(400).json({ error: 'Tên khóa phải có ít nhất 2 ký tự.' });
    return;
  }
  if (facultyId !== null) {
    if (!Number.isFinite(facultyId)) {
      res.status(400).json({ error: 'Khoa không hợp lệ.' });
      return;
    }
    const faculty = await queryOne('SELECT id FROM faculties WHERE id = $1', [facultyId]);
    if (!faculty) {
      res.status(404).json({ error: 'Không tìm thấy khoa.' });
      return;
    }
  }
  if (code) {
    const existing = await queryOne('SELECT id FROM courses WHERE lower(code) = lower($1)', [code]);
    if (existing) {
      res.status(409).json({ error: `Khóa "${name}" đã tồn tại.` });
      return;
    }
  }
  try {
    const inserted = (await queryOne(
      `INSERT INTO courses (code, name, description, faculty_id, created_by)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id`,
      [code, name, description, facultyId, admin.id],
    )) as { id: number };
    await logActivity({
      userId: admin.id,
      activityType: 'create_course',
      description: `Tạo khóa "${name}"${code ? ` (${code})` : ''}`,
      targetType: 'course',
      targetId: inserted.id,
      targetLabel: code || name,
    });
    const course = await getCourseById(inserted.id);
    res.status(201).json({ course: course ? serializeCourse(course) : { id: inserted.id, code, name } });
  } catch (err) {
    if (isUniqueViolation(err)) {
      res.status(409).json({ error: `Khóa "${name}" đã tồn tại.` });
      return;
    }
    throw err;
  }
}));

app.patch('/api/courses/:id', authenticate, requireRole('admin'), asyncHandler(async (req: AuthedRequest, res) => {
  const admin = req.user!;
  const courseId = Number(req.params.id);
  if (!Number.isFinite(courseId)) {
    res.status(400).json({ error: 'Khóa không hợp lệ.' });
    return;
  }
  const existing = await getCourseById(courseId);
  if (!existing) {
    res.status(404).json({ error: 'Không tìm thấy khóa.' });
    return;
  }
  const code = req.body?.code === undefined ? (req.body?.name === undefined ? existing.code : asString(req.body.name).toUpperCase().replace(/[^A-Z0-9]/g, '')) : asString(req.body.code);
  const name = req.body?.name === undefined ? existing.name : asString(req.body.name);
  const description = req.body?.description === undefined ? existing.description : asString(req.body.description);
  let facultyId: number | null = existing.faculty_id;
  if (req.body?.facultyId !== undefined) {
    facultyId = req.body.facultyId === null || req.body.facultyId === '' ? null : Number(req.body.facultyId);
    if (facultyId !== null && !Number.isFinite(facultyId)) {
      res.status(400).json({ error: 'Khoa không hợp lệ.' });
      return;
    }
    if (facultyId !== null) {
      const faculty = await queryOne('SELECT id FROM faculties WHERE id = $1', [facultyId]);
      if (!faculty) {
        res.status(404).json({ error: 'Không tìm thấy khoa.' });
        return;
      }
    }
  }
  const isActive =
    req.body?.isActive === undefined ? existing.is_active : req.body.isActive ? 1 : 0;

  if (!name || name.length < 2) {
    res.status(400).json({ error: 'Tên khóa phải có ít nhất 2 ký tự.' });
    return;
  }
  if (code && code.toLowerCase() !== existing.code.toLowerCase()) {
    const dup = await queryOne('SELECT id FROM courses WHERE lower(code) = lower($1) AND id <> $2', [code, courseId]);
    if (dup) {
      res.status(409).json({ error: `Khóa "${name}" đã tồn tại.` });
      return;
    }
  }
  try {
    await queryRun(
      `UPDATE courses
       SET code = $1, name = $2, description = $3, faculty_id = $4, is_active = $5, updated_at = now()
       WHERE id = $6`,
      [code, name, description, facultyId, isActive, courseId],
    );
  } catch (err) {
    if (isUniqueViolation(err)) {
      res.status(409).json({ error: `Khóa "${name}" đã tồn tại.` });
      return;
    }
    throw err;
  }
  await logActivity({
    userId: admin.id,
    activityType: 'update_course',
    description: `Cập nhật khóa "${name}"${code ? ` (${code})` : ''}`,
    targetType: 'course',
    targetId: courseId,
    targetLabel: code || name,
  });
  const course = await getCourseById(courseId);
  res.json({ course: course ? serializeCourse(course) : null });
}));

app.post('/api/courses/:id/lecturers', authenticate, requireRole('admin'), asyncHandler(async (req: AuthedRequest, res) => {
  const admin = req.user!;
  const courseId = Number(req.params.id);
  if (!Number.isFinite(courseId)) {
    res.status(400).json({ error: 'Khóa không hợp lệ.' });
    return;
  }
  const course = await getCourseById(courseId);
  if (!course) {
    res.status(404).json({ error: 'Không tìm thấy khóa.' });
    return;
  }
  const lecturerIdRaw = req.body?.lecturerId ?? req.body?.userId;
  let lecturer: UserRow | undefined;
  if (lecturerIdRaw !== undefined && lecturerIdRaw !== null && lecturerIdRaw !== '') {
    const lecturerId = Number(lecturerIdRaw);
    if (!Number.isFinite(lecturerId)) {
      res.status(400).json({ error: 'Giảng viên không hợp lệ.' });
      return;
    }
    lecturer = (await queryOne(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [lecturerId])) as UserRow | undefined;
  } else {
    const email = asString(req.body?.email).toLowerCase();
    if (!email) {
      res.status(400).json({ error: 'Vui lòng chỉ định giảng viên bằng lecturerId hoặc email.' });
      return;
    }
    lecturer = (await queryOne(
      `SELECT ${USER_COLUMNS} FROM users WHERE lower(email) = $1 LIMIT 1`,
      [email],
    )) as UserRow | undefined;
  }
  if (!lecturer) {
    res.status(404).json({ error: 'Không tìm thấy tài khoản giảng viên.' });
    return;
  }
  if (lecturer.role !== 'lecturer' || lecturer.is_active !== 1) {
    res.status(400).json({ error: 'Tài khoản được phân công phải là giảng viên đang hoạt động.' });
    return;
  }

  const already = await isLecturerAssignedToCourse(courseId, lecturer.id);
  if (!already) {
    await queryRun(
      `INSERT INTO course_lecturers (course_id, lecturer_id, assigned_by)
       VALUES ($1, $2, $3)
       ON CONFLICT (course_id, lecturer_id) DO NOTHING`,
      [courseId, lecturer.id, admin.id],
    );
    await logActivity({
      userId: admin.id,
      activityType: 'assign_course_lecturer',
      description: `Phân công giảng viên ${lecturer.full_name} phụ trách khóa "${course.name}"${course.code ? ` (${course.code})` : ''}`,
      targetType: 'course',
      targetId: courseId,
      targetLabel: course.code || course.name,
    });
  }
  const updated = await getCourseById(courseId);
  res.status(already ? 200 : 201).json({
    ok: true,
    alreadyAssigned: already,
    courseId,
    lecturer: { id: lecturer.id, fullName: lecturer.full_name, email: lecturer.email },
    course: updated ? serializeCourse(updated) : null,
  });
}));

// --- Tài khoản do admin cấp --------------------------------------------------
app.post('/api/admin/accounts', authenticate, requireRole('admin'), asyncHandler(async (req: AuthedRequest, res) => {
  const admin = req.user!;
  const role = normalizeProvisionRole(req.body?.role);
  if (!role) {
    res.status(400).json({ error: 'Vai trò phải là lecturer, leader hoặc member.' });
    return;
  }
  const { account, errors } = validateAccountInput(role, {
    fullName: req.body?.fullName,
    email: req.body?.email,
    studentCode: req.body?.studentCode,
    password: req.body?.password,
  });
  if (!account) {
    res.status(400).json({ error: errors.join(' '), errors });
    return;
  }
  const existing = await findExistingAccount(account.email, account.studentCode);
  if (existing) {
    const reason =
      existing.email.toLowerCase() === account.email.toLowerCase()
        ? `Email "${account.email}" đã tồn tại.`
        : `Mã sinh viên "${account.studentCode}" đã tồn tại.`;
    res.status(409).json({ error: reason });
    return;
  }
  try {
    const created = await createProvisionedAccount(admin.id, account);
    await logActivity({
      userId: admin.id,
      activityType: 'create_account',
      description: `Cấp tài khoản ${account.role} cho ${account.fullName}`,
      targetType: 'user',
      targetId: created.id,
      targetLabel: account.studentCode || account.email,
    });
    res.status(201).json({ user: publicUser(created) });
  } catch (err) {
    if (isUniqueViolation(err)) {
      res.status(409).json({ error: 'Email hoặc mã sinh viên đã tồn tại.' });
      return;
    }
    throw err;
  }
}));

app.get('/api/admin/accounts', authenticate, requireRole('admin'), asyncHandler(async (req: AuthedRequest, res) => {
  const roleParam = asString(req.query.role).toLowerCase();
  let rows: UserRow[];
  if (roleParam) {
    const role = normalizeProvisionRole(roleParam) || (roleParam === 'admin' ? 'admin' : null);
    if (!role) {
      res.status(400).json({ error: 'Vai trò lọc không hợp lệ.' });
      return;
    }
    rows = (await queryAll(
      `SELECT ${USER_COLUMNS} FROM users WHERE role = $1 ORDER BY full_name ASC`,
      [role],
    )) as UserRow[];
  } else {
    rows = (await queryAll(
      `SELECT ${USER_COLUMNS} FROM users ORDER BY role ASC, full_name ASC`,
      [],
    )) as UserRow[];
  }
  const users = rows.map(publicUser);
  res.json({ users, accounts: users });
}));


// --- Xuất Excel tài khoản (chỉ admin) ---------------------------------------
// Cột mật khẩu ban đầu chỉ còn ghi mã sinh viên cho tài khoản sinh viên cũ
// chưa đổi mật khẩu lần đầu (must_change_password=1) đang dùng mật khẩu mặc định;
// tài khoản đã đổi thì cột này để trống. Mọi lần xuất đều ghi nhật ký.
app.get('/api/admin/accounts/export.xlsx', authenticate, requireRole('admin'), asyncHandler(async (req: AuthedRequest, res) => {
  const admin = req.user!;
  const roleParam = asString(req.query.role).toLowerCase();
  const courseIdRaw = asString(req.query.courseId);
  const courseId = courseIdRaw ? Number(courseIdRaw) : null;
  if (courseId !== null && !Number.isFinite(courseId)) {
    res.status(400).json({ error: 'Khóa không hợp lệ.' });
    return;
  }
  let roleFilter = '';
  if (roleParam === 'lecturer') roleFilter = "AND u.role = 'lecturer'";
  else if (roleParam === 'member' || roleParam === 'student') roleFilter = "AND u.role IN ('leader', 'member')";
  else if (roleParam && roleParam !== 'all') {
    res.status(400).json({ error: 'Vai trò lọc không hợp lệ.' });
    return;
  }
  const params: Array<string | number> = [];
  let courseFilter = '';
  if (courseId !== null) {
    params.push(courseId);
    courseFilter = `AND (
      EXISTS (SELECT 1 FROM course_lecturers col WHERE col.lecturer_id = u.id AND col.course_id = $1)
      OR EXISTS (
        SELECT 1 FROM class_members cm
        JOIN classes cl ON cl.id = cm.class_id
        WHERE cm.user_id = u.id AND cl.course_id = $1
      )
    )`;
  }
  const rows = (await queryAll(
    `SELECT u.full_name, u.email, u.student_code, u.role, u.must_change_password, u.password_is_default,
            COALESCE((
              SELECT string_agg(DISTINCT f.name, '; ')
              FROM course_lecturers col
              JOIN courses c ON c.id = col.course_id
              LEFT JOIN faculties f ON f.id = c.faculty_id
              WHERE col.lecturer_id = u.id AND f.name IS NOT NULL
            ), (
              SELECT string_agg(DISTINCT f.name, '; ')
              FROM class_members cm
              JOIN classes cl ON cl.id = cm.class_id
              JOIN courses c ON c.id = cl.course_id
              LEFT JOIN faculties f ON f.id = c.faculty_id
              WHERE cm.user_id = u.id AND f.name IS NOT NULL
            ), '') AS faculty_names,
            COALESCE((
              SELECT string_agg(DISTINCT c.name, '; ')
              FROM course_lecturers col
              JOIN courses c ON c.id = col.course_id
              WHERE col.lecturer_id = u.id
            ), (
              SELECT string_agg(DISTINCT c.name, '; ')
              FROM class_members cm
              JOIN classes cl ON cl.id = cm.class_id
              JOIN courses c ON c.id = cl.course_id
              WHERE cm.user_id = u.id
            ), '') AS course_names
     FROM users u
     WHERE u.role IN ('lecturer', 'leader', 'member') AND u.is_active = 1
       ${roleFilter} ${courseFilter}
     ORDER BY u.role ASC, u.full_name ASC`,
    params,
  )) as Array<Record<string, unknown>>;
  const roleLabel = (role: string) =>
    role === 'lecturer' ? 'Giảng viên' : role === 'leader' ? 'Sinh viên (trưởng nhóm)' : 'Sinh viên';
  const data: unknown[][] = [
    ['Họ và tên', 'Vai trò', 'Gmail', 'Mã sinh viên', 'Khoa', 'Khóa',
     'Trạng thái mật khẩu', 'Mật khẩu ban đầu của sinh viên cũ (mã sinh viên, chỉ dùng đăng nhập lần đầu)'],
    ...rows.map((r) => {
      const mustChange = Number(r.must_change_password) === 1;
      const isDefault = mustChange && Number(r.password_is_default) === 1;
      const defaultPassword = isDefault && r.role !== 'lecturer' ? String(r.student_code || '') : '';
      return [
        String(r.full_name || ''),
        roleLabel(String(r.role || '')),
        String(r.email || ''),
        String(r.student_code || ''),
        String(r.faculty_names || ''),
        String(r.course_names || ''),
        !mustChange ? 'Đã đổi mật khẩu' : 'Chưa đổi mật khẩu lần đầu',
        defaultPassword,
      ];
    }),
  ];
  const worksheet = XLSX.utils.aoa_to_sheet(data);
  worksheet['!cols'] = [
    { wch: 26 }, { wch: 24 }, { wch: 34 }, { wch: 16 },
    { wch: 24 }, { wch: 24 }, { wch: 28 }, { wch: 52 },
  ];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Tai khoan');
  const guide = XLSX.utils.aoa_to_sheet([
    ['Hướng dẫn tài khoản DATAHUB'],
    ['Giảng viên đăng nhập bằng Gmail, sinh viên đăng nhập bằng mã sinh viên.'],
    ['Mật khẩu ban đầu do admin đặt khi tạo tài khoản (form tạo tài khoản hoặc cột Mật khẩu trong file nhập Excel); hệ thống bắt buộc đổi mật khẩu và xác thực bằng mã 6 số gửi qua Gmail.'],
    ['Cột mật khẩu ban đầu chỉ ghi mã sinh viên cho tài khoản sinh viên cũ còn dùng mật khẩu mặc định; tài khoản do admin đặt mật khẩu thì cột này để trống.'],
    ['File chứa thông tin đăng nhập ban đầu: chỉ gửi cho đúng người nhận, không chia sẻ công khai.'],
  ]);
  guide['!cols'] = [{ wch: 110 }];
  XLSX.utils.book_append_sheet(workbook, guide, 'Huong dan');
  const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  await logActivity({
    userId: admin.id,
    activityType: 'export_accounts',
    description: `Xuất Excel tài khoản (${rows.length} tài khoản${roleParam ? `, vai trò ${roleParam}` : ''}${courseId !== null ? `, khóa ${courseId}` : ''})`,
    targetType: 'user',
    targetId: admin.id,
    targetLabel: 'export_accounts',
  });
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="datahub-tai-khoan-${stamp}.xlsx"`);
  res.send(buffer);
}));

// --- Nhập tài khoản bằng Excel (hai bước: xem trước -> xác nhận) -------------
const excelUploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
});

function normalizeHeaderKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

const EXCEL_HEADER_MAP: Record<string, 'fullName' | 'email' | 'studentCode' | 'password'> = {
  hoten: 'fullName',
  hovaten: 'fullName',
  ten: 'fullName',
  fullname: 'fullName',
  name: 'fullName',
  tengiangvien: 'fullName',
  tensinhvien: 'fullName',
  gmail: 'email',
  email: 'email',
  mail: 'email',
  diachigmail: 'email',
  diachiemail: 'email',
  masinhvien: 'studentCode',
  masv: 'studentCode',
  mssv: 'studentCode',
  studentcode: 'studentCode',
  studentid: 'studentCode',
  matkhau: 'password',
  password: 'password',
  pass: 'password',
  matkhaumacdinh: 'password',
};

interface ImportPreviewRow {
  row: number;
  fullName: string;
  email: string;
  studentCode: string;
  password: string;
  status: 'ok' | 'error' | 'exists';
  errors: string[];
}

app.post(
  '/api/admin/accounts/import/preview',
  authenticate,
  requireRole('admin'),
  (req: AuthedRequest, res: express.Response, next: express.NextFunction) => {
    excelUploadMiddleware.single('file')(req, res, (err: unknown) => {
      if (err) {
        res.status(400).json({ error: 'Không đọc được tệp Excel tải lên (tối đa 5 MB).' });
        return;
      }
      next();
    });
  },
  asyncHandler(async (req: AuthedRequest, res) => {
    const role = normalizeProvisionRole(req.body?.role);
    if (!role) {
      res.status(400).json({ error: 'Vai trò phải là lecturer, leader hoặc member.' });
      return;
    }
    const file = (req as express.Request & { file?: Express.Multer.File }).file;
    if (!file) {
      res.status(400).json({ error: 'Vui lòng tải lên tệp Excel ở trường "file".' });
      return;
    }
    if (!/\.xlsx?$/i.test(file.originalname)) {
      res.status(400).json({ error: 'Chỉ nhận tệp Excel .xlsx.' });
      return;
    }

    let sheetRows: unknown[][];
    try {
      const workbook = XLSX.read(file.buffer, { type: 'buffer' });
      const sheetName = workbook.SheetNames[0];
      if (!sheetName) throw new Error('empty workbook');
      sheetRows = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[sheetName], {
        header: 1,
        defval: '',
        raw: false,
        blankrows: true,
      });
    } catch {
      res.status(400).json({ error: 'Không đọc được nội dung tệp Excel. Hãy kiểm tra lại tệp .xlsx.' });
      return;
    }

    const headerIndex = sheetRows.findIndex((r) => r.some((c) => asString(String(c ?? '')) !== ''));
    if (headerIndex < 0) {
      res.status(400).json({ error: 'Tệp Excel trống.' });
      return;
    }
    const columnMap = new Map<number, 'fullName' | 'email' | 'studentCode' | 'password'>();
    sheetRows[headerIndex].forEach((cell, idx) => {
      const field = EXCEL_HEADER_MAP[normalizeHeaderKey(String(cell ?? ''))];
      if (field && ![...columnMap.values()].includes(field)) columnMap.set(idx, field);
    });
    const presentFields = new Set(columnMap.values());
    const missing: string[] = [];
    if (!presentFields.has('fullName')) missing.push('họ tên');
    if (role === 'lecturer' && !presentFields.has('email')) missing.push('gmail/email');
    if (role !== 'lecturer' && !presentFields.has('studentCode')) missing.push('mã sinh viên');
    if (!presentFields.has('password')) missing.push('mật khẩu ban đầu');
    if (missing.length > 0) {
      res.status(400).json({ error: `Tệp Excel thiếu cột bắt buộc: ${missing.join(', ')}.` });
      return;
    }

    const parsed: Array<{ row: number; fullName: string; email: string; studentCode: string; password: string }> = [];
    for (let i = headerIndex + 1; i < sheetRows.length; i += 1) {
      const cells = sheetRows[i];
      const values = { fullName: '', email: '', studentCode: '', password: '' };
      let hasValue = false;
      columnMap.forEach((field, idx) => {
        let value = asString(String(cells[idx] ?? ''));
        if (field === 'studentCode' && /^\d+\.0+$/.test(value)) value = value.split('.')[0];
        values[field] = value;
        if (value) hasValue = true;
      });
      if (!hasValue) continue;
      parsed.push({ row: i + 1, ...values });
    }
    if (parsed.length === 0) {
      res.status(400).json({ error: 'Tệp Excel không có dòng dữ liệu nào.' });
      return;
    }
    if (parsed.length > 1000) {
      res.status(400).json({ error: 'Mỗi lần nhập tối đa 1000 dòng.' });
      return;
    }

    // Kiểm trùng trong database theo email/mã sinh viên (một truy vấn).
    const emails = parsed.map((r) => r.email.toLowerCase()).filter(Boolean);
    const studentCodes = parsed.map((r) => r.studentCode.toLowerCase()).filter(Boolean);
    const placeholderEmails = parsed
      .filter((r) => role !== 'lecturer' && !r.email && r.studentCode)
      .map((r) => `${r.studentCode.toLowerCase()}${PLACEHOLDER_EMAIL_DOMAIN}`);
    const lookupEmails = Array.from(new Set([...emails, ...placeholderEmails]));
    const existingEmails = new Set<string>();
    const existingCodes = new Set<string>();
    if (lookupEmails.length > 0 || studentCodes.length > 0) {
      const conditions: string[] = [];
      const params: string[] = [];
      if (lookupEmails.length > 0) {
        conditions.push(`lower(email) IN (${placeholders(lookupEmails.length, params.length + 1)})`);
        params.push(...lookupEmails);
      }
      if (studentCodes.length > 0) {
        conditions.push(`lower(student_code) IN (${placeholders(studentCodes.length, params.length + 1)})`);
        params.push(...studentCodes);
      }
      const existingRows = (await queryAll(
        `SELECT email, student_code FROM users WHERE ${conditions.join(' OR ')}`,
        params,
      )) as Array<{ email: string; student_code: string }>;
      for (const r of existingRows) {
        existingEmails.add(r.email.toLowerCase());
        if (r.student_code) existingCodes.add(r.student_code.toLowerCase());
      }
    }

    const seenEmails = new Map<string, number>();
    const seenCodes = new Map<string, number>();
    const rows: ImportPreviewRow[] = parsed.map((r) => {
      const { account, errors } = validateAccountInput(role, r);
      const rowErrors = [...errors];
      const email = account ? account.email : r.email.toLowerCase();
      const studentCode = account ? account.studentCode : r.studentCode;

      if (email) {
        const firstRow = seenEmails.get(email);
        if (firstRow !== undefined) rowErrors.push(`Trùng email với dòng ${firstRow} trong tệp.`);
        else seenEmails.set(email, r.row);
      }
      if (studentCode) {
        const key = studentCode.toLowerCase();
        const firstRow = seenCodes.get(key);
        if (firstRow !== undefined) rowErrors.push(`Trùng mã sinh viên với dòng ${firstRow} trong tệp.`);
        else seenCodes.set(key, r.row);
      }

      let status: ImportPreviewRow['status'] = 'ok';
      if (rowErrors.length > 0) status = 'error';
      else if (
        (email && existingEmails.has(email)) ||
        (studentCode && existingCodes.has(studentCode.toLowerCase()))
      ) {
        status = 'exists';
      }
      return {
        row: r.row,
        fullName: r.fullName,
        email,
        studentCode,
        password: r.password,
        status,
        errors: rowErrors,
      };
    });

    res.json({ role, rows });
  }),
);

app.post('/api/admin/accounts/import/confirm', authenticate, requireRole('admin'), asyncHandler(async (req: AuthedRequest, res) => {
  const admin = req.user!;
  const role = normalizeProvisionRole(req.body?.role);
  if (!role) {
    res.status(400).json({ error: 'Vai trò phải là lecturer, leader hoặc member.' });
    return;
  }
  const inputRows = Array.isArray(req.body?.rows) ? req.body.rows : null;
  if (!inputRows || inputRows.length === 0) {
    res.status(400).json({ error: 'Thiếu danh sách dòng cần nhập.' });
    return;
  }
  if (inputRows.length > 1000) {
    res.status(400).json({ error: 'Mỗi lần nhập tối đa 1000 dòng.' });
    return;
  }

  const created: Array<Record<string, unknown>> = [];
  const skipped: Array<Record<string, unknown>> = [];
  const errors: Array<{ row: number; errors: string[] }> = [];
  const seenEmails = new Set<string>();
  const seenCodes = new Set<string>();

  await withTransaction(async (tx) => {
    for (let i = 0; i < inputRows.length; i += 1) {
      const input = inputRows[i] as Record<string, unknown>;
      const rowNumber = Number(input?.row) > 0 ? Number(input.row) : i + 1;
      const { account, errors: rowErrors } = validateAccountInput(role, {
        fullName: input?.fullName,
        email: input?.email,
        studentCode: input?.studentCode,
        password: input?.password,
      });
      if (!account) {
        errors.push({ row: rowNumber, errors: rowErrors });
        continue;
      }
      if (seenEmails.has(account.email) || (account.studentCode && seenCodes.has(account.studentCode.toLowerCase()))) {
        errors.push({ row: rowNumber, errors: ['Trùng email hoặc mã sinh viên với dòng khác trong danh sách nhập.'] });
        continue;
      }
      seenEmails.add(account.email);
      if (account.studentCode) seenCodes.add(account.studentCode.toLowerCase());

      // Đã tồn tại thì bỏ qua tuyệt đối: không ghi đè, không đặt lại mật khẩu.
      const existing = (await tx.queryOne(
        `SELECT ${USER_COLUMNS} FROM users
         WHERE lower(email) = $1 OR ($2 <> '' AND lower(student_code) = lower($2))
         LIMIT 1`,
        [account.email.toLowerCase(), account.studentCode],
      )) as UserRow | undefined;
      if (existing) {
        skipped.push({
          row: rowNumber,
          id: existing.id,
          fullName: existing.full_name,
          email: existing.email,
          studentCode: existing.student_code || '',
          role: existing.role,
        });
        continue;
      }
      const createdUser = (await tx.queryOne(
        `INSERT INTO users (full_name, email, password_hash, role, student_code, avatar_url, is_active, must_change_password, password_is_default, created_by)
         VALUES ($1, $2, $3, $4, $5, '', 1, 1, $6, $7)
         RETURNING ${USER_COLUMNS}`,
        [
          account.fullName,
          account.email,
          hashPassword(account.password),
          account.role,
          account.studentCode,
          0,
          admin.id,
        ],
      )) as UserRow;
      created.push({
        row: rowNumber,
        id: createdUser.id,
        fullName: createdUser.full_name,
        email: createdUser.email,
        studentCode: createdUser.student_code || '',
        role: createdUser.role,
      });
    }
  });

  await logActivity({
    userId: admin.id,
    activityType: 'import_accounts',
    description: `Nhập Excel tài khoản ${role}: tạo ${created.length}, bỏ qua ${skipped.length} đã tồn tại, lỗi ${errors.length}`,
    targetType: 'user',
    targetLabel: role,
  });

  res.json({ created, skipped, errors });
}));

// --- Lớp học phần -------------------------------------------------------------
app.get('/api/classes', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  let rows: ClassRow[];
  if (user.role === 'admin') {
    rows = (await queryAll(`${CLASS_SELECT} ORDER BY cl.id DESC`, [])) as ClassRow[];
  } else if (user.role === 'lecturer') {
    rows = (await queryAll(
      `${CLASS_SELECT} WHERE cl.lecturer_id = $1 ORDER BY cl.id DESC`,
      [user.id],
    )) as ClassRow[];
  } else {
    rows = (await queryAll(
      `${CLASS_SELECT}
       WHERE EXISTS (
         SELECT 1 FROM class_members cm
         WHERE cm.class_id = cl.id AND cm.user_id = $1 AND cm.status = 'active'
       )
       ORDER BY cl.id DESC`,
      [user.id],
    )) as ClassRow[];
  }
  const includeInviteCode = user.role === 'admin' || user.role === 'lecturer';
  res.json({ classes: rows.map((r) => serializeClass(r, includeInviteCode)) });
}));

app.post('/api/classes', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const name = asString(req.body?.name);
  const courseCode = asString(req.body?.courseCode);
  const semester = asString(req.body?.semester);
  const description = asString(req.body?.description);
  const courseId = Number(req.body?.courseId);

  if (user.role !== 'admin' && user.role !== 'lecturer') {
    res.status(403).json({ error: 'Chỉ giảng viên phụ trách hoặc quản trị viên mới tạo được lớp học phần.' });
    return;
  }
  if (!name || name.length < 2) {
    res.status(400).json({ error: 'Tên lớp học phần phải có ít nhất 2 ký tự.' });
    return;
  }
  if (!Number.isFinite(courseId) || courseId <= 0) {
    res.status(400).json({ error: 'Lớp học phần bắt buộc thuộc một khóa (courseId).' });
    return;
  }
  const course = await getCourseById(courseId);
  if (!course) {
    res.status(404).json({ error: 'Không tìm thấy khóa.' });
    return;
  }
  if (course.is_active !== 1) {
    res.status(400).json({ error: 'Khóa này đang bị ẩn, không tạo lớp học phần mới được.' });
    return;
  }

  let lecturerId: number;
  let autoAssigned = false;
  if (user.role === 'lecturer') {
    const requestedLecturer = req.body?.lecturerId;
    if (
      requestedLecturer !== undefined &&
      requestedLecturer !== null &&
      requestedLecturer !== '' &&
      Number(requestedLecturer) !== user.id
    ) {
      res.status(403).json({ error: 'Giảng viên chỉ tạo lớp học phần cho chính mình phụ trách.' });
      return;
    }
    if (!(await isLecturerAssignedToCourse(courseId, user.id))) {
      res.status(403).json({
        error: 'Bạn chưa được phân công phụ trách khóa này nên không tạo lớp học phần trong khóa được.',
      });
      return;
    }
    lecturerId = user.id;
  } else {
    lecturerId = Number(req.body?.lecturerId);
    if (!Number.isFinite(lecturerId) || lecturerId <= 0) {
      res.status(400).json({ error: 'Admin tạo lớp hộ phải chỉ định giảng viên phụ trách lớp (lecturerId).' });
      return;
    }
    const lecturer = (await queryOne(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [lecturerId])) as UserRow | undefined;
    if (!lecturer) {
      res.status(404).json({ error: 'Không tìm thấy tài khoản giảng viên.' });
      return;
    }
    if (lecturer.role !== 'lecturer' || lecturer.is_active !== 1) {
      res.status(400).json({ error: 'Giảng viên phụ trách lớp phải là tài khoản giảng viên đang hoạt động.' });
      return;
    }
    // Nhất quán phân công: admin tạo lớp hộ đồng thời ghi phân công khóa nếu chưa có.
    if (!(await isLecturerAssignedToCourse(courseId, lecturerId))) {
      await queryRun(
        `INSERT INTO course_lecturers (course_id, lecturer_id, assigned_by)
         VALUES ($1, $2, $3)
         ON CONFLICT (course_id, lecturer_id) DO NOTHING`,
        [courseId, lecturerId, user.id],
      );
      autoAssigned = true;
    }
  }

  const inserted = (await queryOne(
    `INSERT INTO classes (course_id, lecturer_id, name, course_code, semester, description)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id`,
    [courseId, lecturerId, name, courseCode, semester, description],
  )) as { id: number };

  await logActivity({
    userId: user.id,
    activityType: 'create_class',
    description: `Tạo lớp học phần "${name}" thuộc khóa "${course.name}"${course.code ? ` (${course.code})` : ''}${autoAssigned ? ', đồng thời ghi phân công giảng viên vào khóa' : ''}`,
    targetType: 'class',
    targetId: inserted.id,
    targetLabel: name,
  });

  const created = await getClassById(inserted.id);
  res.status(201).json({ class: created ? serializeClass(created) : { id: inserted.id, name, courseId, lecturerId } });
}));

// QR vào lớp: giảng viên tạo/tạo lại mã mời; tạo lại làm vô hiệu QR cũ.
// Chỉ tài khoản trưởng nhóm mới vào lớp qua QR (kiểm tra ở backend).
app.post('/api/classes/:id/invite-qr', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const classId = Number(req.params.id);
  if (!Number.isFinite(classId)) {
    res.status(400).json({ error: 'Mã lớp không hợp lệ.' });
    return;
  }
  const classRow = await getClassById(classId);
  if (!classRow) {
    res.status(404).json({ error: 'Không tìm thấy lớp học phần.' });
    return;
  }
  const canManage = user.role === 'admin' || (user.role === 'lecturer' && classRow.lecturer_id === user.id);
  if (!canManage) {
    res.status(403).json({ error: 'Chỉ giảng viên phụ trách lớp hoặc quản trị viên mới tạo được QR vào lớp.' });
    return;
  }
  const inviteCode = crypto.randomBytes(18).toString('base64url');
  await queryRun('UPDATE classes SET invite_code = $1, updated_at = now() WHERE id = $2', [inviteCode, classId]);
  await logActivity({
    userId: user.id,
    activityType: 'create_class_invite_qr',
    description: `Tạo QR vào lớp học phần "${classRow.name}" cho trưởng nhóm`,
    targetType: 'class',
    targetId: classId,
    targetLabel: classRow.name,
  });
  res.json({ inviteCode, joinPath: `/?joinClass=${inviteCode}` });
}));

app.get('/api/classes/join/:code', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const code = asString(req.params.code);
  const classRow = code
    ? await queryOne(
        `SELECT cl.id, cl.name, co.name AS course_name, u.full_name AS lecturer_name
         FROM classes cl
         LEFT JOIN courses co ON co.id = cl.course_id
         LEFT JOIN users u ON u.id = cl.lecturer_id
         WHERE cl.invite_code = $1 AND cl.is_active = 1`,
        [code],
      ) as { id: number; name: string; course_name: string | null; lecturer_name: string | null } | undefined
    : undefined;
  if (!classRow) {
    res.status(404).json({ error: 'Mã QR không còn hiệu lực. Hãy xin giảng viên QR mới.' });
    return;
  }
  const existingRole = await getClassMemberRole(req.user!.id, classRow.id);
  res.json({
    class: {
      id: classRow.id,
      name: classRow.name,
      courseName: classRow.course_name || '',
      lecturerName: classRow.lecturer_name || '',
    },
    canJoin: req.user!.role === 'leader',
    alreadyJoined: existingRole !== null,
  });
}));

app.post('/api/classes/join/:code', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  if (user.role !== 'leader') {
    res.status(403).json({
      error: 'QR này chỉ dành cho trưởng nhóm. Sinh viên thường không vào lớp bằng QR này được; hãy liên hệ giảng viên.',
    });
    return;
  }
  const code = asString(req.params.code);
  const classRow = code
    ? await queryOne(
        'SELECT id, name, lecturer_id FROM classes WHERE invite_code = $1 AND is_active = 1',
        [code],
      ) as { id: number; name: string; lecturer_id: number } | undefined
    : undefined;
  if (!classRow) {
    res.status(404).json({ error: 'Mã QR không còn hiệu lực. Hãy xin giảng viên QR mới.' });
    return;
  }
  await upsertClassMember(classRow.id, user.id, 'leader', classRow.lecturer_id);
  await logActivity({
    userId: user.id,
    activityType: 'join_class_qr',
    description: `Trưởng nhóm ${user.fullName} vào lớp học phần "${classRow.name}" bằng QR`,
    targetType: 'class',
    targetId: classRow.id,
    targetLabel: classRow.name,
  });
  res.status(201).json({ ok: true, classId: classRow.id, className: classRow.name, memberRole: 'leader' });
}));

app.get('/api/classes/:id', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const classId = Number(req.params.id);
  if (!Number.isFinite(classId)) {
    res.status(400).json({ error: 'Mã lớp không hợp lệ.' });
    return;
  }
  const classRow = await getClassById(classId);
  if (!classRow) {
    res.status(404).json({ error: 'Không tìm thấy lớp học phần.' });
    return;
  }
  const memberRole = await getClassMemberRole(user.id, classId);
  const canView =
    user.role === 'admin' ||
    (user.role === 'lecturer' && classRow.lecturer_id === user.id) ||
    memberRole !== null;
  if (!canView) {
    res.status(403).json({ error: 'Bạn không có quyền xem lớp học phần này.' });
    return;
  }

  const members = (await queryAll(
    `SELECT cm.member_role, cm.status, cm.joined_at,
            u.id, u.full_name, u.email, u.role, u.student_code, u.avatar_url
     FROM class_members cm
     JOIN users u ON u.id = cm.user_id
     WHERE cm.class_id = $1 AND cm.status = 'active'
     ORDER BY CASE cm.member_role WHEN 'leader' THEN 1 ELSE 2 END, u.full_name ASC`,
    [classId],
  )) as Array<Record<string, unknown>>;

  const groups = (await queryAll(
    `SELECT g.id, g.name, g.course_code, g.description, g.class_id, g.created_by, g.created_at,
            (SELECT COUNT(*) FROM group_members gm WHERE gm.group_id = g.id) AS member_count,
            (SELECT COUNT(*) FROM projects p WHERE p.group_id = g.id) AS project_count,
            COALESCE(gp.progress_percent, 0) AS progress_percent,
            COALESCE(gp.approved_percent, 0) AS approved_percent,
            COALESCE(gp.overdue_count, 0) AS overdue_count
     FROM groups g
     LEFT JOIN group_progress gp ON gp.group_id = g.id
     WHERE g.class_id = $1
     ORDER BY g.id ASC`,
    [classId],
  )) as Array<Record<string, unknown>>;

  const groupMembers = (await queryAll(
    `SELECT gm.group_id, gm.group_role, u.id, u.full_name, u.email, u.role, u.student_code, u.avatar_url
     FROM group_members gm
     JOIN users u ON u.id = gm.user_id
     JOIN groups g ON g.id = gm.group_id
     WHERE g.class_id = $1
     ORDER BY CASE gm.group_role WHEN 'leader' THEN 1 ELSE 2 END, u.full_name ASC`,
    [classId],
  )) as Array<Record<string, unknown>>;

  res.json({
    class: {
      ...serializeClass(classRow),
      members: members.map((m) => ({
        id: m.id,
        fullName: m.full_name,
        email: m.email,
        role: m.role,
        studentCode: m.student_code,
        avatarUrl: m.avatar_url,
        memberRole: m.member_role,
        status: m.status,
        joinedAt: m.joined_at,
      })),
      groups: groups.map((g) => ({
        id: g.id,
        name: g.name,
        courseCode: g.course_code,
        description: g.description,
        classId: g.class_id,
        createdBy: g.created_by,
        createdAt: g.created_at,
        memberCount: Number(g.member_count) || 0,
        projectCount: Number(g.project_count) || 0,
        progressPercent: Number(g.progress_percent) || 0,
        approvedPercent: Number(g.approved_percent) || 0,
        overdueCount: Number(g.overdue_count) || 0,
        members: groupMembers
          .filter((m) => Number(m.group_id) === Number(g.id))
          .map((m) => ({
            id: m.id,
            fullName: m.full_name,
            email: m.email,
            role: m.group_role,
            studentCode: m.student_code,
            avatarUrl: m.avatar_url,
          })),
      })),
    },
  });
}));

// Tra cứu họ tên sinh viên theo mã, dùng chung mọi form nhập mã sinh viên:
// nhập mã là tự điền họ tên từ cơ sở dữ liệu, không nhập tay.
app.get('/api/students/lookup', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  if (user.role !== 'admin' && user.role !== 'lecturer' && user.role !== 'leader') {
    res.status(403).json({ error: 'Bạn không có quyền tra cứu tài khoản sinh viên.' });
    return;
  }
  const studentCode = asString(req.query.studentCode);
  if (!studentCode) {
    res.status(400).json({ error: 'Thiếu mã sinh viên.' });
    return;
  }
  const target = await findStudentTarget({ studentCode });
  if (!target || (target.role !== 'member' && target.role !== 'leader') || target.is_active !== 1) {
    res.status(404).json({ error: 'Không tìm thấy tài khoản sinh viên với mã này.' });
    return;
  }
  res.json({ student: { id: target.id, fullName: target.full_name, studentCode: target.student_code || '', role: target.role } });
}));

// Tra cứu tên sinh viên theo mã để giảng viên thêm trưởng nhóm thủ công (tên tự điền).
app.get('/api/classes/:id/leaders/lookup', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const classId = Number(req.params.id);
  const studentCode = asString(req.query.studentCode);
  if (!Number.isFinite(classId) || !studentCode) {
    res.status(400).json({ error: 'Thiếu mã lớp hoặc mã sinh viên.' });
    return;
  }
  const classRow = await getClassById(classId);
  if (!classRow) {
    res.status(404).json({ error: 'Không tìm thấy lớp học phần.' });
    return;
  }
  const canManage = user.role === 'admin' || (user.role === 'lecturer' && classRow.lecturer_id === user.id);
  if (!canManage) {
    res.status(403).json({ error: 'Chỉ giảng viên phụ trách lớp hoặc quản trị viên mới tra cứu được.' });
    return;
  }
  const target = await findStudentTarget({ studentCode });
  if (!target || (target.role !== 'member' && target.role !== 'leader') || target.is_active !== 1) {
    res.status(404).json({ error: 'Không tìm thấy tài khoản sinh viên với mã này.' });
    return;
  }
  res.json({ student: { id: target.id, fullName: target.full_name, studentCode: target.student_code || '', role: target.role } });
}));

app.post('/api/classes/:id/leaders', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const classId = Number(req.params.id);
  if (!Number.isFinite(classId)) {
    res.status(400).json({ error: 'Mã lớp không hợp lệ.' });
    return;
  }
  const classRow = await getClassById(classId);
  if (!classRow) {
    res.status(404).json({ error: 'Không tìm thấy lớp học phần.' });
    return;
  }
  const canManage = user.role === 'admin' || (user.role === 'lecturer' && classRow.lecturer_id === user.id);
  if (!canManage) {
    res.status(403).json({ error: 'Chỉ giảng viên phụ trách lớp hoặc quản trị viên mới thêm được trưởng nhóm.' });
    return;
  }
  if (!req.body?.userId && !asString(req.body?.studentCode) && !asString(req.body?.email)) {
    res.status(400).json({ error: 'Vui lòng chỉ định sinh viên bằng userId hoặc studentCode.' });
    return;
  }
  const target = await findStudentTarget(req.body || {});
  if (!target) {
    res.status(404).json({ error: 'Không tìm thấy tài khoản sinh viên.' });
    return;
  }
  if ((target.role !== 'member' && target.role !== 'leader') || target.is_active !== 1) {
    res.status(400).json({ error: 'Trưởng nhóm phải là tài khoản sinh viên đang hoạt động.' });
    return;
  }

  await upsertClassMember(classId, target.id, 'leader', user.id);
  if (target.role === 'member') {
    await queryRun("UPDATE users SET role = 'leader', updated_at = now() WHERE id = $1", [target.id]);
    target.role = 'leader';
  }

  const groupIdRaw = req.body?.groupId;
  let assignedGroup: { id: number; name: string } | null = null;
  if (groupIdRaw !== undefined && groupIdRaw !== null && groupIdRaw !== '') {
    const groupId = Number(groupIdRaw);
    const group = Number.isFinite(groupId)
      ? (await queryOne('SELECT id, name, class_id FROM groups WHERE id = $1', [groupId])) as
          { id: number; name: string; class_id: number | null } | undefined
      : undefined;
    if (!group || group.class_id !== classId) {
      res.status(404).json({ error: 'Không tìm thấy nhóm trong lớp này.' });
      return;
    }
    const currentLeader = (await queryOne(
      `SELECT gm.user_id, u.full_name FROM group_members gm JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = $1 AND gm.group_role = 'leader' LIMIT 1`,
      [groupId],
    )) as { user_id: number; full_name: string } | undefined;
    if (currentLeader && currentLeader.user_id !== target.id) {
      res.status(409).json({ error: `${group.name} đã có trưởng nhóm là ${currentLeader.full_name}.` });
      return;
    }
    await upsertGroupMember(groupId, target.id, 'leader');
    assignedGroup = { id: group.id, name: group.name };
  }

  await logActivity({
    userId: user.id,
    activityType: 'add_class_leader',
    description: `Thêm trưởng nhóm ${target.full_name} vào lớp học phần "${classRow.name}"`,
    targetType: 'class',
    targetId: classId,
    targetLabel: classRow.name,
  });

  res.status(201).json({
    ok: true,
    classId,
    member: {
      id: target.id,
      fullName: target.full_name,
      email: target.email,
      role: target.role,
      studentCode: target.student_code || '',
      memberRole: 'leader',
    },
    group: assignedGroup,
  });
}));

app.post('/api/classes/:id/groups', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const classId = Number(req.params.id);
  const name = asString(req.body?.name);
  const description = asString(req.body?.description);
  if (!Number.isFinite(classId)) {
    res.status(400).json({ error: 'Mã lớp không hợp lệ.' });
    return;
  }
  if (!name || name.length < 3) {
    res.status(400).json({ error: 'Tên nhóm phải có ít nhất 3 ký tự.' });
    return;
  }
  const classRow = await getClassById(classId);
  if (!classRow) {
    res.status(404).json({ error: 'Không tìm thấy lớp học phần.' });
    return;
  }
  const memberRole = await getClassMemberRole(user.id, classId);
  if (user.role !== 'admin' && memberRole !== 'leader') {
    res.status(403).json({ error: 'Chỉ trưởng nhóm của lớp này hoặc quản trị viên mới tạo được group.' });
    return;
  }

  const inserted = (await queryOne(
    `INSERT INTO groups (name, course_code, description, created_by, class_id)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id`,
    [name, classRow.course_code, description, user.id, classId],
  )) as { id: number };
  await upsertGroupMember(inserted.id, user.id, 'leader');

  await logActivity({
    userId: user.id,
    groupId: inserted.id,
    activityType: 'create_group',
    description: `Tạo group "${name}" trong lớp học phần "${classRow.name}"`,
    targetType: 'group',
    targetId: inserted.id,
    targetLabel: name,
  });

  res.status(201).json({
    id: inserted.id,
    name,
    description,
    classId,
    group: { id: inserted.id, name, description, classId, courseCode: classRow.course_code },
  });
}));


// Giảng viên tạo nhóm theo số lượng: nhập 3 -> Nhóm 1, Nhóm 2, Nhóm 3.
// Bấm lại chỉ tạo phần còn thiếu, không tạo trùng tên nhóm đã có.
app.post('/api/classes/:id/groups/bulk', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const classId = Number(req.params.id);
  const count = Number(req.body?.count);
  if (!Number.isFinite(classId)) {
    res.status(400).json({ error: 'Mã lớp không hợp lệ.' });
    return;
  }
  if (!Number.isInteger(count) || count < 1 || count > 100) {
    res.status(400).json({ error: 'Số nhóm phải là số nguyên từ 1 đến 100.' });
    return;
  }
  const classRow = await getClassById(classId);
  if (!classRow) {
    res.status(404).json({ error: 'Không tìm thấy lớp học phần.' });
    return;
  }
  const canManage = user.role === 'admin' || (user.role === 'lecturer' && classRow.lecturer_id === user.id);
  if (!canManage) {
    res.status(403).json({ error: 'Chỉ giảng viên phụ trách lớp mới tạo nhóm theo số lượng được.' });
    return;
  }
  const existing = (await queryAll(
    'SELECT id, name FROM groups WHERE class_id = $1 ORDER BY id ASC', [classId],
  )) as Array<{ id: number; name: string }>;
  const existingNames = new Set(existing.map((g) => g.name.trim().toLowerCase()));
  const created: Array<{ id: number; name: string }> = [];
  for (let i = 1; i <= count; i++) {
    const name = `Nhóm ${i}`;
    if (existingNames.has(name.toLowerCase())) continue;
    const inserted = (await queryOne(
      `INSERT INTO groups (name, course_code, description, created_by, class_id)
       VALUES ($1, $2, '', $3, $4) RETURNING id`,
      [name, classRow.course_code, user.id, classId],
    )) as { id: number };
    created.push({ id: inserted.id, name });
  }
  if (created.length > 0) {
    await logActivity({
      userId: user.id,
      activityType: 'create_groups_bulk',
      description: `Tạo ${created.length} nhóm (${created.map((g) => g.name).join(', ')}) trong lớp "${classRow.name}"`,
      targetType: 'class',
      targetId: classId,
      targetLabel: classRow.name,
    });
  }
  const groups = (await queryAll(
    `SELECT g.id, g.name,
            (SELECT u.full_name FROM group_members gm JOIN users u ON u.id = gm.user_id
              WHERE gm.group_id = g.id AND gm.group_role = 'leader' LIMIT 1) AS leader_name
     FROM groups g WHERE g.class_id = $1 ORDER BY g.id ASC`,
    [classId],
  )) as Array<{ id: number; name: string; leader_name: string | null }>;
  res.status(created.length > 0 ? 201 : 200).json({
    ok: true,
    created,
    createdCount: created.length,
    message: created.length > 0
      ? `Đã tạo ${created.map((g) => g.name).join(', ')}.`
      : `Lớp đã có đủ Nhóm 1 đến Nhóm ${count}, không tạo trùng.`,
    groups: groups.map((g) => ({ id: g.id, name: g.name, leaderName: g.leader_name || null })),
  });
}));

// Nhóm trưởng nhóm có thể chọn: nhóm trong các lớp mình là trưởng nhóm,
// kèm trạng thái đã có trưởng nhóm hay chưa.
app.get('/api/my/available-groups', authenticate, requireRole('leader'), asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const rows = (await queryAll(
    `SELECT g.id, g.name, g.class_id, cl.name AS class_name,
            (SELECT u.full_name FROM group_members gm JOIN users u ON u.id = gm.user_id
              WHERE gm.group_id = g.id AND gm.group_role = 'leader' LIMIT 1) AS leader_name,
            (SELECT gm.user_id FROM group_members gm
              WHERE gm.group_id = g.id AND gm.group_role = 'leader' LIMIT 1) AS leader_id,
            (SELECT COUNT(*) FROM group_members gm WHERE gm.group_id = g.id) AS member_count
     FROM groups g
     JOIN classes cl ON cl.id = g.class_id
     JOIN class_members cm ON cm.class_id = cl.id AND cm.user_id = $1
       AND cm.member_role = 'leader' AND cm.status = 'active'
     ORDER BY cl.id DESC, g.id ASC`,
    [user.id],
  )) as Array<Record<string, unknown>>;
  res.json({
    groups: rows.map((r) => ({
      id: Number(r.id),
      name: String(r.name),
      classId: Number(r.class_id),
      className: String(r.class_name || ''),
      leaderName: r.leader_name ? String(r.leader_name) : null,
      isMine: Number(r.leader_id) === user.id,
      memberCount: Number(r.member_count) || 0,
    })),
  });
}));

// Trưởng nhóm tự chọn mình thuộc nhóm số mấy. Nhóm đã có trưởng nhóm khác
// thì chặn 409 báo rõ; đã là trưởng nhóm của nhóm khác trong cùng lớp cũng chặn.

// QR mời thành viên vào nhóm (trưởng nhóm tạo, tạo lại thì QR cũ hết hiệu lực).
app.post('/api/groups/:groupId/invite-qr', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const groupId = Number(req.params.groupId);
  if (!Number.isFinite(groupId)) { res.status(400).json({ error: 'Mã nhóm không hợp lệ.' }); return; }
  const group = await queryOne('SELECT id, name FROM groups WHERE id = $1', [groupId]) as { id: number; name: string } | undefined;
  if (!group) { res.status(404).json({ error: 'Không tìm thấy nhóm.' }); return; }
  if (!(await canLeadGroup(user, groupId))) {
    res.status(403).json({ error: 'Chỉ trưởng nhóm mới tạo được QR mời vào nhóm.' }); return;
  }
  const inviteCode = crypto.randomBytes(18).toString('base64url');
  await queryRun('UPDATE groups SET invite_code = $1, updated_at = now() WHERE id = $2', [inviteCode, groupId]);
  await logActivity({
    userId: user.id, groupId, activityType: 'create_group_invite_qr',
    description: `Tạo QR mời thành viên vào nhóm "${group.name}"`,
    targetType: 'group', targetId: groupId, targetLabel: group.name,
  });
  res.json({ inviteCode, joinPath: `/?joinGroup=${inviteCode}` });
}));

app.get('/api/groups/join/:code', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const code = asString(req.params.code);
  const group = code ? await queryOne(
    `SELECT g.id, g.name, c.name AS class_name, u.full_name AS leader_name
     FROM groups g LEFT JOIN classes c ON c.id = g.class_id
     LEFT JOIN group_members gm ON gm.group_id = g.id AND gm.group_role = 'leader'
     LEFT JOIN users u ON u.id = gm.user_id
     WHERE g.invite_code = $1`, [code],
  ) as { id: number; name: string; class_name: string | null; leader_name: string | null } | undefined : undefined;
  if (!group) { res.status(404).json({ error: 'Mã QR không còn hiệu lực. Hãy xin trưởng nhóm QR mới.' }); return; }
  const memberRow = (await queryOne(
    'SELECT group_role FROM group_members WHERE group_id = $1 AND user_id = $2',
    [group.id, req.user!.id],
  )) as { group_role: string } | undefined;
  res.json({
    group: { id: group.id, name: group.name, className: group.class_name || '', leaderName: group.leader_name || '' },
    canJoin: req.user!.role === 'member' || req.user!.role === 'leader',
    alreadyJoined: Boolean(memberRow),
    existingRole: memberRow?.group_role || null,
  });
}));

app.post('/api/groups/join/:code', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  if (user.role !== 'member' && user.role !== 'leader') {
    res.status(403).json({ error: 'QR này chỉ dành cho sinh viên vào nhóm.' }); return;
  }
  const code = asString(req.params.code);
  const group = code ? await queryOne('SELECT id, name, class_id FROM groups WHERE invite_code = $1', [code]) as
    { id: number; name: string; class_id: number | null } | undefined : undefined;
  if (!group) { res.status(404).json({ error: 'Mã QR không còn hiệu lực. Hãy xin trưởng nhóm QR mới.' }); return; }
  const existing = await queryOne('SELECT group_role FROM group_members WHERE group_id = $1 AND user_id = $2', [group.id, user.id]) as { group_role: string } | undefined;
  if (!existing) {
    await queryRun(`INSERT INTO group_members (group_id, user_id, group_role) VALUES ($1, $2, 'member')`, [group.id, user.id]);
  }
  if (group.class_id) {
    await upsertClassMember(group.class_id, user.id, 'student', user.id);
  }
  await addToGroupProjects(group.id, user.id, existing?.group_role || 'member');
  await logActivity({
    userId: user.id, groupId: group.id, activityType: 'join_group_qr',
    description: `${user.fullName} vào nhóm "${group.name}" bằng QR mời`,
    targetType: 'group', targetId: group.id, targetLabel: group.name,
  });
  res.status(201).json({ ok: true, groupId: group.id, groupName: group.name });
}));

app.post('/api/groups/:groupId/claim', authenticate, requireRole('leader'), asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const groupId = Number(req.params.groupId);
  if (!Number.isFinite(groupId)) {
    res.status(400).json({ error: 'Nhóm không hợp lệ.' });
    return;
  }
  const group = (await queryOne(
    'SELECT id, name, class_id FROM groups WHERE id = $1', [groupId],
  )) as { id: number; name: string; class_id: number | null } | undefined;
  if (!group || !group.class_id) {
    res.status(404).json({ error: 'Không tìm thấy nhóm trong lớp học phần.' });
    return;
  }
  const memberRole = await getClassMemberRole(user.id, group.class_id);
  if (memberRole !== 'leader') {
    res.status(403).json({ error: 'Bạn chưa phải trưởng nhóm của lớp này. Hãy vào lớp bằng QR hoặc chờ giảng viên thêm.' });
    return;
  }
  const currentLeader = (await queryOne(
    `SELECT gm.user_id, u.full_name FROM group_members gm JOIN users u ON u.id = gm.user_id
     WHERE gm.group_id = $1 AND gm.group_role = 'leader' LIMIT 1`,
    [groupId],
  )) as { user_id: number; full_name: string } | undefined;
  if (currentLeader && currentLeader.user_id !== user.id) {
    res.status(409).json({ error: `${group.name} đã có trưởng nhóm là ${currentLeader.full_name}. Hãy chọn nhóm khác.` });
    return;
  }
  if (!currentLeader) {
    const mineElsewhere = (await queryOne(
      `SELECT g.name FROM group_members gm JOIN groups g ON g.id = gm.group_id
       WHERE gm.user_id = $1 AND gm.group_role = 'leader' AND g.class_id = $2 AND g.id <> $3 LIMIT 1`,
      [user.id, group.class_id, groupId],
    )) as { name: string } | undefined;
    if (mineElsewhere) {
      res.status(409).json({ error: `Bạn đã là trưởng nhóm của ${mineElsewhere.name} trong lớp này.` });
      return;
    }
    await upsertGroupMember(groupId, user.id, 'leader');
    await logActivity({
      userId: user.id,
      groupId,
      activityType: 'claim_group',
      description: `Trưởng nhóm ${user.fullName} chọn ${group.name}`,
      targetType: 'group',
      targetId: groupId,
      targetLabel: group.name,
    });
  }
  res.status(currentLeader ? 200 : 201).json({
    ok: true,
    group: { id: group.id, name: group.name, classId: group.class_id },
    message: `Bạn là trưởng nhóm của ${group.name}.`,
  });
}));


// Tiến độ giảng viên: chỉ lớp mình phụ trách, phần trăm nhóm và sinh viên từ dữ liệu thật.
app.get('/api/lecturer/progress', authenticate, requireRole('lecturer'), asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const todayIso = new Date().toISOString();

  const classes = (await queryAll(
    'SELECT id FROM classes WHERE lecturer_id = $1',
    [user.id],
  )) as Array<{ id: number }>;

  const groups = (await queryAll(
    `SELECT g.id, g.name, cl.name AS class_name, co.name AS course_name,
            (SELECT COUNT(*) FROM group_members gm WHERE gm.group_id = g.id) AS member_count,
            COALESCE(gp.progress_percent, 0) AS progress_percent,
            COALESCE(gp.approved_percent, 0) AS approved_percent,
            COALESCE(gp.overdue_count, 0) AS overdue_count
     FROM groups g
     JOIN classes cl ON cl.id = g.class_id
     LEFT JOIN courses co ON co.id = cl.course_id
     LEFT JOIN group_progress gp ON gp.group_id = g.id
     WHERE cl.lecturer_id = $1
     ORDER BY cl.id DESC, g.id DESC`,
    [user.id],
  )) as Array<Record<string, unknown>>;

  const students = (await queryAll(
    `SELECT u.id, u.full_name, u.student_code, cl.name AS class_name,
            COUNT(t.id) AS assigned_tasks,
            SUM(CASE WHEN t.status = 'approved' THEN 1 ELSE 0 END) AS completed_tasks,
            COALESCE(AVG(t.progress_percent), 0) AS avg_progress,
            SUM(CASE WHEN t.status != 'approved' AND (CASE WHEN length(t.due_date) = 10 THEN t.due_date || 'T23:59:59+07:00' ELSE t.due_date END)::timestamptz < $2::timestamptz THEN 1 ELSE 0 END) AS overdue_tasks
     FROM class_members cm
     JOIN classes cl ON cl.id = cm.class_id
     JOIN users u ON u.id = cm.user_id
     LEFT JOIN projects p ON p.group_id IN (
       SELECT g.id FROM groups g WHERE g.class_id = cl.id
     )
     LEFT JOIN tasks t ON t.project_id = p.id AND t.assignee_id = u.id
     WHERE cl.lecturer_id = $1 AND cm.status = 'active'
     GROUP BY u.id, u.full_name, u.student_code, cl.name
     ORDER BY cl.name ASC, u.full_name ASC`,
    [user.id, todayIso],
  )) as Array<Record<string, unknown>>;

  const overdue = (await queryOne(
    `SELECT COUNT(*) AS c
     FROM tasks t
     JOIN projects p ON p.id = t.project_id
     JOIN groups g ON g.id = p.group_id
     JOIN classes cl ON cl.id = g.class_id
     WHERE cl.lecturer_id = $1 AND t.status != 'approved' AND (CASE WHEN length(t.due_date) = 10 THEN t.due_date || 'T23:59:59+07:00' ELSE t.due_date END)::timestamptz < $2::timestamptz`,
    [user.id, todayIso],
  )) as { c: number };

  res.json({
    stats: {
      totalClasses: classes.length,
      totalGroups: groups.length,
      totalStudents: new Set(students.map((st) => Number(st.id))).size,
      overdueTasks: Number(overdue.c) || 0,
    },
    groups: groups.map((g) => ({
      id: Number(g.id),
      name: g.name,
      className: g.class_name,
      courseName: g.course_name || '',
      memberCount: Number(g.member_count) || 0,
      progressPercent: Math.round(Number(g.progress_percent) || 0),
      approvedPercent: Math.round(Number(g.approved_percent) || 0),
      overdueCount: Number(g.overdue_count) || 0,
    })),
    students: students.map((st) => {
      const assigned = Number(st.assigned_tasks) || 0;
      const completed = Number(st.completed_tasks) || 0;
      return {
        id: Number(st.id),
        fullName: st.full_name,
        studentCode: st.student_code || '',
        className: st.class_name,
        assignedTasks: assigned,
        completedTasks: completed,
        progressPercent: assigned > 0 ? Math.round(Number(st.avg_progress) || 0) : 0,
        overdueTasks: Number(st.overdue_tasks) || 0,
      };
    }),
  });
}));

async function deleteFacultyById(id: number): Promise<string | null> {
  const f = await queryOne('SELECT id, name FROM faculties WHERE id=$1', [id]) as {id:number;name:string}|undefined;
  if (!f) return 'Không tìm thấy khoa.';
  const n = await countRows('SELECT COUNT(*) AS c FROM courses WHERE faculty_id=$1', [id]);
  if (n > 0) return `Khoa "${f.name}" đang có ${n} khóa nên không xóa được. Xóa các khóa trước.`;
  await queryRun('DELETE FROM faculties WHERE id=$1', [id]); return null;
}
async function deleteCourseById(id: number): Promise<string | null> {
  const c = await queryOne('SELECT id, name FROM courses WHERE id=$1', [id]) as {id:number;name:string}|undefined;
  if (!c) return 'Không tìm thấy khóa.';
  const classes = await countRows('SELECT COUNT(*) AS c FROM classes WHERE course_id=$1', [id]);
  if (classes > 0) return `Khóa "${c.name}" đang có ${classes} lớp học phần nên không xóa được. Xóa các lớp trước.`;
  await withTransaction(async (tx) => {
    await tx.queryRun('DELETE FROM course_lecturers WHERE course_id=$1', [id]);
    await tx.queryRun('DELETE FROM courses WHERE id=$1', [id]);
  });
  return null;
}
async function deleteClassById(user: { id: number; role: string }, id: number): Promise<string | null> {
  const c = await queryOne('SELECT id, name, lecturer_id FROM classes WHERE id=$1', [id]) as {id:number;name:string;lecturer_id:number}|undefined;
  if (!c) return 'Không tìm thấy lớp học phần.';
  if (!(user.role === 'lecturer' && c.lecturer_id === user.id)) return 'Chỉ giảng viên phụ trách lớp mới xóa được lớp này.';
  const groups = await countRows('SELECT COUNT(*) AS c FROM groups WHERE class_id=$1', [id]);
  if (groups > 0) return `Lớp "${c.name}" đang có ${groups} nhóm nên không xóa được. Xóa các nhóm trước.`;
  await withTransaction(async (tx) => {
    await tx.queryRun('DELETE FROM class_members WHERE class_id=$1', [id]);
    await tx.queryRun('DELETE FROM classes WHERE id=$1', [id]);
  });
  return null;
}
async function deleteGroupById(user: { id: number; role: string }, id: number): Promise<string | null> {
  const g = await queryOne('SELECT g.id, g.name, c.lecturer_id FROM groups g LEFT JOIN classes c ON c.id=g.class_id WHERE g.id=$1', [id]) as {id:number;name:string;lecturer_id:number|null}|undefined;
  if (!g) return 'Không tìm thấy nhóm.';
  const allowed = (user.role === 'lecturer' && g.lecturer_id === user.id) || (user.role === 'leader' && await canLeadGroup(user as never, id));
  if (!allowed) return 'Chỉ giảng viên phụ trách lớp hoặc trưởng nhóm mới xóa được nhóm này.';
  const projects = await countRows('SELECT COUNT(*) AS c FROM projects WHERE group_id=$1', [id]);
  if (projects > 0) return `Nhóm "${g.name}" đang có ${projects} dự án nên không xóa được. Xóa dự án trước.`;
  const msgs = await countRows('SELECT COUNT(*) AS c FROM messages WHERE group_id=$1', [id]).catch(() => 0);
  if (msgs > 0) return `Nhóm "${g.name}" đang có ${msgs} tin nhắn nên không xóa được.`;
  await withTransaction(async (tx) => {
    await tx.queryRun('DELETE FROM group_members WHERE group_id=$1', [id]);
    await tx.queryRun('DELETE FROM groups WHERE id=$1', [id]);
  });
  return null;
}
async function deleteAccountById(adminId: number, id: number): Promise<string | null> {
  if (id === adminId) return 'Không xóa được tài khoản admin của chính bạn.';
  const u = await queryOne('SELECT id, full_name, role FROM users WHERE id=$1', [id]) as {id:number;full_name:string;role:string}|undefined;
  if (!u) return 'Không tìm thấy tài khoản.';
  if (u.role === 'admin') return 'Không xóa được tài khoản admin.';
  const classes = await countRows('SELECT COUNT(*) AS c FROM classes WHERE lecturer_id=$1', [id]);
  if (classes > 0) return `Tài khoản "${u.full_name}" đang phụ trách ${classes} lớp nên không xóa được.`;
  await withTransaction(async (tx) => {
    for (const sql of [
      'DELETE FROM refresh_tokens WHERE user_id=$1',
      'DELETE FROM password_change_codes WHERE user_id=$1',
      'DELETE FROM notifications WHERE user_id=$1',
      'DELETE FROM message_reads WHERE user_id=$1',
      'DELETE FROM group_members WHERE user_id=$1',
      'DELETE FROM project_members WHERE user_id=$1',
      'DELETE FROM class_members WHERE user_id=$1',
      'DELETE FROM course_lecturers WHERE lecturer_id=$1',
      'UPDATE tasks SET assignee_id=NULL WHERE assignee_id=$1',
      'DELETE FROM users WHERE id=$1',
    ]) {
      await tx.queryRun(sql, [id]);
    }
  });
  return null;
}
function deleteRoutes(path: string, role: string | null, fn: (req: AuthedRequest, id: number) => Promise<string | null>) {
  const mw = role ? [authenticate, requireRole(role as never)] : [authenticate];
  app.delete(`${path}/:id`, ...mw, asyncHandler(async (req: AuthedRequest, res) => {
    const err = await fn(req, Number(req.params.id));
    if (err) { res.status(err.includes('Không tìm thấy') ? 404 : 409).json({ error: err }); return; }
    res.json({ ok: true });
  }));
  app.post(`${path}/delete-many`, ...mw, asyncHandler(async (req: AuthedRequest, res) => {
    const ids = idsFromBody(req); const errors: string[] = []; let deleted = 0;
    for (const id of ids) { const e = await fn(req, id); if (e) errors.push(e); else deleted++; }
    res.json({ ok: errors.length === 0, deleted, errors });
  }));
}
deleteRoutes('/api/faculties', 'admin', (_req, id) => deleteFacultyById(id));
deleteRoutes('/api/courses', 'admin', (_req, id) => deleteCourseById(id));
deleteRoutes('/api/classes', 'lecturer', (req, id) => deleteClassById(req.user!, id));
deleteRoutes('/api/groups', null, (req, id) => deleteGroupById(req.user!, id));
deleteRoutes('/api/admin/accounts', 'admin', (req, id) => deleteAccountById(req.user!.id, id));
}
