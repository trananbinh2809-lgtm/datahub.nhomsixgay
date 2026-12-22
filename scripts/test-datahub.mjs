// Test DATAHUB thật qua API: tạo dữ liệu tạm tiền tố TESTDH, kiểm tra, rồi dọn.
// Chạy: node scripts/test-datahub.mjs  (server phải đang chạy ở localhost:3000)
// Cần biến môi trường DATAHUB_TEST_ADMIN_PASSWORD? Không: script tự tạo tài khoản
// test trực tiếp qua đăng ký? Đăng ký công khai đã tắt nên script dùng pg + .env
// để tạo user test, sau đó gọi API bằng JWT đăng nhập thật, cuối cùng xóa user test.
import 'dotenv/config';
import pg from 'pg';
import crypto from 'node:crypto';

const BASE = process.env.DATAHUB_BASE || 'http://localhost:3000';
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const stamp = Date.now().toString().slice(-8);
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}
// Kiểm tra định dạng hash thật trong server/auth.ts bằng cách thử đăng nhập;
// nếu sai định dạng, đọc auth.ts lúc chạy test và báo rõ.
async function api(path, token, options = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(options.headers || {}) },
  });
  const text = await res.text();
  let data = {};
  try { data = JSON.parse(text); } catch { data = { raw: text.slice(0, 200) }; }
  return { status: res.status, data, headers: res.headers, text };
}

