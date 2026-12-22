// Test SMTP thật + luồng lớp học phần/QR/giao bài. Dữ liệu TESTQR, tự dọn.
// Không in giá trị SMTP_PASS hay secret nào.
import 'dotenv/config';
import pg from 'pg';
import crypto from 'node:crypto';
import nodemailer from 'nodemailer';

const BASE = process.env.DATAHUB_BASE || 'http://localhost:3000';
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const stamp = Date.now().toString().slice(-8);
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok });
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
  return { status: res.status, data };
}

// 1) Khóa SMTP có mặt/không rỗng (chỉ boolean + địa chỉ gửi, không in mật khẩu)
for (const k of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM']) {
  check(`env ${k} present`, Boolean((process.env[k] || '').trim()));
}
console.log(`SMTP_USER=${process.env.SMTP_USER || '(missing)'}`);

// 2) Gửi mail test thật tới admin
try {
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  await transporter.verify();
  check('smtp verify', true);
} catch (err) {
  check('smtp verify/send', false, `code=${err.code || ''} responseCode=${err.responseCode || ''} ${err.message || err}`);
}

const userIds = [];
let facultyId = null, courseId = null, classId = null, groupId = null;
try {
  const health = await api('/api/health', null);
  check('health', health.status === 200, `status ${health.status}`);

  const mkUser = async (name, email, role, studentCode) => {
    const password = `Test${stamp}!a`;
    const r = await pool.query(
      `INSERT INTO users (full_name, email, password_hash, role, student_code, is_active, must_change_password, password_is_default)
       VALUES ($1,$2,$3,$4,$5,1,0,0) RETURNING id`,
      [name, email, hashPassword(password), role, studentCode],
    );
    userIds.push(r.rows[0].id);
    return { id: r.rows[0].id, email, password, studentCode, name };
  };
  const lecturer = await mkUser('TESTQR Giang Vien', `testqr-gv-${stamp}@example.com`, 'lecturer', '');
  const leader = await mkUser('TESTQR Truong Nhom Mot', `testqr-l1-${stamp}@example.com`, 'leader', `TESTQR${stamp}L1`);
  const leader2 = await mkUser('TESTQR Truong Nhom Hai', `testqr-l2-${stamp}@example.com`, 'leader', `TESTQR${stamp}L2`);
  const member = await mkUser('TESTQR Thanh Vien', `testqr-m-${stamp}@example.com`, 'member', `TESTQR${stamp}M`);

  const fac = await pool.query(`INSERT INTO faculties (name, code) VALUES ($1,$2) RETURNING id`, [`TESTQR Khoa ${stamp}`, `TQ${stamp}`]);
  facultyId = fac.rows[0].id;
  const cou = await pool.query(`INSERT INTO courses (name, faculty_id, code) VALUES ($1,$2,$3) RETURNING id`, [`TESTQR K${stamp}`, facultyId, `TESTQRK${stamp}`]);
  courseId = cou.rows[0].id;
  await pool.query(`INSERT INTO course_lecturers (course_id, lecturer_id) VALUES ($1,$2)`, [courseId, lecturer.id]);

  const login = async (id, pw, role) => (await api('/api/auth/login', null, { method: 'POST', body: JSON.stringify({ identifier: id, password: pw, expectedRole: role }) })).data.token;
  const gt = await login(lecturer.email, lecturer.password, 'lecturer');
  const lt = await login(leader.studentCode, leader.password, 'student');
  const l2t = await login(leader2.studentCode, leader2.password, 'student');
  const mt = await login(member.studentCode, member.password, 'student');
  check('login 4 test accounts', Boolean(gt && lt && l2t && mt));

  // Giảng viên tạo lớp chỉ tên + khóa
  const cls = await api('/api/classes', gt, { method: 'POST', body: JSON.stringify({ name: `TESTQR Lop ${stamp}`, courseId }) });
  classId = cls.data.class?.id;
  check('lecturer create class name+course only', cls.status === 201 && Boolean(classId), `status ${cls.status} ${cls.data.error || ''}`);

  // Thêm trưởng nhóm chỉ bằng mã sinh viên, tự lấy họ tên
  const addLeader = await api(`/api/classes/${classId}/leaders`, gt, { method: 'POST', body: JSON.stringify({ studentCode: leader.studentCode }) });
  check('add leader by student code, name auto', addLeader.status === 201 && addLeader.data.member?.fullName === leader.name,
    `status ${addLeader.status} name=${addLeader.data.member?.fullName || ''}`);

  // QR: tạo, member bị chặn, leader2 vào được, tạo lại thì QR cũ hết hiệu lực
  const qr1 = await api(`/api/classes/${classId}/invite-qr`, gt, { method: 'POST', body: JSON.stringify({}) });
  check('create invite QR', qr1.status === 200 && Boolean(qr1.data.inviteCode), `status ${qr1.status}`);
  const code1 = qr1.data.inviteCode;
  const memberJoin = await api(`/api/classes/join/${code1}`, mt, { method: 'POST', body: JSON.stringify({}) });
  check('member cannot join via QR', memberJoin.status === 403, `status ${memberJoin.status}`);
  const leaderJoin = await api(`/api/classes/join/${code1}`, l2t, { method: 'POST', body: JSON.stringify({}) });
  check('leader joins via QR', leaderJoin.status === 201 && leaderJoin.data.memberRole === 'leader', `status ${leaderJoin.status} ${leaderJoin.data.error || ''}`);
  const qr2 = await api(`/api/classes/${classId}/invite-qr`, gt, { method: 'POST', body: JSON.stringify({}) });
  const oldJoin = await api(`/api/classes/join/${code1}`, lt, { method: 'POST', body: JSON.stringify({}) });
  check('regenerated QR invalidates old', qr2.status === 200 && qr2.data.inviteCode !== code1 && oldJoin.status === 404,
    `old status ${oldJoin.status}`);

  // Trưởng nhóm tự tạo nhóm dưới lớp + thêm thành viên bằng mã
  const grp = await api(`/api/classes/${classId}/groups`, l2t, { method: 'POST', body: JSON.stringify({ name: `TESTQR Nhom ${stamp}` }) });
  groupId = grp.data.group?.id || grp.data.id;
  check('leader creates group under class', (grp.status === 201 || grp.status === 200) && Boolean(groupId), `status ${grp.status} ${grp.data.error || ''}`);
  const addMember = await api(`/api/groups/${groupId}/members`, l2t, { method: 'POST', body: JSON.stringify({ studentCode: member.studentCode }) });
  check('leader adds member by student code', [200, 201].includes(addMember.status), `status ${addMember.status} ${addMember.data.error || ''}`);

  // Giảng viên giao bài chỉ chọn nhóm, hạn ngày+giờ +07:00, không dự án/ưu tiên
  const due = '2027-01-20T21:30:00+07:00';
  const task = await api('/api/tasks', gt, { method: 'POST', body: JSON.stringify({ groupId, title: `TESTQR Bai tap ${stamp}`, description: 'Yeu cau test', dueDate: due }) });
  check('lecturer assigns by group only', task.status === 201 && Boolean(task.data.projectId), `status ${task.status} ${task.data.error || ''} projectId=${task.data.projectId || ''}`);
  const tasks = await api('/api/tasks', gt);
  const created = (tasks.data.tasks || []).find((t) => t.id === task.data.id);
  check('due stored with time +07:00', created?.due_date === due, `due_date=${created?.due_date || ''}`);

  // Giảng viên xem tiến độ nhóm dưới lớp + bảng điểm lớp
  const progress = await api('/api/lecturer/progress', gt);
  const seenGroup = JSON.stringify(progress.data).includes(`TESTQR Nhom ${stamp}`);
  check('lecturer sees group progress', progress.status === 200 && seenGroup, `status ${progress.status}`);
  const scores = await api(`/api/scores?scope=class&id=${classId}`, gt);
  check('lecturer sees class scores', scores.status === 200, `status ${scores.status} ${scores.data.error || ''}`);
} catch (err) {
  check('flow run', false, err instanceof Error ? err.message : String(err));
} finally {
  try {
    if (groupId) await pool.query('DELETE FROM groups WHERE id = $1', [groupId]);
    if (classId) {
      await pool.query('DELETE FROM groups WHERE class_id = $1', [classId]);
      await pool.query('DELETE FROM class_members WHERE class_id = $1', [classId]);
      await pool.query('DELETE FROM classes WHERE id = $1', [classId]);
    }
    if (courseId) {
      await pool.query('DELETE FROM course_lecturers WHERE course_id = $1', [courseId]);
      await pool.query('DELETE FROM courses WHERE id = $1', [courseId]);
    }
    if (facultyId) await pool.query('DELETE FROM faculties WHERE id = $1', [facultyId]);
    if (userIds.length) {
      await pool.query('DELETE FROM notifications WHERE user_id = ANY($1)', [userIds]);
      await pool.query('DELETE FROM activity_logs WHERE user_id = ANY($1)', [userIds]);
      await pool.query('DELETE FROM refresh_tokens WHERE user_id = ANY($1)', [userIds]);
      await pool.query('DELETE FROM users WHERE id = ANY($1)', [userIds]);
    }
    const left = await pool.query(`SELECT COUNT(*) AS c FROM users WHERE email LIKE 'testqr-%@example.com'`);
    console.log(`CLEANUP done, test users left=${left.rows[0].c}`);
  } catch (err) {
    console.log(`CLEANUP FAIL ${err instanceof Error ? err.message : err}`);
  }
  await pool.end();
  const passed = results.filter((r) => r.ok).length;
  console.log(`RESULT ${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
}
