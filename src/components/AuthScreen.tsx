import { useState, type FormEvent } from 'react';
import { FolderGit2, ListChecks, FolderKanban, MessagesSquare, Eye, EyeOff, Shield, GraduationCap, UserRound } from 'lucide-react';
import loginIllustration from '../assets/login-illustration.webp';
import { apiRequest, setAuthToken } from '../api/client.ts';
import type { User } from '../types.ts';

interface AuthScreenProps {
  onAuthenticated: (user: User) => void;
}

interface LoginResponse {
  token?: string;
  user: User;
  mustChangePassword?: boolean;
  emailOnFile?: boolean;
  smtpConfigured?: boolean;
}

const inputCls =
  'w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-red-600 focus:outline-none focus:ring-2 focus:ring-red-600/20';
const labelCls = 'block text-sm font-medium text-slate-700 mb-1.5';

function PasswordField({
  id,
  name,
  label,
  value,
  onChange,
  placeholder,
  autoComplete,
}: {
  id: string;
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  autoComplete: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div>
      <label htmlFor={id} className={labelCls}>
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          name={name}
          type={show ? 'text' : 'password'}
          required
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onInput={(e) => onChange(e.currentTarget.value)}
          placeholder={placeholder}
          autoComplete={autoComplete}
          className={`${inputCls} pr-11`}
        />
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          aria-label={show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
          title={show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
          className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-slate-500 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-600/20"
        >
          {show ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
        </button>
      </div>
    </div>
  );
}

type LoginMode = 'admin' | 'lecturer' | 'student';

const LOGIN_MODES: Array<{
  id: LoginMode;
  label: string;
  identifierLabel: string;
  placeholder: string;
  icon: typeof Shield;
}> = [
  { id: 'admin', label: 'Admin', identifierLabel: 'Gmail quản trị', placeholder: 'Gmail quản trị', icon: Shield },
  { id: 'lecturer', label: 'Giảng viên', identifierLabel: 'Gmail giảng viên', placeholder: 'Gmail giảng viên', icon: GraduationCap },
  { id: 'student', label: 'Sinh viên', identifierLabel: 'Mã sinh viên', placeholder: 'Mã sinh viên', icon: UserRound },
];

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<LoginMode>('student');
  const [step, setStep] = useState<'login' | 'firstChange' | 'forgotPassword'>('login');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [pendingName, setPendingName] = useState('');
  const [emailOnFile, setEmailOnFile] = useState(true);
  const [smtpConfigured, setSmtpConfigured] = useState(true);
  const [gmail, setGmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleLogin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading) return;
    const formData = new FormData(e.currentTarget);
    const formIdentifier = String(formData.get('identifier') ?? identifier).trim();
    const formPassword = String(formData.get('password') ?? password);
    setIdentifier(formIdentifier);
    setPassword(formPassword);
    setError(null);
    setNotice(null);
    if (!formIdentifier) {
      setError(mode === 'student' ? 'Vui lòng nhập mã sinh viên.' : 'Vui lòng nhập Gmail.');
      return;
    }
    if (!formPassword) {
      setError('Vui lòng nhập mật khẩu.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<LoginResponse>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          identifier: formIdentifier,
          password: formPassword,
          expectedRole: mode,
        }),
      });
      if (res.mustChangePassword || res.user?.mustChangePassword) {
        setPendingName(res.user?.fullName || '');
        setEmailOnFile(res.emailOnFile !== false);
        setSmtpConfigured(res.smtpConfigured !== false);
        setCode('');
        setNewPassword('');
        setConfirmPassword('');
        setCodeSent(false);
        setStep('firstChange');
        return;
      }
      if (!res.token) {
        setError('Đăng nhập thất bại: máy chủ không trả phiên đăng nhập.');
        return;
      }
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Đăng nhập thất bại.');
    } finally {
      setLoading(false);
    }
  }

  async function handleRequestCode() {
    if (sendingCode || loading) return;
    setError(null);
    setNotice(null);
    if (!emailOnFile && !gmail.trim()) {
      setError('Nhập Gmail của bạn để nhận mã xác thực.');
      return;
    }
    setSendingCode(true);
    try {
      await apiRequest('/api/auth/first-change/request-code', {
        method: 'POST',
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
          expectedRole: mode,
          ...(gmail.trim() ? { gmail: gmail.trim() } : {}),
        }),
      });
      setCodeSent(true);
      setNotice('Đã gửi mã xác thực 6 số tới Gmail.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không gửi được mã xác thực.');
    } finally {
      setSendingCode(false);
    }
  }

  async function handleFirstChange(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading || sendingCode) return;
    const formData = new FormData(e.currentTarget);
    const formCode = String(formData.get('code') ?? code).trim();
    const formNewPassword = String(formData.get('newPassword') ?? newPassword);
    const formConfirmPassword = String(formData.get('confirmPassword') ?? confirmPassword);
    setCode(formCode);
    setNewPassword(formNewPassword);
    setConfirmPassword(formConfirmPassword);
    setError(null);
    setNotice(null);
    if (!/^\d{6}$/.test(formCode)) {
      setError('Mã xác thực gồm đúng 6 chữ số.');
      return;
    }
    if (!formNewPassword) {
      setError('Vui lòng nhập mật khẩu mới.');
      return;
    }
    if (formNewPassword !== formConfirmPassword) {
      setError('Mật khẩu mới và mật khẩu xác nhận không khớp.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: User }>('/api/auth/first-change/confirm', {
        method: 'POST',
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
          expectedRole: mode,
          code: formCode,
          newPassword: formNewPassword,
        }),
      });
      if (!res.token) {
        setError('Đổi mật khẩu thất bại: máy chủ không trả phiên đăng nhập.');
        return;
      }
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Đổi mật khẩu thất bại.');
    } finally {
      setLoading(false);
    }
  }

  async function handleRequestForgotCode() {
    if (sendingCode || loading) return;
    setError(null);
    setNotice(null);
    if (!identifier.trim()) {
      setError('Vui lòng nhập Gmail hoặc mã sinh viên.');
      return;
    }
    setSendingCode(true);
    try {
      const res = await apiRequest<{ message?: string }>('/api/auth/forgot-password/request-code', {
        method: 'POST',
        body: JSON.stringify({ identifier: identifier.trim() }),
      });
      setCodeSent(true);
      setNotice(res.message || 'Đã gửi mã xác thực 6 số nếu tài khoản hợp lệ.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không gửi được mã xác thực.');
    } finally {
      setSendingCode(false);
    }
  }

  async function handleConfirmForgot(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading || sendingCode) return;
    setError(null);
    setNotice(null);
    if (!identifier.trim()) {
      setError('Vui lòng nhập Gmail hoặc mã sinh viên.');
      return;
    }
    if (!/^\d{6}$/.test(code.trim())) {
      setError('Mã xác thực gồm đúng 6 chữ số.');
      return;
    }
    if (newPassword.length < 8) {
      setError('Mật khẩu mới phải có ít nhất 8 ký tự.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Mật khẩu mới và mật khẩu xác nhận không khớp.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ message?: string }>('/api/auth/forgot-password/confirm', {
        method: 'POST',
        body: JSON.stringify({
          identifier: identifier.trim(),
          code: code.trim(),
          newPassword,
        }),
      });
      backToLogin();
      setNotice(res.message || 'Đặt lại mật khẩu thành công. Vui lòng đăng nhập.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không đặt lại được mật khẩu.');
    } finally {
      setLoading(false);
    }
  }

  function backToLogin() {
    setStep('login');
    setPassword('');
    setCode('');
    setNewPassword('');
    setConfirmPassword('');
    setCodeSent(false);
    setError(null);
    setNotice(null);
  }

  const cardHeading =
    step === 'login'
      ? 'Đăng nhập hệ thống'
      : step === 'firstChange'
        ? 'Đổi mật khẩu lần đầu'
        : 'Đặt lại mật khẩu';

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Left Context Column */}
      <div className="relative overflow-hidden lg:w-[55%] bg-gradient-to-br from-red-50 via-white to-blue-50 border-b lg:border-b-0 lg:border-r border-slate-200 px-6 py-8 lg:px-14 lg:py-12 flex flex-col justify-center">
        <div className="pointer-events-none absolute -top-24 -left-24 h-72 w-72 rounded-full bg-red-200/40 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -right-16 h-80 w-80 rounded-full bg-blue-200/50 blur-3xl" />
        <div className="relative mx-auto w-full max-w-xl">
          <div className="flex items-center gap-3 mb-8">
            <div className="w-10 h-10 rounded-xl bg-red-600 text-white flex items-center justify-center shrink-0 shadow-lg shadow-red-600/25">
              <FolderGit2 className="w-5 h-5" />
            </div>
            <span className="font-display text-xl font-bold tracking-tight text-slate-900">DATAHUB</span>
          </div>

          <h1 className="font-display text-3xl lg:text-[2.6rem] font-bold text-slate-900 tracking-tight leading-[1.15] text-balance">
            Quản lý đồ án nhóm, <span className="text-red-600">gọn trong một nơi</span>
          </h1>
          <p className="mt-4 max-w-lg text-[15px] leading-relaxed text-slate-600">
            Phân công nhiệm vụ, theo dõi tiến độ, chia sẻ tài liệu và trao đổi với giảng viên — rõ ràng cho từng nhóm, từng thành viên.
          </p>

          <img
            src={loginIllustration}
            alt="Sinh viên cùng làm đồ án nhóm với nhiệm vụ, tài liệu và biểu đồ tiến độ"
            className="mt-8 w-full rounded-2xl border border-white shadow-xl shadow-slate-900/10 object-cover"
          />

          <div className="mt-6 grid grid-cols-3 gap-3">
            {[
              { icon: ListChecks, label: 'Nhiệm vụ rõ người' },
              { icon: FolderKanban, label: 'Tài liệu tập trung' },
              { icon: MessagesSquare, label: 'Trao đổi nhanh' },
            ].map((item) => (
              <div key={item.label} className="flex items-center gap-2 rounded-xl border border-slate-200/80 bg-white/85 px-3 py-2.5 shadow-sm">
                <item.icon className="h-4 w-4 shrink-0 text-red-600" />
                <span className="text-xs font-semibold text-slate-800 sm:text-[13px]">{item.label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Right Auth Card */}
      <div className="lg:w-[45%] flex items-center justify-center px-6 py-10 lg:px-14">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8">
          <h2 className="font-display text-xl font-bold text-slate-900 mb-6">{cardHeading}</h2>

          {error && (
            <div
              role="alert"
              className="mb-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
            >
              {error}
            </div>
          )}
          {notice && (
            <div
              role="status"
              className="mb-5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-800"
            >
              {notice}
            </div>
          )}

          {step === 'login' ? (
            <form onSubmit={handleLogin} className="space-y-4">
              <div
                role="tablist"
                aria-label="Chế độ đăng nhập"
                className="grid grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1"
              >
                {LOGIN_MODES.map((item) => {
                  const Icon = item.icon;
                  const selected = mode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => {
                        setMode(item.id);
                        setIdentifier('');
                        setPassword('');
                        setError(null);
                        setNotice(null);
                      }}
                      className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md px-2 py-2 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-red-600/30 ${
                        selected
                          ? 'bg-white text-red-700 shadow-sm ring-1 ring-red-200'
                          : 'text-slate-600 hover:bg-white hover:text-slate-900'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="whitespace-nowrap">{item.label}</span>
                    </button>
                  );
                })}
              </div>
              <div>
                <label htmlFor="auth-identifier" className={labelCls}>
                  {LOGIN_MODES.find((item) => item.id === mode)?.identifierLabel}
                </label>
                <input
                  id="auth-identifier"
                  name="identifier"
                  type={mode === 'student' ? 'text' : 'email'}
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  onInput={(e) => setIdentifier(e.currentTarget.value)}
                  placeholder={LOGIN_MODES.find((item) => item.id === mode)?.placeholder}
                  autoComplete={mode === 'student' ? 'username' : 'email'}
                  className={inputCls}
                />
              </div>

              <PasswordField
                id="auth-password"
                name="password"
                label="Mật khẩu"
                value={password}
                onChange={setPassword}
                placeholder="Nhập mật khẩu"
                autoComplete="current-password"
              />

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setNotice(null);
                    setCode('');
                    setNewPassword('');
                    setConfirmPassword('');
                    setCodeSent(false);
                    setStep('forgotPassword');
                  }}
                  className="text-xs font-semibold text-red-700 hover:text-red-800 hover:underline"
                >
                  Quên mật khẩu?
                </button>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="btn-primary w-full py-2.5"
              >
                {loading ? 'Đang đăng nhập...' : 'Đăng nhập'}
              </button>
            </form>
          ) : step === 'firstChange' ? (
            <form onSubmit={handleFirstChange} className="space-y-4">
              {pendingName && (
                <div className="text-sm font-semibold text-slate-900">{pendingName}</div>
              )}

              {!smtpConfigured && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
                >
                  Hệ thống chưa bật gửi mã xác thực qua email tự động. Liên hệ quản trị viên để được hỗ trợ.
                </div>
              )}

              {!emailOnFile && (
                <div>
                  <label htmlFor="auth-gmail" className={labelCls}>
                    Gmail của bạn
                  </label>
                  <input
                    id="auth-gmail"
                    name="gmail"
                    type="email"
                    required
                    value={gmail}
                    onChange={(e) => setGmail(e.target.value)}
                    onInput={(e) => setGmail(e.currentTarget.value)}
                    placeholder="ten@gmail.com"
                    autoComplete="email"
                    className={inputCls}
                  />
                </div>
              )}

              <button
                type="button"
                onClick={handleRequestCode}
                disabled={sendingCode || loading || !smtpConfigured}
                className="btn-secondary w-full py-2.5"
              >
                {sendingCode
                  ? 'Đang gửi mã...'
                  : codeSent
                    ? 'Gửi lại mã xác thực'
                    : 'Gửi mã xác thực 6 số'}
              </button>

              <div>
                <label htmlFor="auth-code" className={labelCls}>
                  Mã xác thực 6 số
                </label>
                <input
                  id="auth-code"
                  name="code"
                  type="text"
                  required
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="000000"
                  className={`${inputCls} font-mono tracking-widest`}
                />
              </div>

              <PasswordField
                id="auth-new-password"
                name="newPassword"
                label="Mật khẩu mới"
                value={newPassword}
                onChange={setNewPassword}
                placeholder="Nhập mật khẩu mới"
                autoComplete="new-password"
              />
              <PasswordField
                id="auth-confirm-password"
                name="confirmPassword"
                label="Xác nhận mật khẩu mới"
                value={confirmPassword}
                onChange={setConfirmPassword}
                placeholder="Nhập lại mật khẩu mới"
                autoComplete="new-password"
              />

              <button
                type="submit"
                disabled={loading || sendingCode}
                className="btn-primary w-full py-2.5"
              >
                {loading ? 'Đang đổi mật khẩu...' : 'Đổi mật khẩu và đăng nhập'}
              </button>
              <button
                type="button"
                onClick={backToLogin}
                disabled={loading || sendingCode}
                className="btn-neutral w-full py-2.5"
              >
                Quay lại đăng nhập
              </button>
            </form>
          ) : (
            <form onSubmit={handleConfirmForgot} className="space-y-4">
              <div>
                <label htmlFor="forgot-identifier" className={labelCls}>
                  Gmail hoặc mã sinh viên
                </label>
                <input
                  id="forgot-identifier"
                  name="identifier"
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="Nhập Gmail hoặc mã sinh viên đã gắn Gmail"
                  autoComplete="username"
                  className={inputCls}
                />
              </div>

              <button
                type="button"
                onClick={handleRequestForgotCode}
                disabled={sendingCode || loading}
                className="btn-secondary w-full py-2.5"
              >
                {sendingCode ? 'Đang gửi mã...' : codeSent ? 'Gửi lại mã xác thực' : 'Gửi mã xác thực 6 số'}
              </button>

              <div>
                <label htmlFor="forgot-code" className={labelCls}>
                  Mã xác thực 6 số
                </label>
                <input
                  id="forgot-code"
                  name="code"
                  type="text"
                  required
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="000000"
                  className={`${inputCls} font-mono tracking-widest`}
                />
              </div>

              <PasswordField
                id="forgot-new-password"
                name="newPassword"
                label="Mật khẩu mới"
                value={newPassword}
                onChange={setNewPassword}
                placeholder="Tối thiểu 8 ký tự"
                autoComplete="new-password"
              />
              <PasswordField
                id="forgot-confirm-password"
                name="confirmPassword"
                label="Xác nhận mật khẩu mới"
                value={confirmPassword}
                onChange={setConfirmPassword}
                placeholder="Nhập lại mật khẩu mới"
                autoComplete="new-password"
              />

              <button
                type="submit"
                disabled={loading || sendingCode}
                className="btn-primary w-full py-2.5"
              >
                {loading ? 'Đang đặt lại...' : 'Xác nhận đặt lại mật khẩu'}
              </button>
              <button
                type="button"
                onClick={backToLogin}
                disabled={loading || sendingCode}
                className="btn-neutral w-full py-2.5"
              >
                Quay lại đăng nhập
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
