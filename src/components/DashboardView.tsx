import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import * as XLSX from 'xlsx';
import { apiRequest, downloadApiFile } from '../api/client.ts';
import { useDataChanged } from '../utils/realtime.ts';
import type { AdminOverviewPayload, DashboardPayload, PageView, User } from '../types.ts';
import { formatDueDate, getTaskStatusLabel, isTaskOverdue } from '../utils/hubLogic.ts';
import { Avatar } from './Avatar.tsx';
import { Modal } from './Modal.tsx';

interface DashboardViewProps {
  user: User;
  onNavigate: (view: PageView) => void;
}

// Tổng quan admin: chỉ khoa, khóa, tài khoản, phân công giảng viên.
// Admin không quản lý dự án/nhiệm vụ/tài liệu nên không hiện các KPI đó.
const EMPTY_ADMIN_STATS: AdminOverviewPayload['stats'] = {
  totalFaculties: 0,
  totalCourses: 0,
  lecturerAccounts: 0,
  studentAccounts: 0,
  pendingFirstChange: 0,
  lecturerAssignments: 0,
  coursesWithoutLecturer: 0,
};

function AdminOverview({ user, onNavigate }: DashboardViewProps) {
  const [data, setData] = useState<AdminOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  useDataChanged(() => setReloadKey((k) => k + 1));

  useEffect(() => {
    let active = true;
    apiRequest<Partial<AdminOverviewPayload>>('/api/admin/overview')
      .then((res) => {
        if (!active) return;
        if (!res || typeof res !== 'object' || !res.stats || typeof res.stats !== 'object') {
          throw new Error('Dữ liệu tổng quan chưa đúng định dạng. Hãy khởi động lại máy chủ rồi thử lại.');
        }
        const raw = res.stats as Partial<AdminOverviewPayload['stats']>;
        const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
        setData({
          stats: {
            totalFaculties: num(raw.totalFaculties),
            totalCourses: num(raw.totalCourses),
            lecturerAccounts: num(raw.lecturerAccounts),
            studentAccounts: num(raw.studentAccounts),
            pendingFirstChange: num(raw.pendingFirstChange),
            lecturerAssignments: num(raw.lecturerAssignments),
            coursesWithoutLecturer: num(raw.coursesWithoutLecturer),
          },
        });
        setError(null);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Không tải được tổng quan quản trị.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Đang tải tổng quan quản trị">
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-24 rounded-xl border border-slate-200 bg-white animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-700 space-y-4">
        <p>{error || 'Không có dữ liệu tổng quan quản trị.'}</p>
        <button
          type="button"
          onClick={() => setReloadKey((k) => k + 1)}
          className="inline-flex items-center justify-center rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-100 transition-colors"
        >
          Thử lại
        </button>
      </div>
    );
  }

  const stats = { ...EMPTY_ADMIN_STATS, ...(data.stats ?? {}) };
  const kpiItems = [
    { label: 'Khoa', value: stats.totalFaculties, sub: '', alert: false },
    { label: 'Khóa', value: stats.totalCourses, sub: `${stats.coursesWithoutLecturer} khóa chưa có giảng viên`, alert: stats.coursesWithoutLecturer > 0 },
    { label: 'Tài khoản giảng viên', value: stats.lecturerAccounts, sub: `${stats.lecturerAssignments} phân công`, alert: false },
    { label: 'Tài khoản sinh viên', value: stats.studentAccounts, sub: '', alert: false },
    { label: 'Chưa đổi mật khẩu lần đầu', value: stats.pendingFirstChange, sub: '', alert: stats.pendingFirstChange > 0 },
  ];

  return (
    <div className="space-y-8">
      <div className="bg-white border border-slate-200 rounded-xl px-6 py-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <h1 className="font-display text-xl font-bold text-slate-900">Xin chào, {user.fullName}</h1>
        <button
          type="button"
          onClick={() => onNavigate('hierarchy')}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
        >
          <span>Khoa, khóa & tài khoản</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
      <section aria-label="Thống kê quản trị">
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
          {kpiItems.map((item) => (
            <div key={item.label} className="bg-white border border-slate-200 rounded-xl px-5 py-4 flex flex-col justify-between">
              <span className="text-xs font-medium text-slate-500">{item.label}</span>
              <div className={`font-display text-2xl font-bold tabular-nums mt-2 ${item.alert ? 'text-red-600' : 'text-slate-900'}`}>
                {item.value}
              </div>
              <span className="text-xs text-slate-500 mt-1 tabular-nums">{item.sub}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}


interface LecturerProgressPayload {
  stats: { totalClasses: number; totalGroups: number; totalStudents: number; overdueTasks: number };
  groups: Array<{
    id: number; name: string; className: string; courseName: string;
    memberCount: number; progressPercent: number; approvedPercent: number; overdueCount: number;
  }>;
  students: Array<{
    id: number; fullName: string; studentCode: string; className: string;
    assignedTasks: number; completedTasks: number; progressPercent: number; overdueTasks: number;
  }>;
}

function LecturerProgress({ onNavigate }: DashboardViewProps) {
  const [data, setData] = useState<LecturerProgressPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  useDataChanged(() => setReloadKey((k) => k + 1));
  const [popup, setPopup] = useState<'groups' | 'students' | null>(null);
  const [chart, setChart] = useState<Array<{ date: string; progress_percent: number }>>([]);

  useEffect(() => {
    let active = true;
    apiRequest<{ points: Array<{ date: string; progress_percent: number }> }>('/api/progress/chart')
      .then((res) => { if (active) setChart(res.points); }).catch(() => undefined);
    apiRequest<LecturerProgressPayload>('/api/lecturer/progress')
      .then((res) => { if (active) { setData(res); setError(null); } })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : 'Không tải được tiến độ.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reloadKey]);

  useEffect(() => {
    if (!popup) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPopup(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [popup]);

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Đang tải tiến độ">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 rounded-xl border border-slate-200 bg-white animate-pulse" />
          ))}
        </div>
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-700 space-y-4">
        <p>{error || 'Không có dữ liệu tiến độ.'}</p>
        <button type="button" onClick={() => setReloadKey((k) => k + 1)} className="btn-neutral">Thử lại</button>
      </div>
    );
  }

  const kpiItems = [
    { label: 'Lớp học phần', value: data.stats.totalClasses, alert: false },
    { label: 'Nhóm', value: data.stats.totalGroups, alert: false },
    { label: 'Sinh viên', value: data.stats.totalStudents, alert: false },
    { label: 'Việc quá hạn', value: data.stats.overdueTasks, alert: data.stats.overdueTasks > 0 },
  ];
  const groupHeaders = ['Nhóm', 'Lớp học phần', 'Khóa', 'Thành viên', 'Tiến độ', 'Đã duyệt', 'Quá hạn'];
  const groupRows = data.groups.map((g) => [g.name, g.className, g.courseName || '—', String(g.memberCount), `${g.progressPercent}%`, `${g.approvedPercent}%`, String(g.overdueCount)]);
  const studentHeaders = ['Họ và tên', 'Mã sinh viên', 'Lớp học phần', 'Việc được giao', 'Đã duyệt', 'Tiến độ', 'Quá hạn'];
  const studentRows = data.students.map((st) => [st.fullName, st.studentCode || '—', st.className, String(st.assignedTasks), String(st.completedTasks), `${st.progressPercent}%`, String(st.overdueTasks)]);

  function exportExcel(kind: 'groups' | 'students') {
    const headers = kind === 'groups' ? groupHeaders : studentHeaders;
    const rows = kind === 'groups' ? groupRows : studentRows;
    const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
    ws['!cols'] = headers.map(() => ({ wch: 26 }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Tien do');
    XLSX.writeFile(wb, `datahub-tien-do-${kind === 'groups' ? 'nhom' : 'sinh-vien'}-${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  const popupTable = popup === 'groups'
    ? { title: `Tiến độ nhóm (${data.groups.length})`, headers: groupHeaders, rows: groupRows }
    : popup === 'students'
      ? { title: `Tiến độ sinh viên (${data.students.length})`, headers: studentHeaders, rows: studentRows }
      : null;

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <h1 className="font-display text-xl font-bold text-slate-900">Tiến độ</h1>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setPopup('students')} className="btn-secondary">Xem sinh viên</button>
          <button type="button" onClick={() => setPopup('groups')} className="btn-secondary">Xem nhóm</button>
          <button type="button" className="btn-secondary" onClick={() => onNavigate('scores')}>Bảng điểm</button>
          <button type="button" onClick={() => onNavigate('hierarchy')} className="btn-secondary">
            <span>Lớp học phần</span><ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
      <section aria-label="Thống kê tiến độ">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {kpiItems.map((item) => (
            <div key={item.label} className="bg-white border border-slate-200 rounded-xl px-5 py-4">
              <span className="text-xs font-medium text-slate-500">{item.label}</span>
              <div className={`font-display text-2xl font-bold tabular-nums mt-2 ${item.alert ? 'text-red-600' : 'text-slate-900'}`}>{item.value}</div>
            </div>
          ))}
        </div>
      </section>
      {chart.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="font-display text-base font-semibold text-slate-900">Biểu đồ tiến độ</h2>
          <div className="mt-4 flex items-end gap-2 h-36 overflow-x-auto">
            {chart.map((point) => (
              <div key={String(point.date)} className="flex min-w-10 flex-col items-center gap-1">
                <span className="text-xs tabular-nums">{point.progress_percent}%</span>
                <div className="w-8 rounded-t bg-red-600" style={{ height: `${Math.max(4, point.progress_percent)}px` }} />
                <span className="text-[10px] text-slate-500">{String(point.date).slice(5, 10)}</span>
              </div>
            ))}
          </div>
        </section>
      )}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <h2 className="font-display text-base font-semibold text-slate-900">Nhóm</h2>
          <button type="button" onClick={() => setPopup('groups')} className="btn-secondary btn-sm">Xem danh sách</button>
        </div>
        {data.groups.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-slate-500">Chưa có nhóm.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {data.groups.slice(0, 6).map((g) => (
              <div key={g.id} className="px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 truncate">{g.name}</div>
                  <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    {g.className}{g.courseName ? ` · ${g.courseName}` : ''} · {g.memberCount} thành viên · Đã duyệt {g.approvedPercent}%{g.overdueCount > 0 ? ` · Quá hạn ${g.overdueCount}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0 w-full sm:w-48">
                  <div className="h-2 flex-1 rounded-full bg-slate-100 overflow-hidden" role="progressbar" aria-valuenow={g.progressPercent} aria-valuemin={0} aria-valuemax={100} aria-label={`Tiến độ ${g.name}`}>
                    <div className={`h-full rounded-full ${g.overdueCount > 0 ? 'bg-red-600' : 'bg-red-600'}`} style={{ width: `${Math.min(100, g.progressPercent)}%` }} />
                  </div>
                  <span className="text-sm font-semibold tabular-nums text-slate-900">{g.progressPercent}%</span>
                  <button type="button" className="btn-pdf btn-sm"
                    onClick={() => void downloadApiFile(`/api/progress/export.pdf?groupId=${g.id}`, 'datahub-tien-do.pdf').catch(() => undefined)}>
                    Xuất PDF
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      <Modal
        open={Boolean(popup && popupTable)}
        title={popupTable?.title || ''}
        onClose={() => setPopup(null)}
        footer={
          popup ? (
            <button type="button" onClick={() => exportExcel(popup)} className="btn-excel">
              Xuất Excel
            </button>
          ) : undefined
        }
      >
        {popupTable && (
          popupTable.rows.length === 0 ? (
            <div className="text-sm text-slate-500">Chưa có dữ liệu.</div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="data-table border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    {popupTable.headers.map((h) => (
                      <th key={h} scope="col" className="py-3.5 px-5">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {popupTable.rows.map((row, i) => (
                    <tr key={i}>
                      {row.map((cell, j) => (
                        <td key={j} className="py-3.5 px-5">{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}
      </Modal>
    </div>
  );
}

export function DashboardView({ user, onNavigate }: DashboardViewProps) {
  if (user.role === 'admin') {
    return <AdminOverview user={user} onNavigate={onNavigate} />;
  }
  if (user.role === 'lecturer') {
    return <LecturerProgress user={user} onNavigate={onNavigate} />;
  }
  return <RoleDashboard user={user} onNavigate={onNavigate} />;
}

// Tổng quan giảng viên/sinh viên: dự án, nhiệm vụ, tài liệu theo phạm vi của họ.
function RoleDashboard({ user, onNavigate }: DashboardViewProps) {
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  useDataChanged(() => setReloadKey((k) => k + 1));

  useEffect(() => {
    let active = true;
    apiRequest<DashboardPayload>('/api/dashboard')
      .then((res) => {
        if (active) {
          setData(res);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Không tải được dữ liệu tổng quan.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Đang tải tổng quan">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 rounded-xl border border-slate-200 bg-white animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 h-80 rounded-xl border border-slate-200 bg-white animate-pulse" />
          <div className="h-80 rounded-xl border border-slate-200 bg-white animate-pulse" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
        {error || 'Không có dữ liệu tổng quan.'}
      </div>
    );
  }

  const upcomingDeadlines = Array.isArray(data.upcomingDeadlines) ? data.upcomingDeadlines : [];


  return (
    <div className="space-y-8">
      {/* Header Banner */}
      <div className="bg-white border border-slate-200 rounded-xl px-6 py-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
<h1 className="font-display text-xl font-bold text-slate-900">Tổng quan</h1>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('tasks')}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
        >
          <span>Xem nhiệm vụ</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      {/* Main Content Split: Deadlines & Recent Activity */}
      <div>
        {/* Upcoming Deadlines */}
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Việc sắp hết hạn
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('tasks')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 hover:text-red-700 whitespace-nowrap shrink-0"
            >
              <span>Xem nhiệm vụ</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {upcomingDeadlines.length === 0 ? (
            <div className="px-6 py-10 text-center text-sm text-slate-500">
              Chưa có việc nào sắp hết hạn.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {upcomingDeadlines.map((t) => {
                const overdue = isTaskOverdue(t.status, t.due_date);
                const statusInfo = getTaskStatusLabel(t.status);
                return (
                  <div
                    key={t.id}
                    className="px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 hover:bg-slate-50 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 truncate">{t.title}</div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-1">
                        <span>{t.project_name}</span>
                        <span aria-hidden="true">·</span>
                        <span>{t.assignee_name || 'Chưa phân công'}</span>
                        <span aria-hidden="true">·</span>
                        <span className={overdue ? 'text-red-600 font-semibold tabular-nums' : 'tabular-nums'}>
                          Hạn: {formatDueDate(t.due_date)} {overdue ? '(Quá hạn)' : ''}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-4 shrink-0">
                      <div className="w-24">
                        <div className="flex items-center justify-between text-xs text-slate-600 tabular-nums mb-1">
                          <span>Tiến độ</span>
                          <span className="font-medium">{t.progress_percent}%</span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden" role="progressbar" aria-valuenow={t.progress_percent} aria-valuemin={0} aria-valuemax={100} aria-label={`Tiến độ ${t.title}`}>
                          <div
                            className={`h-full rounded-full ${overdue ? 'bg-red-600' : 'bg-red-600'}`}
                            style={{ width: `${t.progress_percent}%` }}
                          />
                        </div>
                      </div>
                      <span
                        className={`text-xs font-medium whitespace-nowrap ${
                          statusInfo.tone === 'amber'
                            ? 'text-red-700'
                            : statusInfo.tone === 'blue'
                              ? 'text-red-700'
                              : statusInfo.tone === 'red'
                                ? 'text-red-700'
                                : 'text-slate-600'
                        }`}
                      >
                        {statusInfo.label}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

      </div>
    </div>
  );
}
