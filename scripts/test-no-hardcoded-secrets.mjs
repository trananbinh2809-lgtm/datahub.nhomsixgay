// Kiểm tra không còn mật khẩu/token/secret ghi cứng (hardcode) trong mã nguồn.
// Chạy: node scripts/test-no-hardcoded-secrets.mjs
// Quét src/, server/, scripts/ và server.ts. Thoát mã 1 nếu phát hiện.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const targets = ['src', 'server', 'scripts', 'server.ts'];
const exts = new Set(['.ts', '.tsx', '.js', '.mjs', '.py']);
const self = path.basename(fileURLToPath(import.meta.url));

// Giá trị literal không phải bí mật: tên trường/khóa ánh xạ cột Excel, chuỗi rỗng.
const ALLOW_VALUES = new Set(['password', 'pass', 'matkhau', '']);

const patterns = [
  // const X_PASSWORD / X_SECRET / X_TOKEN = 'literal'
  /\b[A-Z][A-Z0-9_]*(?:PASSWORD|SECRET|TOKEN)[A-Z0-9_]*\s*=\s*(['"`])([^'"`]+)\1/,
  // const PW = 'literal' / const password = 'literal'
  /\b(?:const|let|var)\s+(?:PW|password|passwd|secret|token)\s*=\s*(['"`])([^'"`]+)\1/i,
  // hashPassword('literal')
  /\bhashPassword\s*\(\s*(['"`])([^'"`]+)\1/,
  // password: 'literal' (gửi đăng nhập / tạo tài khoản bằng mật khẩu cứng)
  /\bpassword\s*:\s*(['"`])([^'"`]+)\1/,
  // process.env.X_SECRET || 'literal' (fallback bí mật cứng)
  /process\.env\.[A-Z0-9_]*(?:SECRET|PASSWORD|TOKEN)[A-Z0-9_]*\s*\|\|\s*(['"`])([^'"`]+)\1/,
];

function walk(p, out) {
  const st = fs.statSync(p);
  if (st.isDirectory()) {
    for (const name of fs.readdirSync(p)) walk(path.join(p, name), out);
  } else if (exts.has(path.extname(p)) && path.basename(p) !== self) {
    out.push(p);
  }
  return out;
}

const files = targets.flatMap((t) => {
  const p = path.join(root, t);
  return fs.existsSync(p) ? walk(p, []) : [];
});

const findings = [];
for (const file of files) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach((line, i) => {
    for (const re of patterns) {
      const m = line.match(re);
      // Bỏ qua: giá trị cho phép, template có nội suy ${...} (mật khẩu test sinh
      // theo thời gian), và hằng tên sự kiện *_EVENT (không phải bí mật).
      if (m && !ALLOW_VALUES.has(m[2]) && !m[2].includes('${') && !/_EVENT\b/.test(line)) {
        findings.push(`${path.relative(root, file)}:${i + 1}`);
        break;
      }
    }
  });
}

if (findings.length > 0) {
  console.error(`FAIL: còn ${findings.length} chỗ ghi cứng mật khẩu/secret:`);
  for (const f of findings) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(`PASS: không còn mật khẩu/secret ghi cứng trong ${files.length} file đã quét.`);