let createdUserIds = [];
let groupId = null;
let classId = null;
try {
  const health = await api('/api/health');
  check('health', health.status === 200, `status ${health.status}`);

  // Đọc định dạng hash từ một user bất kỳ? Không đọc hash thật. Dùng hashPassword
  // theo auth.ts: kiểm tra bằng đăng nhập, nếu fail sẽ báo.
  const mkUser = async (name, email, role, studentCode) => {
    const password = `Test${stamp}!a`;
    const r = await pool.query(
      `INSERT INTO users (full_name, email, password_hash, role, student_code, is_active, must_change_password, password_is_default)
       VALUES ($1,$2,$3,$4,$5,1,0,0) RETURNING id`,
      [name, email, hashPassword(password), role, studentCode],
    );
    createdUserIds.push(r.rows[0].id);
    return { id: r.rows[0].id, email, password, studentCode };
  };
  const leader = await mkUser('TESTDH Leader', `testdh-leader-${stamp}@example.com`, 'leader', `TESTDH${stamp}L`);
  const member = await mkUser('TESTDH Member', `testdh-member-${stamp}@example.com`, 'member', `TESTDH${stamp}M`);
  const lecturer = await mkUser('TESTDH Lecturer', `testdh-lecturer-${stamp}@example.com`, 'lecturer', '');

  const login = async (identifier, password, expectedRole) => {
    const r = await api('/api/auth/login', null, { method: 'POST', body: JSON.stringify({ identifier, password, expectedRole }) });
    return r;
  };
  const leaderLogin = await login(leader.studentCode, leader.password, 'student');
  check('login leader', leaderLogin.status === 200 && Boolean(leaderLogin.data.token), `status ${leaderLogin.status} ${leaderLogin.data.error || ''}`);
  const memberLogin = await login(member.studentCode, member.password, 'student');
  check('login member', memberLogin.status === 200 && Boolean(memberLogin.data.token), `status ${memberLogin.status}`);
  const lecturerLogin = await login(lecturer.email, lecturer.password, 'lecturer');
  check('login lecturer', lecturerLogin.status === 200 && Boolean(lecturerLogin.data.token), `status ${lecturerLogin.status}`);
  const lt = leaderLogin.data.token, mt = memberLogin.data.token, gt = lecturerLogin.data.token;
  if (!lt || !mt || !gt) throw new Error('Không đăng nhập được tài khoản test, dừng test API.');

  // Nhóm + dự án + thành viên (trực tiếp DB cho phần setup, API cho phần kiểm tra)
  const clsRes = await pool.query(
    `INSERT INTO classes (lecturer_id, name, course_code) VALUES ($1, $2, 'TESTDH') RETURNING id`,
    [lecturer.id, `TESTDH Lop ${stamp}`],
  );
  classId = clsRes.rows[0].id;
  const g = await pool.query(
    `INSERT INTO groups (name, course_code, description, created_by, class_id) VALUES ($1,'TESTDH','test',$2,$3) RETURNING id`,
    [`TESTDH Nhom ${stamp}`, leader.id, classId],
  );
  groupId = g.rows[0].id;
  await pool.query(`INSERT INTO group_members (group_id,user_id,group_role) VALUES ($1,$2,'leader'),($1,$3,'member')`, [groupId, leader.id, member.id]);
  const proj = await api('/api/projects', lt, { method: 'POST', body: JSON.stringify({ groupId, name: `TESTDH Du an ${stamp}`, description: 'test' }) });
  check('create project', proj.status === 201, `status ${proj.status} ${proj.data.error || ''}`);
  const projectId = proj.data.id;

  const past = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const future = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const t1 = await api('/api/tasks', lt, { method: 'POST', body: JSON.stringify({
    projectId, title: 'TESTDH viec mot', assigneeStudentCode: member.studentCode, dueDate: past, taskCode: 'NV01', weightPercent: 50 }) });
  check('create task NV01 weight50 by student code', t1.status === 201 && t1.data.taskCode === 'NV01', `status ${t1.status} ${t1.data.error || ''}`);
  const t2 = await api('/api/tasks', lt, { method: 'POST', body: JSON.stringify({
    projectId, title: 'TESTDH viec hai', assigneeId: leader.id, dueDate: future, weightPercent: 30 }) });
  check('create task auto code weight30', t2.status === 201 && Boolean(t2.data.taskCode), `code ${t2.data.taskCode}`);
  // Chấm thử khi tổng trọng số đang 80% (chưa đủ 100%) - không còn bị chặn lỗi 400
  const evalBefore100 = await api(`/api/tasks/${t1.data.id}/evaluate`, lt, { method: 'POST', body: JSON.stringify({ percent: 90, note: 'TESTDH-80' }) });
  check('evaluate allowed when total weight != 100%', evalBefore100.status === 200, `status ${evalBefore100.status} ${evalBefore100.data.error || ''}`);
  const t3 = await api('/api/tasks', lt, { method: 'POST', body: JSON.stringify({
    projectId, title: 'TESTDH viec ba', assigneeId: member.id, dueDate: future, weightPercent: 20 }) });
  check('create task weight20 total100', t3.status === 201, `status ${t3.status}`);

  const submit = await api(`/api/tasks/${t1.data.id}`, mt, { method: 'PATCH', body: JSON.stringify({ action: 'submit' }) });
  check('submit late allowed', submit.status === 200, `status ${submit.status}`);
  const tasks = await api(`/api/tasks?projectId=${projectId}`, lt);
  const task1 = (tasks.data.tasks || []).find((t) => t.id === t1.data.id);
  check('late marked', Number(task1?.late_minutes) > 0, `late_minutes=${task1?.late_minutes}`);

  const evalByMember = await api(`/api/tasks/${t1.data.id}/evaluate`, mt, { method: 'POST', body: JSON.stringify({ percent: 100 }) });
  check('member cannot evaluate', evalByMember.status === 403, `status ${evalByMember.status}`);
  const evalByLecturer = await api(`/api/tasks/${t1.data.id}/evaluate`, gt, { method: 'POST', body: JSON.stringify({ percent: 100 }) });
  check('lecturer cannot evaluate (intervention off)', evalByLecturer.status === 403, `status ${evalByLecturer.status}`);

  for (const [task, percent] of [[t1.data.id, 100], [t2.data.id, 80], [t3.data.id, 50]]) {
    const r = await api(`/api/tasks/${task}/evaluate`, lt, { method: 'POST', body: JSON.stringify({ percent, note: 'TESTDH' }) });
    check(`evaluate ${percent}%`, r.status === 200, `status ${r.status} ${r.data.error || ''}`);
  }
  const scores = await api(`/api/scores?scope=group&id=${groupId}`, lt);
  const projSummary = scores.data.summary?.projects?.[0];
  check('group score 8.4', scores.status === 200 && projSummary?.groupScore === 8.4, `groupScore=${projSummary?.groupScore} percent=${projSummary?.groupPercent}`);
  const memberScore = (scores.data.summary?.students || []).find((s) => s.studentCode === member.studentCode);
  const leaderScore = (scores.data.summary?.students || []).find((s) => s.studentCode === leader.studentCode);
  // WebPA mềm 50/50 (N=2, G=8.4): member đóng góp 60/84=71.4% -> 10.0; leader đóng góp 24/84=28.6% -> 6.6
  check(
    'contribution WebPA soft scores fair',
    memberScore?.contributionPercent === 71.4 && memberScore?.score === 10 && leaderScore?.contributionPercent === 28.6 && leaderScore?.score === 6.6,
    `mem=${memberScore?.contributionPercent}%/${memberScore?.score} lead=${leaderScore?.contributionPercent}%/${leaderScore?.score}`,
  );

  const mine = await api('/api/scores/mine', mt);
  check(
    'scores mine returns contribution & fair score',
    mine.status === 200 && mine.data.score === 10 && mine.data.contributionPercent === 71.4 && mine.data.qualityPercent === 85.7,
    `score=${mine.data.score} contrib=${mine.data.contributionPercent} quality=${mine.data.qualityPercent}`,
  );

  // Giảng viên nhập điểm nhóm 8.0 + chuyển chế độ WebPA chặt 100%
  const setLecturerScore = await api(`/api/projects/${projectId}/scoring`, gt, {
    method: 'PATCH',
    body: JSON.stringify({ lecturerScore: 8.0, scoringMode: 'webpa_strict' }),
  });
  check('lecturer sets base score & strict mode', setLecturerScore.status === 200 && setLecturerScore.data.lecturerScore === 8, `status ${setLecturerScore.status}`);
  const strictScores = await api(`/api/scores?scope=group&id=${groupId}`, gt);
  const strictLeader = (strictScores.data.summary?.students || []).find((s) => s.studentCode === leader.studentCode);
  check('webpa strict with lecturer score 8.0', strictLeader?.score === 4.6, `leader=${strictLeader?.score}`);

  // Khôi phục lại điểm tự tính + chế độ mềm và test chia đều trọng số 100%
  await api(`/api/projects/${projectId}/scoring`, gt, { method: 'PATCH', body: JSON.stringify({ lecturerScore: null, scoringMode: 'webpa_soft' }) });
  const eqDenied = await api(`/api/projects/${projectId}/weights/equalize`, mt, { method: 'POST', body: '{}' });
  check('member cannot equalize weights', eqDenied.status === 403, `status ${eqDenied.status}`);
  const eqOk = await api(`/api/projects/${projectId}/weights/equalize`, lt, { method: 'POST', body: '{}' });
  check('leader equalizes weights to 100%', eqOk.status === 200 && eqOk.data.count === 3, `weights=${JSON.stringify(eqOk.data.weights || [])}`);

  const history = await api(`/api/tasks/${t1.data.id}/evaluations`, mt);
  check('evaluation history', history.status === 200 && (history.data.history || []).length >= 1, `count=${(history.data.history || []).length}`);

  const xlsxRes = await fetch(`${BASE}/api/scores/export.xlsx?scope=group&id=${groupId}`, { headers: { Authorization: `Bearer ${lt}` } });
  const xlsxBuf = Buffer.from(await xlsxRes.arrayBuffer());
  check('export scores xlsx', xlsxRes.status === 200 && xlsxBuf.slice(0, 2).toString() === 'PK', `status ${xlsxRes.status} bytes ${xlsxBuf.length}`);
  const xlsxDenied = await api(`/api/scores/export.xlsx?scope=group&id=${groupId}`, mt);
  check('member cannot export group scores', xlsxDenied.status === 403, `status ${xlsxDenied.status}`);

  const pdfRes = await fetch(`${BASE}/api/progress/export.pdf?groupId=${groupId}`, { headers: { Authorization: `Bearer ${lt}` } });
  const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
  check('export progress pdf', pdfRes.status === 200 && pdfBuf.slice(0, 4).toString() === '%PDF', `status ${pdfRes.status} bytes ${pdfBuf.length}`);

  const search = await api(`/api/search?q=${encodeURIComponent('TESTDH')}`, lt);
  check('global search', search.status === 200 && (search.data.results || []).length > 0, `results=${(search.data.results || []).length}`);
  const notif = await api('/api/notifications', mt);
  check('notifications', notif.status === 200 && (notif.data.notifications || []).length > 0, `count=${(notif.data.notifications || []).length} unread=${notif.data.unreadCount}`);
  const chart = await api(`/api/progress/chart?groupId=${groupId}`, lt);
  check('progress chart snapshot', chart.status === 200 && (chart.data.points || []).length >= 1, `points=${(chart.data.points || []).length}`);

  const googleStatus = await api('/api/integrations/google/status', lt);
  check(
    'google status hides missingEnv',
    googleStatus.status === 200 && !('missingEnv' in googleStatus.data),
    `configured=${googleStatus.data.configured} connected=${googleStatus.data.connected}`,
  );
  const sync = await api('/api/scores/sheets/sync', lt, { method: 'POST', body: JSON.stringify({ scope: 'group', id: groupId }) });
  const syncErr = String(sync.data.error || '');
  check(
    'sheets sync honest without .env leak',
    [200, 400, 409].includes(sync.status) && !syncErr.includes('.env') && !syncErr.includes('GOOGLE_CLIENT'),
    `status ${sync.status} ${syncErr || sync.data.spreadsheetUrl || ''}`,
  );

  const healthRes = await fetch(`${BASE}/api/health`);
  check(
    'security headers on health',
    healthRes.status === 200 &&
      healthRes.headers.get('x-content-type-options') === 'nosniff' &&
      healthRes.headers.get('x-frame-options') === 'DENY' &&
      !healthRes.headers.get('x-powered-by'),
    `nosniff=${healthRes.headers.get('x-content-type-options')} frame=${healthRes.headers.get('x-frame-options')}`,
  );

  const versionsRes = await api('/api/versions', lt);
  const hasPathLeak = (versionsRes.data.versions || []).some((v) => 'stored_rel_path' in v);
  check('versions API hides stored_rel_path', versionsRes.status === 200 && !hasPathLeak, `count=${(versionsRes.data.versions || []).length}`);

  const forgotReq = await fetch(`${BASE}/api/auth/forgot-password/request-code`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: member.email }),
  });
  const forgotData = await forgotReq.json().catch(() => ({}));
  check(
    'forgot password hides mockCode in HTTP JSON',
    [200, 503].includes(forgotReq.status) && !('mockCode' in forgotData),
    `status ${forgotReq.status} ${forgotData.error || forgotData.message || ''}`,
  );

  // Verify forgot-password confirm & change-password with controlled DB OTP hash
  const testOtp = '654321';
  const otpHash = crypto.createHash('sha256').update(`${member.id}:${testOtp}`).digest('hex');
  await pool.query('UPDATE password_change_codes SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [member.id]);
  await pool.query(
    `INSERT INTO password_change_codes (user_id, target_email, code_hash, expires_at)
     VALUES ($1, $2, $3, now() + interval '10 minutes')`,
    [member.id, member.email, otpHash],
  );
  const resetPw = `ResetPass#${stamp}`;
  const cfm = await api('/api/auth/forgot-password/confirm', null, {
    method: 'POST',
    body: JSON.stringify({ identifier: member.email, code: testOtp, newPassword: resetPw }),
  });
  check('forgot password confirm succeeds', cfm.status === 200, `status ${cfm.status} ${cfm.data.error || ''}`);
  const relogin = await api('/api/auth/login', null, {
    method: 'POST',
    body: JSON.stringify({ identifier: member.studentCode, password: resetPw }),
  });
  check('login with reset password', relogin.status === 200 && Boolean(relogin.data.token), `status ${relogin.status}`);
  const changedPw = `ChangedPass#${stamp}`;
  const chgRes = await api('/api/auth/change-password', relogin.data.token, {
    method: 'POST',
    body: JSON.stringify({ currentPassword: resetPw, newPassword: changedPw }),
  });
  check('authenticated change-password succeeds', chgRes.status === 200 && Boolean(chgRes.data.token), `status ${chgRes.status}`);
  const mtLatest = chgRes.data.token || relogin.data.token;

  // Socket.IO 2-way Realtime Messaging (1-N & N-1 isolation)
  try {
    const { io } = await import('socket.io-client');
    const connectClient = (token) =>
      new Promise((resolve, reject) => {
        const s = io(BASE, { auth: { token }, transports: ['websocket'], timeout: 5000 });
        const t = setTimeout(() => { s.close(); reject(new Error('timeout')); }, 6000);
        s.on('connect', () => { clearTimeout(t); resolve(s); });
        s.on('connect_error', (err) => { clearTimeout(t); s.close(); reject(err); });
      });

    const [sockLect, sockLead, sockMem] = await Promise.all([
      connectClient(gt),
      connectClient(lt),
      connectClient(mtLatest),
    ]);
    const lectMsgs = [];
    const leadMsgs = [];
    const memMsgs = [];
    const memDataChanged = [];
    sockLect.on('message:new', (m) => lectMsgs.push(m));
    sockLead.on('message:new', (m) => leadMsgs.push(m));
    sockMem.on('message:new', (m) => memMsgs.push(m));
    sockMem.on('data:changed', (p) => memDataChanged.push(p));

    // 1) Lecturer -> group (1-N)
    const msg1 = await api(`/api/messages/groups/${groupId}`, gt, {
      method: 'POST',
      body: JSON.stringify({ body: `TESTDH GV -> nhom ${stamp}` }),
    });
    await new Promise((r) => setTimeout(r, 250));
    check(
      'realtime 1-N lecturer message reaches leader & member',
      msg1.status === 201 &&
        leadMsgs.some((m) => m.id === msg1.data.message?.id) &&
        memMsgs.some((m) => m.id === msg1.data.message?.id),
      `lead=${leadMsgs.length} mem=${memMsgs.length}`,
    );

    // 2) Leader -> lecturer (N-1, isolated from member)
    const msg2 = await api(`/api/messages/groups/${groupId}`, lt, {
      method: 'POST',
      body: JSON.stringify({ body: `TESTDH SV -> GV ${stamp}` }),
    });
    await new Promise((r) => setTimeout(r, 250));
    const memberSawN1 = memMsgs.some((m) => m.id === msg2.data.message?.id);
    const memberSawMsgRefresh = memDataChanged.some((p) => p?.scope === 'messages');
    check(
      'realtime N-1 reaches lecturer and isolates member',
      msg2.status === 201 &&
        lectMsgs.some((m) => m.id === msg2.data.message?.id) &&
        !memberSawN1 &&
        !memberSawMsgRefresh,
      `lect=${lectMsgs.length} memberSawN1=${memberSawN1} memberSawDataChanged=${memberSawMsgRefresh}`,
    );

    // 3) Lecturer marks active group read -> unreadCount drops to 0
    const markRead = await api(`/api/messages/groups/${groupId}/read`, gt, { method: 'POST', body: '{}' });
    const convs = await api('/api/messages/conversations', gt);
    const conv = (convs.data.conversations || []).find((c) => Number(c.groupId) === Number(groupId));
    check('mark group messages read clears unreadCount', markRead.status === 200 && conv?.unreadCount === 0, `unread=${conv?.unreadCount}`);

    sockLect.close();
    sockLead.close();
    sockMem.close();
  } catch (err) {
    check('realtime 2-way messaging', false, err instanceof Error ? err.message : String(err));
  }
} catch (err) {
  check('test run', false, err instanceof Error ? err.message : String(err));
} finally {
  // Dọn dữ liệu test: nhóm (cascade dự án/nhiệm vụ), lớp rồi user test.
  try {
    if (groupId) await pool.query('DELETE FROM groups WHERE id = $1', [groupId]);
    if (classId) await pool.query('DELETE FROM classes WHERE id = $1', [classId]);
    if (createdUserIds.length) {
      await pool.query('DELETE FROM notifications WHERE user_id = ANY($1)', [createdUserIds]);
      await pool.query('DELETE FROM activity_logs WHERE user_id = ANY($1)', [createdUserIds]);
      await pool.query('DELETE FROM refresh_tokens WHERE user_id = ANY($1)', [createdUserIds]);
      await pool.query('DELETE FROM users WHERE id = ANY($1)', [createdUserIds]);
    }
    console.log('CLEANUP done');
  } catch (err) {
    console.log(`CLEANUP FAIL ${err instanceof Error ? err.message : err}`);
  }
  await pool.end();
  const passed = results.filter((r) => r.ok).length;
  console.log(`RESULT ${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
}
