// Test realtime: tạo khóa -> sự kiện socket đến ngay -> danh sách khóa
// (dùng cho popup phân công) thấy khóa mới; toast tự tắt kiểm tra ở mã nguồn.
// Dữ liệu TESTRT, tự dọn sạch, giữ DB chỉ còn admin gốc.
import 'dotenv/config';
import pg from 'pg';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { io } from 'socket.io-client';

const BASE = process.env.DATAHUB_BASE || 'http://localhost:3000';
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const stamp = Date.now().toString().slice(-8);
const results = [];
function check(name, ok, detail = '') {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${crypto.scryptSync(password, salt, 64).toString('hex')}`;
}
async function api(path, token, options = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  const text = await res.text();
  let data = {};
  try { data = JSON.parse(text); } catch { data = { raw: text.slice(0, 200) }; }
  return { status: res.status, data, headers: res.headers };
}

const userIds = [];
let facultyId = null;
let courseId = null;
let socket = null;
let classId = null;
let countsBefore = null;
try {
  const health = await api('/api/health', null);
  check('health', health.status === 200, `status ${health.status}`);

  countsBefore = (await pool.query(
    'SELECT (SELECT COUNT(*) FROM users)::int AS users, (SELECT COUNT(*) FROM courses)::int AS courses',
  )).rows[0];
  const mkUser = async (name, email, role, studentCode = '') => {
    const password = `Test${stamp}!a`;
    const r = await pool.query(
      `INSERT INTO users (full_name, email, password_hash, role, student_code, is_active, must_change_password, password_is_default)
       VALUES ($1,$2,$3,$4,$5,1,0,0) RETURNING id`,
      [name, email, hashPassword(password), role, studentCode],
    );
    userIds.push(r.rows[0].id);
    return { id: r.rows[0].id, email, password, studentCode };
  };
  const admin = await mkUser('TESTRT Admin', `testrt-admin-${stamp}@example.com`, 'admin');
  const lecturer = await mkUser('TESTRT Giang Vien', `testrt-gv-${stamp}@example.com`, 'lecturer');
  const leader1 = await mkUser('TESTRT Truong Nhom 1', `testrt-tn1-${stamp}@example.com`, 'leader', `TRT1${stamp}`);
  const leader2 = await mkUser('TESTRT Truong Nhom 2', `testrt-tn2-${stamp}@example.com`, 'leader', `TRT2${stamp}`);

  const login = async (u, role) =>
    (await api('/api/auth/login', null, {
      method: 'POST',
      body: JSON.stringify({ identifier: role === 'leader' ? u.studentCode : u.email, password: u.password, expectedRole: role === 'leader' ? 'student' : role }),
    })).data.token;
  const at = await login(admin, 'admin');
  check('login temp admin', Boolean(at));

  // Admin kết nối socket được (trước đây bị chặn) và nhận data:changed.
  const events = [];
  socket = io(BASE, { auth: { token: at }, transports: ['websocket', 'polling'] });
  const connected = await new Promise((resolve) => {
    const t = setTimeout(() => resolve(false), 5000);
    socket.on('connect', () => { clearTimeout(t); resolve(true); });
    socket.on('connect_error', () => { clearTimeout(t); resolve(false); });
  });
  check('admin socket connects', connected);
  socket.on('data:changed', (p) => events.push({ ...p, atMs: Date.now() }));

  const fac = await api('/api/faculties', at, {
    method: 'POST',
    body: JSON.stringify({ name: `TESTRT Khoa ${stamp}`, code: `TRT${stamp}` }),
  });
  facultyId = fac.data.faculty?.id;
  check('create faculty', fac.status === 201 && Boolean(facultyId), `status ${fac.status}`);

  const t0 = Date.now();
  const cou = await api('/api/courses', at, {
    method: 'POST',
    body: JSON.stringify({ name: `TESTRT K${stamp}`, facultyId }),
  });
  courseId = cou.data.course?.id;
  check('create course', cou.status === 201 && Boolean(courseId), `status ${cou.status}`);

  // Sự kiện courses phải đến trong 2 giây.
  let courseEvent = null;
  for (let i = 0; i < 40 && !courseEvent; i++) {
    courseEvent = events.find((e) => e.scope === 'courses');
    if (!courseEvent) await new Promise((r) => setTimeout(r, 50));
  }
  check('data:changed courses arrives immediately', Boolean(courseEvent),
    courseEvent ? `${courseEvent.atMs - t0}ms` : 'no event in 2s');

  // Danh sách khóa cho popup phân công thấy ngay khóa mới + không cache.
  const list = await api('/api/courses', at);
  const found = (list.data.courses || []).some((c) => c.id === courseId);
  check('course list sees new course immediately', found);
  check('api cache-control no-store', (list.headers.get('cache-control') || '').includes('no-store'),
    list.headers.get('cache-control') || '(none)');

  const assign = await api(`/api/courses/${courseId}/lecturers`, at, {
    method: 'POST',
    body: JSON.stringify({ email: lecturer.email }),
  });
  check('assign lecturer to new course', assign.status === 201, `status ${assign.status}`);

  // Tạo nhóm theo số lượng + trưởng nhóm tự chọn nhóm.
  const lt = await login(lecturer, 'lecturer');
  const cls = await api('/api/classes', lt, {
    method: 'POST',
    body: JSON.stringify({ name: `TESTRT Lop ${stamp}`, courseId }),
  });
  classId = cls.data.class?.id || cls.data.id;
  check('lecturer creates class', cls.status === 201 && Boolean(classId), `status ${cls.status}`);

  const bulk = await api(`/api/classes/${classId}/groups/bulk`, lt, {
    method: 'POST', body: JSON.stringify({ count: 7 }),
  });
  check('bulk creates Nhom 1-7', bulk.status === 201 && bulk.data.createdCount === 7,
    (bulk.data.created || []).map((g) => g.name).join(','));
  const bulkAgain = await api(`/api/classes/${classId}/groups/bulk`, lt, {
    method: 'POST', body: JSON.stringify({ count: 7 }),
  });
  check('bulk again creates no duplicates', bulkAgain.data.createdCount === 0 && bulkAgain.data.groups.length === 7,
    bulkAgain.data.message || '');

  const nhom2 = bulk.data.groups.find((g) => g.name === 'Nhóm 2');
  const qr = await api(`/api/classes/${classId}/invite-qr`, lt, { method: 'POST', body: '{}' });
  check('lecturer creates class QR', qr.status === 200 && Boolean(qr.data.inviteCode), `status ${qr.status}`);
  const l1t = await login(leader1, 'leader');
  const join1 = await api(`/api/classes/join/${qr.data.inviteCode}`, l1t, { method: 'POST', body: '{}' });
  check('leader joins class by QR', join1.status === 200 || join1.status === 201, `status ${join1.status}`);
  const avail = await api('/api/my/available-groups', l1t);
  check('leader sees available groups', (avail.data.groups || []).length === 7);
  const claim = await api(`/api/groups/${nhom2.id}/claim`, l1t, { method: 'POST', body: '{}' });
  check('leader claims Nhom 2', claim.status === 201, claim.data.message || `status ${claim.status}`);
  const myGroups = await api('/api/groups', l1t);
  check('leader sees own group in Du an nhom data',
    (myGroups.data.groups || []).some((g) => g.id === nhom2.id && g.name === 'Nhóm 2'));
  const l2t = await login(leader2, 'leader');
  await api(`/api/classes/join/${qr.data.inviteCode}`, l2t, { method: 'POST', body: '{}' });
  const claimDup = await api(`/api/groups/${nhom2.id}/claim`, l2t, { method: 'POST', body: '{}' });
  check('second leader cannot claim same group', claimDup.status === 409, claimDup.data.error || '');

  // Toast tự tắt 3 giây + nút đóng nằm trong mã nguồn dùng chung.
  const toastSrc = fs.readFileSync('src/components/FeedbackToast.tsx', 'utf8');
  check('toast auto-dismiss 3s with close button',
    toastSrc.includes('setTimeout(onClose, 3000)') && toastSrc.includes('Đóng thông báo'));
  const hierarchySrc = fs.readFileSync('src/components/HierarchyView.tsx', 'utf8');
  check('hierarchy refetches on data:changed', hierarchySrc.includes('useDataChanged'));
} finally {
  socket?.disconnect();
  if (classId) {
    await pool.query('DELETE FROM group_members WHERE group_id IN (SELECT id FROM groups WHERE class_id=$1)', [classId]).catch(() => {});
    await pool.query('DELETE FROM groups WHERE class_id=$1', [classId]).catch(() => {});
    await pool.query('DELETE FROM class_members WHERE class_id=$1', [classId]).catch(() => {});
    await pool.query('DELETE FROM classes WHERE id=$1', [classId]).catch(() => {});
  }
  if (courseId) await pool.query('DELETE FROM course_lecturers WHERE course_id=$1', [courseId]).catch(() => {});
  if (courseId) await pool.query('DELETE FROM courses WHERE id=$1', [courseId]).catch(() => {});
  if (facultyId) await pool.query('DELETE FROM faculties WHERE id=$1', [facultyId]).catch(() => {});
  for (const id of userIds) {
    await pool.query('DELETE FROM refresh_tokens WHERE user_id=$1', [id]).catch(() => {});
    await pool.query('DELETE FROM activity_logs WHERE user_id=$1', [id]).catch(() => {});
    await pool.query('DELETE FROM admin_audit_logs WHERE admin_id=$1', [id]).catch(() => {});
    await pool.query('DELETE FROM notifications WHERE user_id=$1', [id]).catch(() => {});
    await pool.query('DELETE FROM users WHERE id=$1', [id]).catch(() => {});
  }
  const left = await pool.query('SELECT COUNT(*)::int AS c FROM users');
  const coursesLeft = await pool.query('SELECT COUNT(*)::int AS c FROM courses');
  check('cleanup: counts back to before test (real data untouched)',
    countsBefore && left.rows[0].c === countsBefore.users && coursesLeft.rows[0].c === countsBefore.courses,
    `users=${left.rows[0].c}/${countsBefore?.users} courses=${coursesLeft.rows[0].c}/${countsBefore?.courses}`);
  await pool.end();
}
const passed = results.filter(Boolean).length;
console.log(`RESULT ${passed}/${results.length} passed`);
process.exit(passed === results.length ? 0 : 1);
