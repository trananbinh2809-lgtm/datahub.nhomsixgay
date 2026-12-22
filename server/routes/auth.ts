import crypto from 'node:crypto';
import type express from 'express';
import {
  authenticate,
  hashPassword,
  readRefreshCookie,
  REFRESH_COOKIE_NAME,
  refreshCookieOptions,
  revokeRefreshToken,
  verifyPassword,
  verifyRefreshToken,
  type AuthedRequest,
} from '../auth.ts';
import { logActivity, queryAll, queryOne, queryRun, withTransaction } from '../db.ts';
import {
  asString,
  asyncHandler,
  checkCookieOrigin,
  createRateLimiter,
  hashChangeCode,
  isPlaceholderEmail,
  isUniqueViolation,
  isValidEmail,
  maskEmail,
} from '../http.ts';
import { isSmtpConfigured, sendPasswordChangeCode, smtpStatus } from '../mail.ts';
import {
  checkExpectedRole,
  findUserByIdentifier,
  issueSession,
  sessionUser,
  USER_COLUMNS,
  verifyCredentials,
  type UserRow,
} from '../shared.ts';

function validateNewPassword(newPassword: string, forbiddenValues: string[]): string | null {
  if (newPassword.length < 8) return 'Mật khẩu mới phải có ít nhất 8 ký tự.';
  const lowered = newPassword.toLowerCase();
  const forbidden = forbiddenValues.map((v) => v.trim().toLowerCase()).filter(Boolean);
  if (forbidden.includes(lowered)) {
    return 'Mật khẩu mới không được trùng tên đăng nhập, mã sinh viên hoặc email.';
  }
  return null;
}

async function checkOtpCooldown(userId: number): Promise<{ blocked: boolean; status?: number; body?: Record<string, unknown> }> {
  const recent = (await queryAll(
    `SELECT created_at FROM password_change_codes
     WHERE user_id = $1 AND created_at > now() - interval '30 minutes'
     ORDER BY created_at DESC`,
    [userId],
  )) as Array<{ created_at: string }>;
  if (recent.length >= 3) {
    return {
      blocked: true,
      status: 429,
      body: { error: 'Bạn đã yêu cầu mã quá nhiều lần. Vui lòng thử lại sau 30 phút.' },
    };
  }
  if (recent.length > 0) {
    const lastMs = new Date(recent[0].created_at).getTime();
    const waitSeconds = 60 - Math.floor((Date.now() - lastMs) / 1000);
    if (waitSeconds > 0) {
      return {
        blocked: true,
        status: 429,
        body: {
          error: `Vui lòng đợi ${waitSeconds} giây trước khi yêu cầu mã mới.`,
          retryAfterSeconds: waitSeconds,
        },
      };
    }
  }
  return { blocked: false };
}

async function verifyOtpCode(
  userId: number,
  code: string,
): Promise<{ ok: true; codeRow: { id: number; target_email: string } } | { ok: false; status: number; body: Record<string, unknown> }> {
  const codeRow = (await queryOne(
    `SELECT id, target_email, code_hash, expires_at, attempts
     FROM password_change_codes
     WHERE user_id = $1 AND used_at IS NULL
     ORDER BY id DESC
     LIMIT 1`,
    [userId],
  )) as { id: number; target_email: string; code_hash: string; expires_at: string; attempts: number } | undefined;

  if (!codeRow) {
    return { ok: false, status: 400, body: { error: 'Chưa có mã xác thực nào đang hiệu lực. Vui lòng yêu cầu gửi mã.' } };
  }
  if (new Date(codeRow.expires_at).getTime() <= Date.now()) {
    await queryRun('UPDATE password_change_codes SET used_at = now() WHERE id = $1', [codeRow.id]);
    return { ok: false, status: 400, body: { error: 'Mã xác thực đã hết hạn. Vui lòng yêu cầu mã mới.' } };
  }
  if (codeRow.attempts >= 5) {
    await queryRun('UPDATE password_change_codes SET used_at = now() WHERE id = $1', [codeRow.id]);
    return {
      ok: false,
      status: 400,
      body: { error: 'Mã xác thực đã bị vô hiệu do nhập sai quá nhiều lần. Vui lòng yêu cầu mã mới.' },
    };
  }

  const expectedBuf = Buffer.from(codeRow.code_hash, 'hex');
  const actualBuf = Buffer.from(hashChangeCode(userId, code), 'hex');
  const codeMatches =
    expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);
  if (!codeMatches) {
    const attempts = codeRow.attempts + 1;
    if (attempts >= 5) {
      await queryRun('UPDATE password_change_codes SET attempts = $1, used_at = now() WHERE id = $2', [
        attempts,
        codeRow.id,
      ]);
      return {
        ok: false,
        status: 400,
        body: { error: 'Mã xác thực không đúng và đã bị vô hiệu. Vui lòng yêu cầu mã mới.' },
      };
    }
    await queryRun('UPDATE password_change_codes SET attempts = $1 WHERE id = $2', [attempts, codeRow.id]);
    return {
      ok: false,
      status: 400,
      body: { error: 'Mã xác thực không đúng.', attemptsRemaining: 5 - attempts },
    };
  }
  return { ok: true, codeRow: { id: codeRow.id, target_email: codeRow.target_email } };
}

