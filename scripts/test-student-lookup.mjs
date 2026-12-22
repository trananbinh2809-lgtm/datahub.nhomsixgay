import 'dotenv/config';
import pg from 'pg';
import crypto from 'node:crypto';
const BASE = process.env.DATAHUB_BASE || 'http://localhost:3000';
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const stamp = Date.now().toString().slice(-8);
const results = []; const ids = []; let before = null;
const check = (n, ok, d = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${d ? ' — ' + d : ''}`); };
const hash = (p) => { const s = crypto.randomBytes(16).toString('hex'); return `${s}:${crypto.scryptSync(p, s, 64).toString('hex')}`; };
async function api(path, opts = {}) {
  const r = await fetch(BASE + path, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) } });
  const t = await r.text(); let d = {}; try { d = JSON.parse(t); } catch { d = { raw: t.slice(0, 160) }; }
  return { status: r.status, data: d };
}
try {
  const health = await api('/api/health');
  check('health 200', health.status === 200, `status ${health.status}`);
  before = (await pool.query('SELECT COUNT(*)::int c FROM users')).rows[0].c;
  const mk = async (name, email, role, code = '') => {
    const password = `Test${stamp}!a`;
    const r = await pool.query(
      `INSERT INTO users(full_name,email,password_hash,role,student_code,is_active,must_change_password,password_is_default)
       VALUES($1,$2,$3,$4,$5,1,0,0) RETURNING id`,
      [name, email, hash(password), role, code],
    );
    ids.push(r.rows[0].id);
    return { email, password, code };
  };
  const lecturer = await mk('TESTLK GV', `testlk-gv-${stamp}@example.com`, 'lecturer');
  const student = await mk('Nguyen Van Test Lookup', `testlk-sv-${stamp}@example.com`, 'member', `TLK${stamp}`);
  const login = (identifier, password, expectedRole) =>
    api('/api/auth/login', { method: 'POST', body: JSON.stringify({ identifier, password, expectedRole }) });
  const gv = await login(lecturer.email, lecturer.password, 'lecturer');
  check('login lecturer', gv.status === 200 && Boolean(gv.data.token), `status ${gv.status}`);
  const auth = { Authorization: `Bearer ${gv.data.token}` };
  const found = await api(`/api/students/lookup?studentCode=${encodeURIComponent(student.code.toLowerCase())}`, { headers: auth });
  check('lookup found autofills fullName', found.status === 200 && found.data.student?.fullName === 'Nguyen Van Test Lookup',
    `status ${found.status} name=${found.data.student?.fullName || found.data.error || ''}`);
  const missing = await api(`/api/students/lookup?studentCode=NOPE${stamp}`, { headers: auth });
  check('lookup missing 404', missing.status === 404, `status ${missing.status} ${missing.data.error || ''}`);
  const sv = await login(student.code, student.password, 'student');
  const forbidden = await api(`/api/students/lookup?studentCode=${encodeURIComponent(student.code)}`,
    { headers: { Authorization: `Bearer ${sv.data.token}` } });
  check('member cannot lookup 403', forbidden.status === 403, `status ${forbidden.status}`);
  const anon = await api(`/api/students/lookup?studentCode=${encodeURIComponent(student.code)}`);
  check('anonymous blocked 401', anon.status === 401, `status ${anon.status}`);
} finally {
  for (const id of ids) {
    await pool.query('DELETE FROM refresh_tokens WHERE user_id=$1', [id]).catch(() => {});
    await pool.query('DELETE FROM activity_logs WHERE user_id=$1', [id]).catch(() => {});
    await pool.query('DELETE FROM notifications WHERE user_id=$1', [id]).catch(() => {});
    await pool.query('DELETE FROM users WHERE id=$1', [id]).catch(() => {});
  }
  const left = (await pool.query('SELECT COUNT(*)::int c FROM users')).rows[0].c;
  check('cleanup users back to before', before !== null && left === before, `users=${left}/${before}`);
  await pool.end();
}
console.log(`RESULT ${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
