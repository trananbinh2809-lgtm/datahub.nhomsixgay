import 'dotenv/config';
import pg from 'pg';
import crypto from 'node:crypto';
const BASE = process.env.DATAHUB_BASE || 'http://localhost:3000';
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});
const stamp=Date.now().toString().slice(-8);
const results=[]; const ids=[]; let before=null;
const check=(n,ok,d='')=>{results.push(ok);console.log(`${ok?'PASS':'FAIL'} ${n}${d?' — '+d:''}`)};
const hash=p=>{const s=crypto.randomBytes(16).toString('hex');return `${s}:${crypto.scryptSync(p,s,64).toString('hex')}`};
async function api(path,opts={}){const r=await fetch(BASE+path,{...opts,headers:{'Content-Type':'application/json',...(opts.headers||{})}});const t=await r.text();let d={};try{d=JSON.parse(t)}catch{d={raw:t.slice(0,160)}}return{status:r.status,data:d,headers:r.headers}}
try{
 const health=await api('/api/health'); check('health 200',health.status===200,`status ${health.status} ${JSON.stringify(health.data).slice(0,120)}`);
 const root=await fetch(BASE+'/'); const html=await root.text(); check('root page 200',root.status===200,`status ${root.status} bytes ${html.length}`);
 const asset=(html.match(/src="([^"]+\.js)"/)||[])[1]; if(asset){const a=await fetch(BASE+asset);check('main JS asset loads',a.status===200,`${asset} status ${a.status}`)}else check('main JS asset found',false,'no script src in html');
 before=(await pool.query('SELECT COUNT(*)::int c FROM users')).rows[0].c;
 const mk=async(name,email,role,code='')=>{const password=`Test${stamp}!a`;const r=await pool.query(`INSERT INTO users(full_name,email,password_hash,role,student_code,is_active,must_change_password,password_is_default) VALUES($1,$2,$3,$4,$5,1,0,0) RETURNING id`,[name,email,hash(password),role,code]);ids.push(r.rows[0].id);return{email,password,code}};
 const admin=await mk('TESTLG Admin',`testlg-admin-${stamp}@example.com`,'admin');
 const lecturer=await mk('TESTLG GV',`testlg-gv-${stamp}@example.com`,'lecturer');
 const student=await mk('TESTLG SV',`testlg-sv-${stamp}@example.com`,'member',`TLG${stamp}`);
 const login=(identifier,password,expectedRole)=>api('/api/auth/login',{method:'POST',body:JSON.stringify({identifier,password,expectedRole})});
 for(const [label,u,idf,role] of [['admin',admin,admin.email,'admin'],['lecturer',lecturer,lecturer.email,'lecturer'],['student',student,student.code,'student']]){
   const r=await login(idf,u.password,role);
   check(`login ${label}`,r.status===200&&Boolean(r.data.token),`status ${r.status} ${r.data.error||''}`);
   if(r.data.token){const me=await api('/api/auth/me',{headers:{Authorization:`Bearer ${r.data.token}`}});check(`me ${label}`,me.status===200,`status ${me.status}`)}
 }
 const wrongRole=await login(lecturer.email,lecturer.password,'admin'); check('wrong role tab blocked 403',wrongRole.status===403,`status ${wrongRole.status} ${wrongRole.data.error||''}`);
 const wrongPw=await login(admin.email,'WrongPass123!','admin'); check('wrong password 401',wrongPw.status===401,`status ${wrongPw.status} ${wrongPw.data.error||''}`);
}finally{
 for(const id of ids){await pool.query('DELETE FROM refresh_tokens WHERE user_id=$1',[id]).catch(()=>{});await pool.query('DELETE FROM activity_logs WHERE user_id=$1',[id]).catch(()=>{});await pool.query('DELETE FROM admin_audit_logs WHERE admin_id=$1',[id]).catch(()=>{});await pool.query('DELETE FROM notifications WHERE user_id=$1',[id]).catch(()=>{});await pool.query('DELETE FROM users WHERE id=$1',[id]).catch(()=>{})}
 const left=(await pool.query('SELECT COUNT(*)::int c FROM users')).rows[0].c;
 check('cleanup users back to before',before!==null&&left===before,`users=${left}/${before}`);
 await pool.end();
}
console.log(`RESULT ${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean)?0:1);