type OtpPurpose = 'first-change' | 'forgot-password';

// Một nơi duy nhất tạo + gửi mã OTP cho cả đổi mật khẩu lần đầu và quên mật khẩu.
async function issueOtpCode(
  row: UserRow,
  targetEmail: string,
  purpose: OtpPurpose,
): Promise<{ ok: true } | { ok: false; status: number; body: Record<string, unknown> }> {
  const cooldown = await checkOtpCooldown(row.id);
  if (cooldown.blocked) {
    return { ok: false, status: cooldown.status || 429, body: cooldown.body || {} };
  }

  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const inserted = await withTransaction(async (tx) => {
    await tx.queryRun('UPDATE password_change_codes SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [
      row.id,
    ]);
    return (await tx.queryOne(
      `INSERT INTO password_change_codes (user_id, target_email, code_hash, expires_at)
       VALUES ($1, $2, $3, now() + interval '10 minutes')
       RETURNING id`,
      [row.id, targetEmail, hashChangeCode(row.id, code)],
    )) as { id: number };
  });

  try {
    await sendPasswordChangeCode(targetEmail, code, row.full_name, purpose);
  } catch (err) {
    await queryRun('DELETE FROM password_change_codes WHERE id = $1', [inserted.id]);
    console.error(
      purpose === 'first-change' ? 'Không gửi được mã xác thực đổi mật khẩu:' : 'Không gửi được mã đặt lại mật khẩu:',
      err,
    );
    return {
      ok: false,
      status: 502,
      body:
        purpose === 'first-change'
          ? {
              error: 'Không gửi được email chứa mã xác thực. Vui lòng thử lại hoặc liên hệ quản trị viên.',
              smtpConfigured: isSmtpConfigured(),
            }
          : { error: 'Không gửi được email chứa mã xác thực. Vui lòng thử lại sau.' },
    };
  }

  await logActivity({
    userId: row.id,
    activityType: purpose === 'first-change' ? 'password_change_code_sent' : 'password_reset_code_sent',
    description:
      purpose === 'first-change'
        ? 'Đã gửi mã xác thực đổi mật khẩu lần đầu qua email'
        : 'Đã gửi mã đặt lại mật khẩu qua email',
    targetType: 'user',
    targetId: row.id,
    targetLabel: maskEmail(targetEmail),
  });
  return { ok: true };
}

