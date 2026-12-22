import nodemailer from 'nodemailer';

// Gửi email qua SMTP cấu hình trong .env (không ghi cứng thông tin đăng nhập):
//   SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, SMTP_FROM
// Với Gmail: SMTP_HOST=smtp.gmail.com, SMTP_PORT=587, SMTP_SECURE=false,
// SMTP_PASS là mật khẩu ứng dụng (App Password), không phải mật khẩu Gmail thường.

interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
}

function readSmtpConfig(): SmtpConfig | null {
  const host = (process.env.SMTP_HOST || '').trim();
  const user = (process.env.SMTP_USER || '').trim();
  const pass = process.env.SMTP_PASS || '';
  if (!host || !user || !pass) return null;
  const portRaw = Number(process.env.SMTP_PORT);
  const port = Number.isFinite(portRaw) && portRaw > 0 ? portRaw : 587;
  const secureRaw = (process.env.SMTP_SECURE || '').trim().toLowerCase();
  const secure = secureRaw === 'true' || secureRaw === '1' || (secureRaw === '' && port === 465);
  const from = (process.env.SMTP_FROM || '').trim() || user;
  return { host, port, secure, user, pass, from };
}

export function isSmtpConfigured(): boolean {
  return readSmtpConfig() !== null;
}

export async function sendPasswordChangeCode(
  to: string,
  code: string,
  fullName: string,
  purpose: 'first-change' | 'forgot-password' = 'first-change',
): Promise<void> {
  const isReset = purpose === 'forgot-password';
  const subject = isReset
    ? 'DATAHUB - Mã xác thực đặt lại mật khẩu'
    : 'DATAHUB - Mã xác thực đổi mật khẩu lần đầu';
  const actionLabel = isReset ? 'đặt lại mật khẩu' : 'đổi mật khẩu lần đầu';

  if ((process.env.SMTP_MOCK || '').trim().toLowerCase() === 'true') {
    const mockTransporter = nodemailer.createTransport({ jsonTransport: true });
    await mockTransporter.sendMail({
      from: 'datahub@localhost',
      to,
      subject,
      text: `Mã xác thực ${actionLabel} của bạn là: ${code}`,
    });
    return;
  }
  const config = readSmtpConfig();
  if (!config) {
    throw new Error('SMTP chưa được cấu hình.');
  }
  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: { user: config.user, pass: config.pass },
  });
  await transporter.sendMail({
    from: config.from,
    to,
    subject,
    text: [
      `Xin chào ${fullName},`,
      '',
      `Mã xác thực ${actionLabel} của bạn là: ${code}`,
      'Mã có hiệu lực trong 10 phút và chỉ dùng được một lần.',
      '',
      'Nếu bạn không thực hiện yêu cầu này, hãy bỏ qua email này và báo cho quản trị viên.',
    ].join('\n'),
  });
}

// Trạng thái cấu hình SMTP: chỉ báo khóa nào có/thiếu, không trả giá trị.
export function smtpStatus(): {
  configured: boolean;
  mock: boolean;
  keys: Record<string, boolean>;
  missing: string[];
} {
  const keys: Record<string, boolean> = {
    SMTP_HOST: Boolean((process.env.SMTP_HOST || '').trim()),
    SMTP_PORT: Boolean((process.env.SMTP_PORT || '').trim()),
    SMTP_USER: Boolean((process.env.SMTP_USER || '').trim()),
    SMTP_PASS: Boolean(process.env.SMTP_PASS),
    SMTP_FROM: Boolean((process.env.SMTP_FROM || '').trim()),
  };
  const mock = (process.env.SMTP_MOCK || '').trim().toLowerCase() === 'true';
  const required = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'];
  return {
    configured: mock || isSmtpConfigured(),
    mock,
    keys,
    missing: mock ? [] : required.filter((k) => !keys[k]),
  };
}

export async function verifySmtp(): Promise<{ ok: boolean; mock: boolean; error?: string }> {
  if (smtpStatus().mock) {
    const transporter = nodemailer.createTransport({ jsonTransport: true });
    await transporter.sendMail({ from: 'datahub@localhost', to: 'test@localhost', subject: 'DATAHUB SMTP mock', text: 'mock' });
    return { ok: true, mock: true };
  }
  const config = readSmtpConfig();
  if (!config) return { ok: false, mock: false, error: 'SMTP chưa được cấu hình.' };
  try {
    const transporter = nodemailer.createTransport({
      host: config.host, port: config.port, secure: config.secure,
      auth: { user: config.user, pass: config.pass },
    });
    await transporter.verify();
    return { ok: true, mock: false };
  } catch (err) {
    return { ok: false, mock: false, error: err instanceof Error ? err.message : 'Không kết nối được SMTP.' };
  }
}
