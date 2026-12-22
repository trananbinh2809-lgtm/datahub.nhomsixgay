import { useEffect, useState } from 'react';
import { ArrowLeft, Download } from 'lucide-react';
import { apiRequest, downloadVersionFile } from '../api/client.ts';
import { useDataChanged } from '../utils/realtime.ts';
import type { ActivityLog, FileVersion, MemberContribution, Task, User } from '../types.ts';
import {
  formatBytes,
  formatDueDate,
  formatVietnamDateTime,
  getActivityTypeLabel,
  getRoleLabel,
  getTaskStatusLabel,
} from '../utils/hubLogic.ts';
import { Avatar } from './Avatar.tsx';
import { Modal } from './Modal.tsx';

interface MemberDetailPayload {
  member: {
    id: number;
    full_name: string;
    email: string;
    role: string;
    student_code: string;
    avatar_url: string;
    created_at: string;
  };
  tasks: Task[];
  versions: FileVersion[];
  activities: ActivityLog[];
}

export function MembersView({ user }: { user: User }) {
  const [members, setMembers] = useState<MemberContribution[]>([]);
  const [selectedDetail, setSelectedDetail] = useState<MemberDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showGroup, setShowGroup] = useState(false);
  const [myScore, setMyScore] = useState<{ percent: number | null; score: number | null } | null>(null);

  const [reloadKey, setReloadKey] = useState(0);
  useDataChanged(() => setReloadKey((k) => k + 1));

  useEffect(() => {
    apiRequest<{ percent: number | null; score: number | null }>('/api/scores/mine')
      .then(setMyScore).catch(() => setMyScore(null));
    apiRequest<{ members: MemberContribution[] }>('/api/members/contributions')
      .then((res) => setMembers(res.members))
      .catch((err) => setError(err instanceof Error ? err.message : 'Lỗi tải thống kê thành viên.'))
      .finally(() => setLoading(false));
  }, [reloadKey]);

  async function openMemberProfile(userId: number) {
    setDetailLoading(true);
    setError(null);
    try {
      const res = await apiRequest<MemberDetailPayload>(`/api/members/${userId}/contributions`);
      setSelectedDetail(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được chi tiết thành viên.');
    } finally {
      setDetailLoading(false);
    }
  }

  if (selectedDetail) {
    const { member, tasks, versions, activities } = selectedDetail;
    const completedCount = tasks.filter((t) => t.status === 'approved').length;
    const progressPct = tasks.length > 0 ? Math.round((completedCount / tasks.length) * 100) : 0;

    return (
      <div className="space-y-6">
        <button
          type="button"
          onClick={() => setSelectedDetail(null)}
          className="inline-flex items-center gap-2 text-sm font-medium text-red-600 hover:text-red-700"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Quay lại</span>
        </button>

        {/* Member Header Card */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-6">
          <div className="flex items-center gap-4">
            <Avatar name={member.full_name} src={member.avatar_url} size="lg" />
            <div>
              <h1 className="font-display text-xl font-bold text-slate-900">{member.full_name}</h1>
              <div className="text-sm text-slate-600 mt-0.5">
                {getRoleLabel(member.role)} · {member.email}
                {member.student_code ? ` · ${member.student_code}` : ''}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 border-t md:border-t-0 pt-4 md:pt-0 border-slate-100">
            <div>
              <div className="text-xs text-slate-500">Nhiệm vụ</div>
              <div className="font-display text-xl font-bold text-slate-900 tabular-nums mt-0.5">
                {tasks.length}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Đã hoàn thành</div>
              <div className="font-display text-xl font-bold text-slate-900 tabular-nums mt-0.5">
                {completedCount}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Phiên bản</div>
              <div className="font-display text-xl font-bold text-red-700 tabular-nums mt-0.5">
                {versions.length}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Tiến độ</div>
              <div className="font-display text-xl font-bold text-slate-900 tabular-nums mt-0.5">
                {progressPct}%
              </div>
            </div>
          </div>
        </div>

        {/* Assigned Tasks & Uploaded Versions */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Nhiệm vụ ({tasks.length})
              </h2>
            </div>
            {tasks.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                Chưa có nhiệm vụ được giao.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {tasks.map((t) => {
                  const st = getTaskStatusLabel(t.status);
                  return (
                    <div key={t.id} className="px-5 py-3.5 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-900">{t.title}</span>
                        <span className="text-xs font-medium text-slate-600 whitespace-nowrap">
                          {st.label}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        {t.project_name} · Hạn {formatDueDate(t.due_date)} · Tiến độ {t.progress_percent}%
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Phiên bản ({versions.length})
              </h2>
            </div>
            {versions.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                Chưa tải lên phiên bản tài liệu nào.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {versions.map((v) => (
                  <div key={v.id} className="px-5 py-3.5 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        v{v.version_number} · {v.original_filename}
                      </div>
                      <div className="text-xs text-slate-600 mt-0.5">{v.work_summary}</div>
                      <div className="text-xs text-slate-500 mt-1 tabular-nums">
                        {v.project_name} · {formatBytes(v.file_size)} ·{' '}
                        {formatVietnamDateTime(v.created_at)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => downloadVersionFile(v.id, v.original_filename)}
                      aria-label={`Tải ${v.original_filename}`}
                      className="rounded-lg border border-slate-300 bg-white p-2 text-slate-700 hover:bg-slate-50 shrink-0"
                    >
                      <Download className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Member Activity Timeline */}
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Hoạt động ({activities.length})
            </h2>
          </div>
          <div className="divide-y divide-slate-100">
            {activities.map((a) => (
              <div key={a.id} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-sm">
                <span className="text-slate-800">{a.description}</span>
                <span className="text-xs text-slate-500 tabular-nums shrink-0">
                  {getActivityTypeLabel(a.activity_type)} · {formatVietnamDateTime(a.created_at)}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    );
  }

  const own = members.find((m) => m.id === user.id) ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <h1 className="font-display text-xl font-bold text-slate-900">Điểm của mình</h1>
        <button type="button" onClick={() => setShowGroup(true)} className="btn-secondary">
          Xem đóng góp nhóm
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">Đang tải...</div>
      ) : !own ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          Chưa có dữ liệu đóng góp.
        </div>
      ) : (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-6">
            <div>
              <div className="text-xs text-slate-500">Phần trăm</div>
              <div className="font-display text-2xl font-bold text-slate-900 tabular-nums mt-1">{myScore?.percent ?? own.completionRate}%</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Điểm</div>
              <div className="font-display text-2xl font-bold text-slate-900 tabular-nums mt-1">{myScore?.score ?? 'Chưa có'}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Việc đã duyệt</div>
              <div className="font-display text-2xl font-bold text-slate-900 tabular-nums mt-1">
                {own.completedTasks}/{own.assignedTasks}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Quá hạn</div>
              <div className={`font-display text-2xl font-bold tabular-nums mt-1 ${own.overdueTasks > 0 ? 'text-red-600' : 'text-slate-900'}`}>
                {own.overdueTasks}
              </div>
            </div>
          </div>
          <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden" role="progressbar" aria-valuenow={own.completionRate} aria-valuemin={0} aria-valuemax={100} aria-label="Tiến độ của mình">
            <div className="h-full rounded-full bg-red-600" style={{ width: `${Math.min(100, own.completionRate)}%` }} />
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => openMemberProfile(own.id)} className="btn-secondary">
              Xem chi tiết
            </button>
          </div>
        </section>
      )}

      <Modal
        open={showGroup}
        title={`Đóng góp nhóm (${members.length})`}
        onClose={() => setShowGroup(false)}
      >
        {detailLoading ? (
          <div className="text-sm text-slate-500">Đang tải...</div>
        ) : members.length === 0 ? (
          <div className="text-sm text-slate-500">Chưa có dữ liệu thành viên.</div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="data-table border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th scope="col" className="py-3.5 px-5">Thành viên</th>
                  <th scope="col" className="py-3.5 px-5">Vai trò</th>
                  <th scope="col" className="py-3.5 px-5 text-right">Việc giao</th>
                  <th scope="col" className="py-3.5 px-5 text-right">Đã duyệt</th>
                  <th scope="col" className="py-3.5 px-5 text-right">Tệp</th>
                  <th scope="col" className="py-3.5 px-5">Tiến độ</th>
                  <th scope="col" className="py-3.5 px-5 text-right">Chi tiết</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {members.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50/80">
                    <td className="py-3.5 px-5">
                      <div className="flex items-center gap-3">
                        <Avatar name={m.full_name} src={m.avatar_url} size="sm" />
                        <div>
                          <div className="font-semibold text-slate-900">{m.full_name}</div>
                          <div className="text-xs text-slate-500">{m.student_code || m.email}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-5 text-xs font-medium text-slate-700 whitespace-nowrap">{getRoleLabel(m.role)}</td>
                    <td className="py-3.5 px-5 text-right tabular-nums">{m.assignedTasks}</td>
                    <td className="py-3.5 px-5 text-right tabular-nums font-semibold">{m.completedTasks}</td>
                    <td className="py-3.5 px-5 text-right tabular-nums">{m.uploadedFiles}</td>
                    <td className="py-3.5 px-5 w-40">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 flex-1 rounded-full bg-slate-100 overflow-hidden" role="progressbar" aria-valuenow={m.completionRate} aria-valuemin={0} aria-valuemax={100} aria-label={`Tiến độ ${m.full_name}`}>
                          <div className="h-full rounded-full bg-red-600" style={{ width: `${Math.min(100, m.completionRate)}%` }} />
                        </div>
                        <span className="text-xs tabular-nums text-slate-700">{m.completionRate}%</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        aria-label={`Xem chi tiết ${m.full_name}`}
                        onClick={() => { setShowGroup(false); openMemberProfile(m.id); }}
                        className="btn-secondary btn-sm"
                      >
                        Xem
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>
    </div>
  );
}
