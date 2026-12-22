import 'dotenv/config';
import pg from 'pg';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
const BASE = process.env.DATAHUB_BASE || 'http://localhost:3000';
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const stamp = Date.now().toString().slice(-8);
const results = []; const userIds = []; let groupId = null; let group2Id = null; let classId = null; let before = null;
const check = (n, ok, d = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${d ? ' — ' + d : ''}`); };
const hash = (p) => { const s = crypto.randomBytes(16).toString('hex'); return `${s}:${crypto.scryptSync(p, s, 64).toString('hex')}`; };
async function api(pathname, opts = {}) {
  const r = await fetch(BASE + pathname, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) } });
  const t = await r.text(); let d = {}; try { d = JSON.parse(t); } catch { d = { raw: t.slice(0, 160) }; }
  return { status: r.status, data: d };
}
const auth = (token) => ({ Authorization: `Bearer ${token}` });
try {
  before = (await pool.query('SELECT COUNT(*)::int c FROM users')).rows[0].c;
  const mk = async (name, role, code = '') => {
    const email = `testtc-${role}-${stamp}-${userIds.length}@example.com`;
    const password = `Test${stamp}!a`;
    const r = await pool.query(
      `INSERT INTO users(full_name,email,password_hash,role,student_code,is_active,must_change_password,password_is_default)
       VALUES($1,$2,$3,$4,$5,1,0,0) RETURNING id`, [name, email, hash(password), role, code]);
    userIds.push(r.rows[0].id);
    return { id: r.rows[0].id, email, password, code };
  };
  const lecturer = await mk('TESTTC Giang Vien', 'lecturer');
  const leader = await mk('TESTTC Truong Nhom', 'leader', `TCL${stamp}`);
  const m1 = await mk('TESTTC Thanh Vien Mot', 'member', `TCM1${stamp}`);
  const m2 = await mk('TESTTC Thanh Vien Hai', 'member', `TCM2${stamp}`);
  const login = async (u, expectedRole) => {
    const idf = expectedRole === 'student' ? u.code : u.email;
    const r = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ identifier: idf, password: u.password, expectedRole }) });
    return r.data.token;
  };
  const [gvT, ldT, m1T, m2T] = [await login(lecturer, 'lecturer'), await login(leader, 'student'), await login(m1, 'student'), await login(m2, 'student')];
  check('login 4 roles', gvT && ldT && m1T && m2T);

  const g = await api('/api/groups', { method: 'POST', headers: auth(ldT), body: JSON.stringify({ name: `TESTTC Nhom ${stamp}` }) });
  groupId = g.data.id;
  check('leader creates group', g.status === 201 && groupId, `status ${g.status}`);

  const cls = await pool.query('INSERT INTO classes(lecturer_id,name) VALUES($1,$2) RETURNING id', [lecturer.id, `TESTTC Lop ${stamp}`]);
  classId = cls.rows[0].id;
  await pool.query('UPDATE groups SET class_id=$1 WHERE id=$2', [classId, groupId]);

  const memberProject = await api('/api/projects', { method: 'POST', headers: auth(m1T), body: JSON.stringify({ groupId, name: 'TESTTC Du an thanh vien' }) });
  check('member cannot create project 403', memberProject.status === 403, `status ${memberProject.status}`);
  const proj = await api('/api/projects', { method: 'POST', headers: auth(ldT), body: JSON.stringify({ groupId, name: `TESTTC Du an ${stamp}`, dueDate: '2027-01-15T23:59:00+07:00' }) });
  const projectId = proj.data.id;
  check('leader creates project', proj.status === 201 && projectId, `status ${proj.status} ${proj.data.error || ''}`);

  // QR invite: m1 joins by QR, m2 added manually by student code
  const qr = await api(`/api/groups/${groupId}/invite-qr`, { method: 'POST', headers: auth(ldT), body: '{}' });
  check('leader creates group invite QR', qr.status === 200 && qr.data.joinPath?.includes('joinGroup='), `status ${qr.status}`);
  const code = new URLSearchParams(qr.data.joinPath.split('?')[1]).get('joinGroup');
  const join = await api(`/api/groups/join/${code}`, { method: 'POST', headers: auth(m1T), body: '{}' });
  check('member joins group by QR', join.status === 201, `status ${join.status} ${join.data.error || ''}`);
  const manual = await api(`/api/groups/${groupId}/members`, { method: 'POST', headers: auth(ldT), body: JSON.stringify({ studentCode: m2.code, groupRole: 'member' }) });
  check('leader adds member manually by code', manual.status < 300, `status ${manual.status} ${manual.data.error || ''}`);

  const gvTask = await api('/api/tasks', { method: 'POST', headers: auth(gvT), body: JSON.stringify({ projectId, title: 'TESTTC GV tao viec' }) });
  check('lecturer cannot create task (view only) 403', gvTask.status === 403, `status ${gvTask.status}`);
  const memberTask = await api('/api/tasks', { method: 'POST', headers: auth(m1T), body: JSON.stringify({ projectId, title: 'TESTTC TV tao viec' }) });
  check('member cannot create task 403', memberTask.status === 403, `status ${memberTask.status}`);

  const t1 = await api('/api/tasks', { method: 'POST', headers: auth(ldT), body: JSON.stringify({ projectId, title: 'TESTTC Viec mot', taskCode: 'NV01', weightPercent: 50, dueDate: '2027-01-10T23:59:00+07:00' }) });
  const taskId = t1.data.id;
  check('leader creates unassigned task', t1.status === 201 && taskId, `status ${t1.status} ${t1.data.error || ''}`);

  const claim1 = await api(`/api/tasks/${taskId}`, { method: 'PATCH', headers: auth(m1T), body: JSON.stringify({ action: 'claim' }) });
  check('member1 claims task', claim1.status === 200, `status ${claim1.status}`);
  const claim2 = await api(`/api/tasks/${taskId}`, { method: 'PATCH', headers: auth(m2T), body: JSON.stringify({ action: 'claim' }) });
  check('member2 claim same task blocked 409 with holder', claim2.status === 409 && String(claim2.data.error).includes('Thanh Vien Mot'), `status ${claim2.status} ${claim2.data.error || ''}`);
  const unclaimWrong = await api(`/api/tasks/${taskId}`, { method: 'PATCH', headers: auth(m2T), body: JSON.stringify({ action: 'unclaim' }) });
  check('non-holder cannot unclaim 403', unclaimWrong.status === 403, `status ${unclaimWrong.status}`);
  const unclaim = await api(`/api/tasks/${taskId}`, { method: 'PATCH', headers: auth(m1T), body: JSON.stringify({ action: 'unclaim' }) });
  check('holder unclaims task', unclaim.status === 200, `status ${unclaim.status}`);
  const claim3 = await api(`/api/tasks/${taskId}`, { method: 'PATCH', headers: auth(m2T), body: JSON.stringify({ action: 'claim' }) });
  check('member2 claims after unclaim', claim3.status === 200, `status ${claim3.status}`);

  // Upload Word + PowerPoint samples as member, list + download
  const fd = new FormData();
  fd.append('projectId', String(projectId));
  fd.append('taskId', String(taskId));
  fd.append('workSummary', 'TESTTC chia se tai lieu');
  fd.append('files', new Blob(['PK\x03\x04 test docx content'], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), `TESTTC-bao-cao-${stamp}.docx`);
  fd.append('files', new Blob(['PK\x03\x04 test pptx content'], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }), `TESTTC-thuyet-trinh-${stamp}.pptx`);
  const up = await fetch(`${BASE}/api/files/upload`, { method: 'POST', headers: auth(m2T), body: fd });
  const upData = await up.json().catch(() => ({}));
  check('member uploads docx+pptx', up.status === 201 && upData.uploaded?.length === 2, `status ${up.status} ${upData.error || ''}`);
  const list = await api('/api/files', { headers: auth(m1T) });
  const mine = (list.data.files || []).filter((f) => String(f.latest_filename).includes(stamp));
  check('group sees shared files with uploader', mine.length === 2 && mine.every((f) => f.uploader_name && f.latest_uploaded_at), `found ${mine.length}`);
  if (mine[0]) {
    const dl = await fetch(`${BASE}/api/versions/${mine[0].current_version_id}/download`, { headers: auth(m1T) });
    check('download shared file', dl.status === 200, `status ${dl.status}`);
    await dl.arrayBuffer();
  }
  // Lecturer upload needs class group; here no class -> expect 403, documented
  const fd2 = new FormData();
  fd2.append('projectId', String(projectId));
  fd2.append('workSummary', 'TESTTC gv tai lieu');
  fd2.append('files', new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }), `TESTTC-gv-${stamp}.pdf`);
  const upGv = await fetch(`${BASE}/api/files/upload`, { method: 'POST', headers: auth(gvT), body: fd2 });
  check('lecturer uploads document to own class group', upGv.status === 201, `status ${upGv.status}`);
  const notifBefore = async (token) => (await api('/api/notifications', { headers: auth(token) })).data.unreadCount ?? 0;
  const [gvBefore, m1Before] = [await notifBefore(gvT), await notifBefore(m1T)];
  const msg = await api(`/api/messages/groups/${groupId}`, { method: 'POST', headers: auth(m1T), body: JSON.stringify({ body: `TESTTC sinh vien gui giang vien ${stamp}` }) });
  check('student sends message to lecturer', msg.status === 201, `status ${msg.status} ${msg.data.error || ''}`);
  const [gvAfter, m1After] = [await notifBefore(gvT), await notifBefore(m1T)];
  check('lecturer receives message notification', gvAfter > gvBefore, `unread ${gvBefore}->${gvAfter}`);
  check('sender does NOT receive own message notification', m1After === m1Before, `unread ${m1Before}->${m1After}`);
  // Lecturer opens conversation (GET) and replies; then switches to a second group
  const gvRead1 = await api(`/api/messages/groups/${groupId}`, { headers: auth(gvT) });
  check('lecturer opens group 1 conversation', gvRead1.status === 200 && (gvRead1.data.messages || []).some((x) => x.body.includes(stamp)), `status ${gvRead1.status} ${gvRead1.data.error || ''}`);
  const gvMsg = await api(`/api/messages/groups/${groupId}`, { method: 'POST', headers: auth(gvT), body: JSON.stringify({ body: `TESTTC giang vien tra loi nhom mot ${stamp}` }) });
  check('lecturer sends message to group 1', gvMsg.status === 201, `status ${gvMsg.status} ${gvMsg.data.error || ''}`);
  const m1Read = await api(`/api/messages/groups/${groupId}`, { headers: auth(m1T) });
  check('student opens conversation and sees lecturer reply', m1Read.status === 200 && (m1Read.data.messages || []).some((x) => x.body.includes('giang vien tra loi')), `status ${m1Read.status}`);
  const g2 = await api('/api/groups', { method: 'POST', headers: auth(ldT), body: JSON.stringify({ name: `TESTTC Nhom Hai ${stamp}` }) });
  group2Id = g2.data.id;
  await pool.query('UPDATE groups SET class_id=$1 WHERE id=$2', [classId, group2Id]);
  await api(`/api/groups/${group2Id}/members`, { method: 'POST', headers: auth(ldT), body: JSON.stringify({ studentCode: m1.code, groupRole: 'member' }) });
  const gvRead2 = await api(`/api/messages/groups/${group2Id}`, { headers: auth(gvT) });
  check('lecturer switches to group 2 conversation', gvRead2.status === 200, `status ${gvRead2.status} ${gvRead2.data.error || ''}`);
  const gvMsg2 = await api(`/api/messages/groups/${group2Id}`, { method: 'POST', headers: auth(gvT), body: JSON.stringify({ body: `TESTTC giang vien nhan nhom hai ${stamp}` }) });
  check('lecturer sends message to group 2', gvMsg2.status === 201, `status ${gvMsg2.status} ${gvMsg2.data.error || ''}`);
  const m1Msg2 = await api(`/api/messages/groups/${group2Id}`, { method: 'POST', headers: auth(m1T), body: JSON.stringify({ body: `TESTTC sinh vien nhom hai tra loi ${stamp}` }) });
  check('student in group 2 replies to lecturer', m1Msg2.status === 201, `status ${m1Msg2.status} ${m1Msg2.data.error || ''}`);
  const gvRead2b = await api(`/api/messages/groups/${group2Id}`, { headers: auth(gvT) });
  check('lecturer reopens group 2 and sees student reply', gvRead2b.status === 200 && (gvRead2b.data.messages || []).some((x) => x.body.includes('sinh vien nhom hai')), `status ${gvRead2b.status}`);
  const convs = await api('/api/messages/conversations', { headers: auth(gvT) });
  check('lecturer conversation list has both groups', convs.status === 200 && [groupId, group2Id].every((id) => (convs.data.conversations || []).some((c) => c.groupId === id)), `status ${convs.status}`);

  // Delete documents: only the poster deletes own; leader/lecturer cannot delete others', admin blocked
  const list2 = await api('/api/files', { headers: auth(m2T) });
  const myFiles = (list2.data.files || []).filter((f) => String(f.latest_filename).includes(stamp));
  check('can_delete flags for owner', myFiles.filter((f) => f.uploader_id === m2.id).every((f) => f.can_delete === true), `found ${myFiles.length}`);
  const leaderList = await api('/api/files', { headers: auth(ldT) });
  check('can_delete false for leader on member document', (leaderList.data.files || []).filter((f) => f.uploader_id === m2.id).every((f) => f.can_delete === false));
  const lecturerList = await api('/api/files', { headers: auth(gvT) });
  check('can_delete false for lecturer on student document', (lecturerList.data.files || []).filter((f) => f.uploader_id === m2.id).every((f) => f.can_delete === false));
  const m2File = myFiles.find((f) => f.uploader_id === m2.id);
  if (m2File) {
    const deniedDel = await api(`/api/files/${m2File.id}`, { method: 'DELETE', headers: auth(m1T) });
    check('non-owner member cannot delete 403', deniedDel.status === 403, `status ${deniedDel.status}`);
    const bulk = await api('/api/files/delete-many', { method: 'POST', headers: auth(m2T), body: JSON.stringify({ ids: [m2File.id] }) });
    check('owner bulk-deletes selected', bulk.status === 200 && bulk.data.deleted?.includes(m2File.id), `status ${bulk.status}`);
  }
  const list3 = await api('/api/files', { headers: auth(ldT) });
  const remaining = (list3.data.files || []).filter((f) => String(f.latest_filename).includes(stamp) && f.uploader_id === m2.id);
  if (remaining[0]) {
    const leaderDel = await api(`/api/files/${remaining[0].id}`, { method: 'DELETE', headers: auth(ldT) });
    check('leader cannot delete member document 403', leaderDel.status === 403, `status ${leaderDel.status}`);
    const lecturerDelStudent = await api(`/api/files/${remaining[0].id}`, { method: 'DELETE', headers: auth(gvT) });
    check('lecturer cannot delete student document 403', lecturerDelStudent.status === 403, `status ${lecturerDelStudent.status}`);
    const ownerDel = await api(`/api/files/${remaining[0].id}`, { method: 'DELETE', headers: auth(m2T) });
    check('poster deletes own document', ownerDel.status === 200, `status ${ownerDel.status}`);
  } else check('leader cannot delete member document 403', false, 'no remaining file');
  const list4 = await api('/api/files', { headers: auth(gvT) });
  const gvFile = (list4.data.files || []).find((f) => String(f.latest_filename).includes(stamp) && f.uploader_id === lecturer.id);
  if (gvFile) {
    const gvDel = await api(`/api/files/${gvFile.id}`, { method: 'DELETE', headers: auth(gvT) });
    check('lecturer deletes own document', gvDel.status === 200, `status ${gvDel.status}`);
  } else check('lecturer deletes own document', false, 'no lecturer file');
  const admin = await mk('TESTTC Admin', 'admin');
  const adminT = await login(admin, 'admin');
  const adminFiles = await api('/api/files', { headers: auth(adminT) });
  check('admin blocked from documents 403', adminFiles.status === 403, `status ${adminFiles.status}`);
} finally {
  try {
    if (groupId) {
      const assets = await pool.query('SELECT fa.id FROM file_assets fa JOIN projects p ON p.id=fa.project_id WHERE p.group_id=$1', [groupId]);
      for (const a of assets.rows) {
        const vers = await pool.query('SELECT stored_rel_path FROM file_versions WHERE file_asset_id=$1', [a.id]);
        for (const v of vers.rows) { try { fs.unlinkSync(path.join(process.cwd(), v.stored_rel_path)); } catch {} try { fs.unlinkSync(path.join(process.cwd(), 'data', v.stored_rel_path)); } catch {} }
        await pool.query('DELETE FROM file_versions WHERE file_asset_id=$1', [a.id]).catch(() => {});
        await pool.query('UPDATE file_assets SET current_version_id=NULL WHERE id=$1', [a.id]).catch(() => {});
        await pool.query('DELETE FROM file_assets WHERE id=$1', [a.id]).catch(() => {});
      }
      await pool.query('DELETE FROM activity_logs WHERE group_id=$1', [groupId]).catch(() => {});
      await pool.query('DELETE FROM notifications WHERE user_id = ANY($1)', [userIds]).catch(() => {});
      await pool.query('DELETE FROM messages WHERE group_id=$1', [groupId]).catch(() => {});
      if (group2Id) {
        await pool.query('DELETE FROM messages WHERE group_id=$1', [group2Id]).catch(() => {});
        await pool.query('DELETE FROM activity_logs WHERE group_id=$1', [group2Id]).catch(() => {});
        await pool.query('DELETE FROM groups WHERE id=$1', [group2Id]).catch((e) => console.log('cleanup group2 err', e.message));
      }
      await pool.query('DELETE FROM groups WHERE id=$1', [groupId]).catch((e) => console.log('cleanup group err', e.message));
      if (classId) await pool.query('DELETE FROM classes WHERE id=$1', [classId]).catch(() => {});
    }
    for (const id of userIds) {
      await pool.query('DELETE FROM refresh_tokens WHERE user_id=$1', [id]).catch(() => {});
      await pool.query('DELETE FROM activity_logs WHERE user_id=$1', [id]).catch(() => {});
      await pool.query('DELETE FROM notifications WHERE user_id=$1', [id]).catch(() => {});
      await pool.query('DELETE FROM users WHERE id=$1', [id]).catch((e) => console.log('cleanup user err', e.message));
    }
    const left = (await pool.query('SELECT COUNT(*)::int c FROM users')).rows[0].c;
    check('cleanup users back to before', before !== null && left === before, `users=${left}/${before}`);
  } finally { await pool.end(); }
}
console.log(`RESULT ${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