export function registerAuthRoutes(app: express.Express): void {
  const loginLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 15,
    message: 'Thử đăng nhập quá nhiều lần. Vui lòng đợi vài phút rồi thử lại.',
    keyFn: (req) => `${req.ip || 'ip'}:${(asString(req.body?.identifier) || asString(req.body?.email)).toLowerCase()}`,
  });
  const otpRequestLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 8,
    message: 'Yêu cầu gửi mã quá nhiều lần. Vui lòng thử lại sau.',
    keyFn: (req) => `${req.ip || 'ip'}:otp-req`,
  });
  const otpConfirmLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 15,
    message: 'Xác nhận mã quá nhiều lần. Vui lòng thử lại sau.',
    keyFn: (req) => `${req.ip || 'ip'}:otp-cfm`,
  });
  const refreshLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 60,
    message: 'Yêu cầu làm mới phiên quá nhanh. Vui lòng thử lại sau.',
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'DATAHUB' });
  });

  app.post('/api/auth/login', loginLimiter, asyncHandler(async (req, res) => {
    const identifier = asString(req.body?.identifier) || asString(req.body?.email);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    const check = await verifyCredentials(identifier, password);
    if (!check.ok) {
      res.status(check.status || 401).json({ error: check.error || 'Đăng nhập thất bại.' });
      return;
    }
    const row = check.row as UserRow;
    const roleError = checkExpectedRole(req, row);
    if (roleError) {
      res.status(403).json({ error: roleError });
      return;
    }

    if (row.must_change_password === 1) {
      res.json({
        mustChangePassword: true,
        user: {
          id: row.id,
          fullName: row.full_name,
          role: row.role,
          studentCode: row.student_code || '',
        },
        emailOnFile: !isPlaceholderEmail(row.email),
        smtpConfigured: smtpStatus().configured,
      });
      return;
    }

    const user = sessionUser(row);
    const token = await issueSession(res, user);
    await logActivity({
      userId: user.id,
      activityType: 'login',
      description: `${user.fullName} đã đăng nhập vào hệ thống`,
      targetType: 'user',
      targetId: user.id,
      targetLabel: user.email,
    });

    res.json({ token, user });
  }));

  app.post('/api/auth/register', (_req, res) => {
    res.status(403).json({
      error: 'Đăng ký công khai đã tắt. Tài khoản do quản trị viên cấp.',
    });
  });

  app.post('/api/auth/first-change/request-code', otpRequestLimiter, asyncHandler(async (req, res) => {
    const identifier = asString(req.body?.identifier) || asString(req.body?.email);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const gmailInput = (asString(req.body?.gmail) || asString(req.body?.targetEmail)).toLowerCase();

    const check = await verifyCredentials(identifier, password);
    if (!check.ok) {
      res.status(check.status || 401).json({ error: check.error || 'Đăng nhập thất bại.' });
      return;
    }
    const row = check.row as UserRow;
    const roleError = checkExpectedRole(req, row);
    if (roleError) {
      res.status(403).json({ error: roleError });
      return;
    }
    if (row.must_change_password !== 1) {
      res.status(400).json({ error: 'Tài khoản này không cần đổi mật khẩu lần đầu.' });
      return;
    }

    const emailOnFile = !isPlaceholderEmail(row.email);
    let targetEmail: string;
    if (emailOnFile) {
      targetEmail = row.email.toLowerCase();
    } else {
      if (!gmailInput) {
        res.status(400).json({ error: 'Vui lòng nhập Gmail của bạn để nhận mã xác thực.' });
        return;
      }
      if (!isValidEmail(gmailInput) || isPlaceholderEmail(gmailInput)) {
        res.status(400).json({ error: 'Gmail không hợp lệ.' });
        return;
      }
      const taken = await queryOne('SELECT id FROM users WHERE lower(email) = $1 AND id <> $2', [
        gmailInput,
        row.id,
      ]);
      if (taken) {
        res.status(409).json({ error: 'Gmail này đã thuộc về một tài khoản khác.' });
        return;
      }
      targetEmail = gmailInput;
    }

    if (!smtpStatus().configured) {
      res.status(503).json({
        error: 'Hệ thống chưa bật gửi mã xác thực qua email. Vui lòng liên hệ quản trị viên.',
        smtpConfigured: false,
      });
      return;
    }

    const issued = await issueOtpCode(row, targetEmail, 'first-change');
    if (!issued.ok) {
      res.status(issued.status).json(issued.body);
      return;
    }

    res.json({
      ok: true,
      emailOnFile,
      targetEmailMasked: maskEmail(targetEmail),
      expiresInSeconds: 600,
      smtpConfigured: true,
    });
  }));

  app.post('/api/auth/first-change/confirm', otpConfirmLimiter, asyncHandler(async (req, res) => {
    const identifier = asString(req.body?.identifier) || asString(req.body?.email);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const code = asString(req.body?.code);
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    const check = await verifyCredentials(identifier, password);
    if (!check.ok) {
      res.status(check.status || 401).json({ error: check.error || 'Đăng nhập thất bại.' });
      return;
    }
    const row = check.row as UserRow;
    const roleError = checkExpectedRole(req, row);
    if (roleError) {
      res.status(403).json({ error: roleError });
      return;
    }
    if (row.must_change_password !== 1) {
      res.status(400).json({ error: 'Tài khoản này không cần đổi mật khẩu lần đầu.' });
      return;
    }
    if (!/^\d{6}$/.test(code)) {
      res.status(400).json({ error: 'Mã xác thực phải gồm 6 chữ số.' });
      return;
    }
    const pwErr = validateNewPassword(newPassword, [
      identifier,
      row.student_code || '',
      row.email,
    ]);
    if (pwErr) {
      res.status(400).json({ error: pwErr });
      return;
    }

    const otpCheck = await verifyOtpCode(row.id, code);
    if (!otpCheck.ok) {
      res.status(otpCheck.status).json(otpCheck.body);
      return;
    }

    const targetEmail = otpCheck.codeRow.target_email.toLowerCase();
    if (newPassword.toLowerCase() === targetEmail) {
      res.status(400).json({ error: 'Mật khẩu mới không được trùng email nhận mã.' });
      return;
    }
    const shouldUpdateEmail = isPlaceholderEmail(row.email) && targetEmail !== row.email.toLowerCase();
    if (shouldUpdateEmail) {
      const taken = await queryOne('SELECT id FROM users WHERE lower(email) = $1 AND id <> $2', [
        targetEmail,
        row.id,
      ]);
      if (taken) {
        res.status(409).json({ error: 'Gmail này đã thuộc về một tài khoản khác. Vui lòng yêu cầu mã với Gmail khác.' });
        return;
      }
    }

    let updated: UserRow;
    try {
      updated = await withTransaction(async (tx) => {
        await tx.queryRun(
          `UPDATE users
           SET password_hash = $1, must_change_password = 0, password_is_default = 0,
               email = CASE WHEN $2 THEN $3 ELSE email END,
               updated_at = now()
           WHERE id = $4`,
          [hashPassword(newPassword), shouldUpdateEmail, targetEmail, row.id],
        );
        await tx.queryRun('UPDATE password_change_codes SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [
          row.id,
        ]);
        await tx.queryRun('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [
          row.id,
        ]);
        return (await tx.queryOne(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [row.id])) as UserRow;
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        res.status(409).json({ error: 'Gmail này đã thuộc về một tài khoản khác. Vui lòng yêu cầu mã với Gmail khác.' });
        return;
      }
      throw err;
    }

    const user = sessionUser(updated);
    const token = await issueSession(res, user);
    await logActivity({
      userId: user.id,
      activityType: 'password_changed_first_login',
      description: `${user.fullName} đã đổi mật khẩu lần đầu và đăng nhập`,
      targetType: 'user',
      targetId: user.id,
      targetLabel: user.email,
    });

    res.json({ token, user });
  }));

  // --- Quên mật khẩu qua OTP Gmail (tái dùng bảng password_change_codes) ---
  app.post('/api/auth/forgot-password/request-code', otpRequestLimiter, asyncHandler(async (req, res) => {
    const identifier = asString(req.body?.identifier) || asString(req.body?.email);
    if (!identifier) {
      res.status(400).json({ error: 'Vui lòng nhập Gmail hoặc mã sinh viên.' });
      return;
    }
    if (!smtpStatus().configured) {
      res.status(503).json({
        error: 'Hệ thống chưa bật gửi mã xác thực qua email. Vui lòng liên hệ quản trị viên.',
        smtpConfigured: false,
      });
      return;
    }

    const row = await findUserByIdentifier(identifier);
    if (!row || row.is_active !== 1 || isPlaceholderEmail(row.email)) {
      // Thông báo trung lập để không lộ tài khoản tồn tại hay chưa gắn Gmail.
      res.json({
        ok: true,
        message: 'Nếu tài khoản hợp lệ và đã gắn Gmail, mã xác thực 6 số đã được gửi.',
        expiresInSeconds: 600,
      });
      return;
    }

    const targetEmail = row.email.toLowerCase();
    const issued = await issueOtpCode(row, targetEmail, 'forgot-password');
    if (!issued.ok) {
      res.status(issued.status).json(issued.body);
      return;
    }

    res.json({
      ok: true,
      targetEmailMasked: maskEmail(targetEmail),
      message: `Đã gửi mã xác thực 6 số tới ${maskEmail(targetEmail)}.`,
      expiresInSeconds: 600,
    });
  }));

  app.post('/api/auth/forgot-password/confirm', otpConfirmLimiter, asyncHandler(async (req, res) => {
    const identifier = asString(req.body?.identifier) || asString(req.body?.email);
    const code = asString(req.body?.code);
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!identifier) {
      res.status(400).json({ error: 'Vui lòng nhập Gmail hoặc mã sinh viên.' });
      return;
    }
    if (!/^\d{6}$/.test(code)) {
      res.status(400).json({ error: 'Mã xác thực phải gồm 6 chữ số.' });
      return;
    }

    const row = await findUserByIdentifier(identifier);
    if (!row || row.is_active !== 1 || isPlaceholderEmail(row.email)) {
      res.status(400).json({ error: 'Mã xác thực không hợp lệ hoặc đã hết hạn.' });
      return;
    }

    const pwErr = validateNewPassword(newPassword, [
      identifier,
      row.student_code || '',
      row.email,
    ]);
    if (pwErr) {
      res.status(400).json({ error: pwErr });
      return;
    }

    const otpCheck = await verifyOtpCode(row.id, code);
    if (!otpCheck.ok) {
      res.status(otpCheck.status).json(otpCheck.body);
      return;
    }

    await withTransaction(async (tx) => {
      await tx.queryRun(
        `UPDATE users
         SET password_hash = $1, must_change_password = 0, password_is_default = 0, updated_at = now()
         WHERE id = $2`,
        [hashPassword(newPassword), row.id],
      );
      await tx.queryRun('UPDATE password_change_codes SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [
        row.id,
      ]);
      await tx.queryRun('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [
        row.id,
      ]);
    });

    await logActivity({
      userId: row.id,
      activityType: 'password_reset',
      description: `${row.full_name} đã đặt lại mật khẩu qua mã xác thực Gmail`,
      targetType: 'user',
      targetId: row.id,
      targetLabel: row.email,
    });

    res.json({ ok: true, message: 'Đặt lại mật khẩu thành công. Bạn có thể đăng nhập bằng mật khẩu mới.' });
  }));

  app.post('/api/auth/refresh', refreshLimiter, checkCookieOrigin, asyncHandler(async (req, res) => {
    const refreshToken = readRefreshCookie(req.headers.cookie);
    if (!refreshToken) {
      res.status(401).json({ error: 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.' });
      return;
    }
    const user = await verifyRefreshToken(refreshToken);
    if (!user) {
      res.clearCookie(REFRESH_COOKIE_NAME, { ...refreshCookieOptions(), maxAge: undefined });
      res.status(401).json({ error: 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.' });
      return;
    }
    await revokeRefreshToken(refreshToken);
    const token = await issueSession(res, user);
    res.json({ token, user });
  }));

  app.post('/api/auth/logout', checkCookieOrigin, asyncHandler(async (req, res) => {
    const refreshToken = readRefreshCookie(req.headers.cookie);
    if (refreshToken) await revokeRefreshToken(refreshToken);
    res.clearCookie(REFRESH_COOKIE_NAME, { ...refreshCookieOptions(), maxAge: undefined });
    res.json({ ok: true });
  }));

  app.post('/api/auth/change-password', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
    const authUser = req.user!;
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (!currentPassword) {
      res.status(400).json({ error: 'Vui lòng nhập mật khẩu hiện tại.' });
      return;
    }

    const row = (await queryOne(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [authUser.id])) as
      | UserRow
      | undefined;
    if (!row || row.is_active !== 1) {
      res.status(401).json({ error: 'Tài khoản không hợp lệ.' });
      return;
    }
    if (!verifyPassword(currentPassword, row.password_hash)) {
      res.status(400).json({ error: 'Mật khẩu hiện tại không đúng.' });
      return;
    }
    if (newPassword === currentPassword) {
      res.status(400).json({ error: 'Mật khẩu mới phải khác mật khẩu hiện tại.' });
      return;
    }
    const pwErr = validateNewPassword(newPassword, [
      row.email,
      row.student_code || '',
    ]);
    if (pwErr) {
      res.status(400).json({ error: pwErr });
      return;
    }

    const updated = await withTransaction(async (tx) => {
      await tx.queryRun(
        `UPDATE users
         SET password_hash = $1, must_change_password = 0, password_is_default = 0, updated_at = now()
         WHERE id = $2`,
        [hashPassword(newPassword), row.id],
      );
      await tx.queryRun('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [
        row.id,
      ]);
      return (await tx.queryOne(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [row.id])) as UserRow;
    });

    const user = sessionUser(updated);
    const token = await issueSession(res, user);
    await logActivity({
      userId: user.id,
      activityType: 'password_changed',
      description: `${user.fullName} đã đổi mật khẩu tài khoản`,
      targetType: 'user',
      targetId: user.id,
      targetLabel: user.email,
    });

    res.json({ ok: true, token, user });
  }));

  app.get('/api/auth/me', authenticate, asyncHandler(async (req: AuthedRequest, res) => {
    res.json({ user: req.user });
  }));
}
