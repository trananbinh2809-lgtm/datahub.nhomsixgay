// Kiểm tra vệ sinh mã nguồn: không còn mật khẩu mặc định giảng viên,
// không import/export thừa, script test đọc DATAHUB_BASE, form admin đúng.
// Chạy: node scripts/test-code-hygiene.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const findings = [];
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
function walk(dir, exts, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) walk(p, exts, out);
    else if (exts.has(path.extname(p))) out.push(p);
  }
  return out;
}
const codeFiles = [
  ...walk(path.join(root, 'src'), new Set(['.ts', '.tsx'])),
  ...walk(path.join(root, 'server'), new Set(['.ts'])),
  path.join(root, 'server.ts'),
];
const allCode = codeFiles.map((f) => fs.readFileSync(f, 'utf8')).join('\n');

// 1. Không còn cơ chế mật khẩu mặc định giảng viên ở bất cứ đâu.
for (const rel of ['README.md', '.env.example']) {
  if (/lecturerDefaultPassword|LECTURER_DEFAULT_PASSWORD/.test(read(rel))) {
    findings.push(`${rel}: còn tham chiếu mật khẩu mặc định giảng viên`);
  }
}
if (/lecturerDefaultPassword|LECTURER_DEFAULT_PASSWORD/.test(allCode)) {
  findings.push('src/server: còn tham chiếu mật khẩu mặc định giảng viên');
}

// 2. Không import thừa.
for (const file of codeFiles) {
  const s = fs.readFileSync(file, 'utf8');
  for (const m of s.matchAll(/import\s+(?:type\s+)?\{([^}]+)\}\s+from/g)) {
    const body = s.slice(m.index + m[0].length);
    for (const part of m[1].split(',')) {
      let name = part.trim().replace(/^type\s+/, '');
      if (!name) continue;
      if (name.includes(' as ')) name = name.split(' as ')[1].trim();
      if (!new RegExp(`\\b${name}\\b`).test(body)) {
        findings.push(`${path.relative(root, file)}: import thừa ${name}`);
      }
    }
  }
  for (const m of s.matchAll(/import\s+(\w+)\s+from/g)) {
    if (!new RegExp(`\\b${m[1]}\\b`).test(s.slice(m.index + m[0].length))) {
      findings.push(`${path.relative(root, file)}: import thừa ${m[1]}`);
    }
  }
}

// 3. Không export hàm không ai gọi (chỉ xét server/, nơi export là API nội bộ).
for (const file of codeFiles.filter((f) => f.includes(`${path.sep}server${path.sep}`))) {
  const s = fs.readFileSync(file, 'utf8');
  for (const m of s.matchAll(/export (?:async )?function (\w+)/g)) {
    const uses = (allCode.match(new RegExp(`\\b${m[1]}\\b`, 'g')) || []).length;
    if (uses <= 1) findings.push(`${path.relative(root, file)}: export thừa ${m[1]}`);
  }
}

