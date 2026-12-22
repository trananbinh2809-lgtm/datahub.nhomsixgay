import { useEffect, useState } from 'react';
import { apiRequest } from '../api/client.ts';
import { Avatar } from './Avatar.tsx';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { FeedbackToast } from './FeedbackToast.tsx';
import type { DirectoryUser, User, UserRole } from '../types.ts';
import { getRoleLabel } from '../utils/hubLogic.ts';
import { useDataChanged } from '../utils/realtime.ts';

interface AdminOverview {
  users: DirectoryUser[];
}

interface PendingConfirm {
  userId: number;
  userName: string;
  patch: { role?: UserRole; isActive?: boolean };
  title: string;
  message: string;
  confirmLabel: string;
}

export function AdminView({ user }: { user: User }) {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [audit, setAudit] = useState<Array<Record<string, unknown>>>([]);
  const [stats, setStats] = useState<Record<string, unknown> | null>(null);
  const [smtp, setSmtp] = useState<{ configured: boolean; mock: boolean; missing: string[] } | null>(null);
  const [smtpBusy, setSmtpBusy] = useState(false);
  const [busyUserId, setBusyUserId] = useState<number | null>(null);
  const [confirmAction, setConfirmAction] = useState<PendingConfirm | null>(null);

  async function loadAdminData() {
    setLoadError(null);
    try {
      const res = await apiRequest<AdminOverview>('/api/admin/console');
      setData(res);
      const [auditRes, statsRes] = await Promise.all([
        apiRequest<{ logs: Array<Record<string, unknown>> }>('/api/admin/audit').catch(() => ({ logs: [] })),
        apiRequest<{ stats: Record<string, unknown>; smtp: { configured: boolean; mock: boolean; missing: string[] } }>('/api/admin/stats')
          .catch(() => ({ stats: null, smtp: null })),
      ]);
      setAudit(auditRes.logs);
      setStats(statsRes.stats);
      setSmtp(statsRes.smtp);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không tải được dữ liệu quản trị.';
      setLoadError(msg);
      setFeedback({ type: 'err', text: msg });
    } finally {
      setLoading(false);
    }
  }

  useDataChanged(() => { void loadAdminData().catch(() => undefined); });

  useEffect(() => {
    if (user.role === 'admin') {
      void loadAdminData();
    }
  }, [user.role]);

  if (user.role !== 'admin') {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
        Chỉ Quản trị viên (Admin) mới có quyền truy cập khu vực quản trị toàn hệ thống.
      </div>
    );
  }

  async function executeUserChange() {
    if (!confirmAction) return;
    const { userId, patch } = confirmAction;
    setBusyUserId(userId);
    setFeedback(null);
    try {
      await apiRequest(`/api/admin/users/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              users: prev.users.map((u) =>
                u.id === userId
                  ? {
                      ...u,
                      role: patch.role ?? u.role,
                      is_active: patch.isActive === undefined ? u.is_active : patch.isActive ? 1 : 0,
                    }
                  : u,
              ),
            }
          : prev,
      );
      setFeedback({ type: 'ok', text: 'Đã cập nhật quyền / trạng thái tài khoản.' });
      setConfirmAction(null);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Không cập nhật được.' });
    } finally {
      setBusyUserId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-xl font-bold text-slate-900">Nhật ký quản trị</h1>
      </div>

      <FeedbackToast feedback={feedback} onClose={() => setFeedback(null)} />

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
          Đang tải bảng điều khiển quản trị...
        </div>
      ) : loadError && !data ? (
        <div role="alert" className="bg-white border border-red-200 rounded-xl p-8 text-center space-y-3">
          <div className="text-sm font-medium text-red-700">{loadError}</div>
          <button
            type="button"
            onClick={() => { setLoading(true); void loadAdminData(); }}
            className="btn-primary btn-sm"
          >
            Thử lại
          </button>
        </div>
      ) : !data ? null : (
        <>
          {stats && (
            <section className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {[
                ['Khoa', stats.faculties], ['Khóa', stats.courses],
                ['Giảng viên', stats.lecturers], ['Sinh viên', stats.students],
              ].map(([label, value]) => (
                <div key={String(label)} className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">{String(label)}</div>
                  <div className="font-display text-2xl font-bold tabular-nums mt-1 text-slate-900">{String(value ?? 0)}</div>
                </div>
              ))}
            </section>
          )}

          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-base font-semibold text-slate-900">Dịch vụ gửi email</h2>
              <button
                type="button"
                disabled={smtpBusy}
                className="btn-secondary btn-sm"
                onClick={() => {
                  setSmtpBusy(true);
                  void apiRequest<{ ok: boolean; mock: boolean; error?: string }>('/api/admin/smtp-test', {
                    method: 'POST',
                    body: JSON.stringify({}),
                  })
                    .then((r) =>
                      setFeedback(
                        r.ok
                          ? { type: 'ok', text: 'Dịch vụ gửi email hoạt động bình thường.' }
                          : { type: 'err', text: 'Chưa kết nối được dịch vụ gửi email.' },
                      ),
                    )
                    .catch((err) =>
                      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Không kiểm tra được dịch vụ email.' }),
                    )
                    .finally(() => setSmtpBusy(false));
                }}
              >
                {smtpBusy ? 'Đang kiểm tra...' : 'Kiểm tra kết nối email'}
              </button>
            </div>
            <div className="text-sm text-slate-700">
              {smtp?.configured
                ? 'Đã bật dịch vụ gửi email hệ thống.'
                : 'Chưa thiết lập dịch vụ gửi email. Liên hệ kỹ thuật viên triển khai để kích hoạt.'}
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="font-display text-base font-semibold text-slate-900">Nhật ký quản trị ({audit.length})</h2>
            </div>
            {audit.length === 0 ? (
              <div className="p-6 text-sm text-slate-500">Chưa có nhật ký quản trị.</div>
            ) : (
              <div className="divide-y divide-slate-100">
                {audit.slice(0, 50).map((log) => (
                  <div key={String(log.id)} className="px-6 py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="min-w-0 break-words">
                      <span className="font-semibold text-slate-900">{String(log.action)}</span>
                      {log.detail ? <span className="text-slate-600"> - {String(log.detail)}</span> : null}
                      {log.admin_name ? <span className="text-slate-500"> - {String(log.admin_name)}</span> : null}
                    </span>
                    <span className="text-xs text-slate-500 tabular-nums shrink-0">
                      {new Date(String(log.created_at)).toLocaleString('vi-VN')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Danh sách tài khoản người dùng ({data.users.length})
              </h2>
            </div>
            {data.users.length === 0 ? (
              <div className="p-6 text-sm text-slate-500">Chưa có tài khoản nào.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="data-table min-w-[640px] border-collapse" aria-label="Danh sách tài khoản người dùng">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th scope="col" className="py-3 px-4">Người dùng</th>
                      <th scope="col" className="py-3 px-4">Mã SV / GV</th>
                      <th scope="col" className="py-3 px-4">Vai trò hệ thống</th>
                      <th scope="col" className="py-3 px-4">Trạng thái</th>
                      <th scope="col" className="py-3 px-4 text-right">Khóa / Mở</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {data.users.map((u) => {
                      const rowBusy = busyUserId === u.id;
                      return (
                        <tr key={u.id}>
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-3 min-w-0">
                              <Avatar name={u.full_name} src={u.avatar_url} size="sm" />
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-900 truncate" title={u.full_name}>{u.full_name}</div>
                                <div className="text-xs text-slate-500 truncate" title={u.email}>{u.email}</div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3.5 px-4 font-mono text-xs text-slate-700">
                            {u.student_code || '-'}
                          </td>
                          <td className="py-3.5 px-4">
                            <select
                              aria-label={`Vai trò của ${u.full_name}`}
                              value={u.role}
                              disabled={u.id === user.id || rowBusy}
                              onChange={(e) => {
                                const nextRole = e.target.value as UserRole;
                                setConfirmAction({
                                  userId: u.id,
                                  userName: u.full_name,
                                  patch: { role: nextRole },
                                  title: 'Xác nhận đổi vai trò',
                                  message: `Đổi vai trò của "${u.full_name}" từ ${getRoleLabel(u.role)} sang ${getRoleLabel(nextRole)}?`,
                                  confirmLabel: 'Xác nhận đổi vai trò',
                                });
                              }}
                              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 disabled:bg-slate-100"
                            >
                              <option value="admin">{getRoleLabel('admin')}</option>
                              <option value="leader">{getRoleLabel('leader')}</option>
                              <option value="member">{getRoleLabel('member')}</option>
                              <option value="lecturer">{getRoleLabel('lecturer')}</option>
                            </select>
                          </td>
                          <td className="py-3.5 px-4 text-xs font-semibold">
                            {u.is_active === 1 ? (
                              <span className="text-slate-700">Đang hoạt động</span>
                            ) : (
                              <span className="text-red-700">Đang khóa</span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            {u.id !== user.id ? (
                              <button
                                type="button"
                                disabled={rowBusy}
                                aria-label={u.is_active === 1 ? `Khóa tài khoản ${u.full_name}` : `Mở khóa tài khoản ${u.full_name}`}
                                onClick={() =>
                                  setConfirmAction({
                                    userId: u.id,
                                    userName: u.full_name,
                                    patch: { isActive: u.is_active !== 1 },
                                    title: u.is_active === 1 ? 'Xác nhận khóa tài khoản' : 'Xác nhận mở khóa',
                                    message:
                                      u.is_active === 1
                                        ? `Khóa tài khoản "${u.full_name}"? Người dùng này sẽ không thể đăng nhập cho tới khi được mở khóa.`
                                        : `Mở khóa lại tài khoản "${u.full_name}"?`,
                                    confirmLabel: u.is_active === 1 ? 'Khóa tài khoản' : 'Mở khóa',
                                  })
                                }
                                className={u.is_active === 1 ? 'btn-danger btn-sm' : 'btn-secondary btn-sm'}
                              >
                                {rowBusy ? 'Đang xử lý...' : u.is_active === 1 ? 'Khóa tài khoản' : 'Mở khóa'}
                              </button>
                            ) : (
                              <span className="text-xs text-slate-400">Tài khoản hiện tại</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={confirmAction?.title || ''}
        message={confirmAction?.message || ''}
        confirmLabel={confirmAction?.confirmLabel || 'Xác nhận'}
        busy={busyUserId !== null}
        danger={confirmAction?.patch.isActive === false}
        onConfirm={() => { void executeUserChange(); }}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
}