// 4. Script test lấy địa chỉ server từ DATAHUB_BASE, không ghi cứng localhost.
for (const file of walk(path.join(root, 'scripts'), new Set(['.mjs']))) {
  const name = path.basename(file);
  if (!name.startsWith('test-') || name === 'test-code-hygiene.mjs' || name === 'test-no-hardcoded-secrets.mjs') continue;
  const s = fs.readFileSync(file, 'utf8');
  if (/const BASE\s*=\s*['"]http/.test(s)) {
    findings.push(`scripts/${name}: BASE ghi cứng, phải đọc DATAHUB_BASE`);
  }
}

// 5. Form admin: Tạo khoa có trường tên khoa; Tạo tài khoản bắt buộc mật khẩu,
//    không còn gợi ý mật khẩu mặc định.
const hierarchy = read('src/components/HierarchyView.tsx');
const facultyForm = hierarchy.slice(hierarchy.indexOf("formPopup('Tạo khoa'"), hierarchy.indexOf("formPopup('Tạo khóa'") > 0 ? hierarchy.indexOf("formPopup('Tạo khóa'") : hierarchy.indexOf("formPopup('Tạo khoa'") + 4000);
if (!facultyForm.includes('facultyName')) findings.push('HierarchyView: form Tạo khoa thiếu trường tên khoa');
if (/placeholder=\{accountRole === 'lecturer' \? 'Mặc định/.test(hierarchy)) {
  findings.push('HierarchyView: còn gợi ý mật khẩu mặc định');
}
const accountForm = hierarchy.slice(hierarchy.indexOf('id="create-account-form"'));
if (!/id="account-password"[\s\S]{0,300}required/.test(accountForm)) {
  findings.push('HierarchyView: form Tạo tài khoản chưa bắt buộc nhập mật khẩu');
}

// 6. Endpoint token Google chỉ khai một lần (DRY).
const scores = read('server/routes/scores.ts');
const tokenUrlCount = (scores.match(/oauth2\.googleapis\.com\/token/g) || []).length;
if (tokenUrlCount > 1) findings.push(`server/routes/scores.ts: endpoint token Google lặp ${tokenUrlCount} lần`);


// 7. OTP: chỉ một nơi tạo/gửi mã, không chép khối giữa hai luồng.
const auth = read('server/routes/auth.ts');
const count = (text, re) => (text.match(re) || []).length;
if (count(auth, /INSERT INTO password_change_codes/g) > 1) findings.push('auth.ts: INSERT mã OTP lặp nhiều nơi');
if (count(auth, /sendPasswordChangeCode\(/g) > 1) findings.push('auth.ts: gửi mã OTP lặp nhiều nơi');

// 8. Thêm thành viên lớp/nhóm/dự án: mỗi bảng một câu INSERT dùng chung
//    (group_members còn một INSERT thường cho QR vào nhóm, giữ vai trò cũ).
const hierarchyRoutes = read('server/routes/hierarchy.ts');
if (count(hierarchyRoutes, /INSERT INTO group_members/g) > 2) findings.push('hierarchy.ts: INSERT group_members lặp nhiều nơi');
if (count(hierarchyRoutes, /INSERT INTO class_members/g) > 1) findings.push('hierarchy.ts: INSERT class_members lặp nhiều nơi');
if (count(hierarchyRoutes, /INSERT INTO project_members/g) > 1) findings.push('hierarchy.ts: INSERT project_members lặp nhiều nơi');

// 9. Cảnh báo localhost chỉ khai một lần trong component dùng chung.
if (count(allCode, /Đang mở qua localhost/g) > 1) findings.push('src: cảnh báo localhost lặp nhiều nơi');
if (count(allCode, /window\.location\.hostname/g) > 1) findings.push('src: kiểm tra localhost lặp nhiều nơi');

// 10. Class bảng Tailwind gom về .data-table trong index.css.
if (/className="w-full text-left/.test(allCode)) findings.push('src: class bảng Tailwind còn chép trực tiếp');
if (!/\.data-table\s*\{/.test(read('src/index.css'))) findings.push('index.css: thiếu class .data-table dùng chung');

// 11. Import nội bộ phải khớp export của file đích (bắt lỗi gỡ export tưởng thừa
//     mà file khác vẫn import, ví dụ googleConfigured trong scores.ts).
const exportsOf = (file) => {
  const s = fs.readFileSync(file, 'utf8');
  const names = new Set();
  for (const m of s.matchAll(/export\s+(?:async\s+)?(?:function|class|const|let|var|interface|type|enum)\s+(\w+)/g)) names.add(m[1]);
  for (const m of s.matchAll(/export\s*\{([^}]+)\}/g)) {
    for (const part of m[1].split(',')) {
      const name = part.trim().replace(/^type\s+/, '');
      if (name) names.add(name.includes(' as ') ? name.split(' as ')[1].trim() : name);
    }
  }
  if (/export\s+default\b/.test(s)) names.add('default');
  return names;
};
const resolveLocal = (fromFile, spec) => {
  const base = path.resolve(path.dirname(fromFile), spec);
  for (const cand of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) {
    if (fs.existsSync(cand) && fs.statSync(cand).isFile()) return cand;
  }
  return null;
};
for (const file of codeFiles) {
  const s = fs.readFileSync(file, 'utf8');
  for (const m of s.matchAll(/import\s+(?:type\s+)?([^;'\"]+?)\s+from\s+['\"](\.[^'\"]+)['\"]/g)) {
    const spec = m[2];
    if (/\.(css|webp|jpg|jpeg|png|svg)$/.test(spec)) continue;
    const target = resolveLocal(file, spec);
    if (!target) {
      findings.push(`${path.relative(root, file)}: import không thấy file ${spec}`);
      continue;
    }
    const exported = exportsOf(target);
    const clause = m[1].trim();
    const named = clause.match(/\{([^}]+)\}/);
    if (named) {
      for (const part of named[1].split(',')) {
        const name = part.trim().replace(/^type\s+/, '').split(' as ')[0].trim();
        if (name && !exported.has(name)) {
          findings.push(`${path.relative(root, file)}: import ${name} nhưng ${path.relative(root, target)} không export`);
        }
      }
    }
    const defaultPart = clause.replace(/\{[^}]+\}/, '').replace(/,/g, ' ').trim();
    if (/^\w+$/.test(defaultPart) && !exported.has('default')) {
      findings.push(`${path.relative(root, file)}: import mặc định ${defaultPart} nhưng ${path.relative(root, target)} không có export default`);
    }
  }
}

if (findings.length > 0) {
  console.error(`FAIL: ${findings.length} vấn đề vệ sinh mã nguồn:`);
  for (const f of findings) console.error(`  - ${f}`);
  process.exit(1);
}
console.log('PASS: mã nguồn sạch theo các kiểm tra vệ sinh.');
