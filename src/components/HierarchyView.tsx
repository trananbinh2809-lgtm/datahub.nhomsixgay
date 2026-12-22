import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { apiRequest, getAuthToken } from '../api/client.ts';
import * as XLSX from 'xlsx';
import QRCode from 'qrcode';
import type { ClassItem, Course, Faculty, User } from '../types.ts';
import { copyText } from '../utils/clipboard.ts';
import { getRoleLabel } from '../utils/hubLogic.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { FeedbackToast } from './FeedbackToast.tsx';
import { LocalhostWarning } from './LocalhostWarning.tsx';
import { EmptyState, NoGroupState } from './EmptyState.tsx';
import { Modal } from './Modal.tsx';
import { useDataChanged } from '../utils/realtime.ts';
import { StudentCodeNameFields, type LookedUpStudent } from './StudentLookup.tsx';
import {
  asList,
  errText,
  normalizeAccount,
  normalizeClass,
  normalizeCourse,
  normalizeDetail,
  normalizeFaculty,
  type AccountItem,
  type ClassDetail,
  type ClassGroupItem,
  type Feedback,
  type ImportPreview,
  type ImportResult,
  type Raw,
} from './hierarchy/helpers.ts';

interface HierarchyViewProps {
  user: User;
}

const inputCls =
  'w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-red-600 focus:outline-none focus:ring-2 focus:ring-red-600/20 disabled:bg-slate-100';
const labelCls = 'block text-sm font-medium text-slate-700 mb-1.5';
const primaryBtnCls = 'btn-primary';
const secondaryBtnCls = 'btn-secondary';
const excelBtnCls = 'btn-excel';
const pdfBtnCls = 'btn-pdf';
const neutralBtnCls = 'btn-neutral';
const sectionCls = 'bg-white border border-slate-200 rounded-xl p-6 space-y-4';
const sectionTitleCls = 'font-display text-base font-semibold text-slate-900';

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={htmlFor} className={labelCls}>
        {label}
      </label>
      {children}
    </div>
  );
}

export function HierarchyView({ user }: HierarchyViewProps) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [feedback, setFeedback] = useState<Record<string, Feedback | null>>({});

  const [faculties, setFaculties] = useState<Faculty[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [details, setDetails] = useState<Record<number, ClassDetail>>({});
  const [accounts, setAccounts] = useState<AccountItem[]>([]);
  const [accountFilter, setAccountFilter] = useState<'lecturer' | 'member'>('lecturer');

  // Form Khoa / Khóa / phân công (admin)
  const [facultyName, setFacultyName] = useState('');
  const [facultyCode, setFacultyCode] = useState('');
  const [courseName, setCourseName] = useState('');
  const [courseFacultyId, setCourseFacultyId] = useState('');
  const [assignEmail, setAssignEmail] = useState<Record<number, string>>({});

  // Form tài khoản (admin)
  const [accountRole, setAccountRole] = useState<'lecturer' | 'member'>('lecturer');
  const [accountName, setAccountName] = useState('');
  const [accountEmail, setAccountEmail] = useState('');
  const [accountStudentCode, setAccountStudentCode] = useState('');
  const [accountPassword, setAccountPassword] = useState('');
  const [accountExisting, setAccountExisting] = useState<LookedUpStudent | null>(null);

  const [showCreateFaculty, setShowCreateFaculty] = useState(false);
  const [showCreateCourse, setShowCreateCourse] = useState(false);
  const [showCreateAccount, setShowCreateAccount] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [exportCourseId, setExportCourseId] = useState('');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [detailPopup, setDetailPopup] = useState<'faculties' | 'courses' | 'accounts' | 'assignments' | null>(null);

  // Nhập Excel (admin)
  const [importRole, setImportRole] = useState<'lecturer' | 'member'>('member');
  const [importFile, setImportFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);

  // Form lớp học phần (giảng viên)
  const [className, setClassName] = useState('');
  const [classCourseId, setClassCourseId] = useState('');
  const [bulkCount, setBulkCount] = useState<Record<number, string>>({});
  const [showCreateClass, setShowCreateClass] = useState(false);
  const [qrClass, setQrClass] = useState<ClassItem | null>(null);
  const [qrCodeValue, setQrCodeValue] = useState('');
  const [qrLink, setQrLink] = useState('');
  const [qrImg, setQrImg] = useState('');
  const [manualInviteCode, setManualInviteCode] = useState('');
  const [pendingDelete, setPendingDelete] = useState<{
    path: string;
    ids: number[];
    label: string;
    reload: () => Promise<void>;
  } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [manualLeaderCode, setManualLeaderCode] = useState('');
  const [manualLeaderStudent, setManualLeaderStudent] = useState<LookedUpStudent | null>(null);
  const [classPopup, setClassPopup] = useState<
    | { kind: 'classes' }
    | { kind: 'students'; classId: number }
    | { kind: 'groups'; classId: number }
    | null
  >(null);

  // Form group / thành viên (trưởng nhóm)
  const [groupName, setGroupName] = useState<Record<number, string>>({});
  const [memberCode, setMemberCode] = useState<Record<number, string>>({});
  const [memberStudent, setMemberStudent] = useState<Record<number, LookedUpStudent | null>>({});

  async function run(key: string, fn: () => Promise<void>, okText?: string): Promise<boolean> {
    if (busy[key]) return false;
    setBusy((b) => ({ ...b, [key]: true }));
    setFeedback((f) => ({ ...f, [key]: null }));
    try {
      await fn();
      if (okText) setFeedback((f) => ({ ...f, [key]: { type: 'ok', text: okText } }));
      return true;
    } catch (err) {
      setFeedback((f) => ({ ...f, [key]: { type: 'err', text: errText(err, 'Thao tác thất bại.') } }));
      return false;
    } finally {
      setBusy((b) => ({ ...b, [key]: false }));
    }
  }


  function deleteMany(path: string, ids: number[], label: string, reload: () => Promise<void>) {
    if (!ids.length) return;
    setPendingDelete({ path, ids, label, reload });
  }

  async function executeDeleteMany() {
    if (!pendingDelete) return;
    setDeleteBusy(true);
    try {
      const res = await apiRequest<{ deleted: number; errors: string[] }>(pendingDelete.path, {
        method: 'POST',
        body: JSON.stringify({ ids: pendingDelete.ids }),
      });
      setSelectedIds([]);
      setFeedback((f) => ({
        ...f,
        accounts: res.errors?.length
          ? { type: 'err', text: res.errors.join(' ') }
          : { type: 'ok', text: `Đã xóa ${res.deleted} mục.` },
        class: res.errors?.length
          ? { type: 'err', text: res.errors.join(' ') }
          : { type: 'ok', text: `Đã xóa ${res.deleted} mục.` },
      }));
      await pendingDelete.reload();
      setPendingDelete(null);
    } catch (err) {
      setFeedback((f) => ({
        ...f,
        accounts: { type: 'err', text: errText(err, 'Không xóa được.') },
        class: { type: 'err', text: errText(err, 'Không xóa được.') },
      }));
    } finally {
      setDeleteBusy(false);
    }
  }
  const toggleId = (id: number, checked: boolean) => setSelectedIds((prev) => checked ? Array.from(new Set([...prev, id])) : prev.filter((x) => x !== id));

  async function loadFaculties() {
    const data = await apiRequest<unknown>('/api/faculties');
    setFaculties(asList<Raw>(data, ['faculties', 'items']).map(normalizeFaculty));
  }

  async function loadCourses() {
    const data = await apiRequest<unknown>('/api/courses');
    setCourses(asList<Raw>(data, ['courses', 'items']).map(normalizeCourse));
  }

  async function loadAccounts(role: 'lecturer' | 'member') {
    const data = await apiRequest<unknown>(`/api/admin/accounts?role=${role}`);
    setAccounts(asList<Raw>(data, ['accounts', 'users', 'items']).map(normalizeAccount));
  }

  async function loadClasses() {
    const data = await apiRequest<unknown>('/api/classes');
    const list = asList<Raw>(data, ['classes', 'items']).map(normalizeClass);
    setClasses(list);
    const entries = await Promise.all(
      list.map(async (cls) => {
        try {
          const detail = await apiRequest<unknown>(`/api/classes/${cls.id}`);
          return [cls.id, normalizeDetail(detail)] as const;
        } catch {
          return [cls.id, { members: [], groups: [] }] as const;
        }
      }),
    );
    setDetails(Object.fromEntries(entries));
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setLoadError(null);
      try {
        if (user.role === 'admin') {
          await Promise.all([loadFaculties(), loadCourses(), loadAccounts(accountFilter)]);
        } else if (user.role === 'lecturer') {
          await Promise.all([loadCourses(), loadClasses()]);
        } else {
          await loadClasses();
        }
      } catch (err) {
        if (!cancelled) setLoadError(errText(err, 'Không tải được dữ liệu phân cấp.'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // accountFilter chỉ dùng cho lần tải đầu; đổi bộ lọc tải lại riêng ở handleAccountFilter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.role]);

  useEffect(() => {
    if (!classPopup && !detailPopup) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setClassPopup(null); setDetailPopup(null); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [classPopup, detailPopup]);

  // Dữ liệu thay đổi (do mình hoặc người khác) thì tải lại ngay các danh sách
  // liên quan: tạo khóa xong mở phân công giảng viên là thấy khóa mới.
  useDataChanged(() => {
    if (user.role === 'admin') {
      void Promise.all([loadFaculties(), loadCourses(), loadAccounts(accountFilter)]).catch(() => undefined);
    } else if (user.role === 'lecturer') {
      void Promise.all([loadCourses(), loadClasses()]).catch(() => undefined);
    } else {
      void loadClasses().catch(() => undefined);
    }
  });

  async function handleAccountFilter(role: 'lecturer' | 'member') {
    setAccountFilter(role);
    await run('accounts', () => loadAccounts(role));
  }

  async function handleExportAccounts() {
    await run(
      'exportAccounts',
      async () => {
        const params = new URLSearchParams({ role: accountFilter });
        if (exportCourseId) params.set('courseId', exportCourseId);
        const token = getAuthToken();
        const res = await fetch(`/api/admin/accounts/export.xlsx?${params.toString()}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!res.ok) {
          let message = `Xuất Excel thất bại (${res.status})`;
          try {
            const data = (await res.json()) as { error?: string };
            if (data.error) message = data.error;
          } catch { /* giữ thông báo mặc định */ }
          throw new Error(message);
        }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `datahub-tai-khoan-${new Date().toISOString().slice(0, 10)}.xlsx`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      'Đã xuất Excel.',
    );
  }

  // ----- Admin: Khoa -----
  async function handleCreateFaculty(e: FormEvent) {
    e.preventDefault();
    const ok = await run(
      'faculty',
      async () => {
        await apiRequest('/api/faculties', {
          method: 'POST',
          body: JSON.stringify({
            name: facultyName.trim(),
            ...(facultyCode.trim() ? { code: facultyCode.trim() } : {}),
          }),
        });
        await loadFaculties();
      },
      'Đã tạo khoa.',
    );
    if (ok) {
      setFacultyName('');
      setFacultyCode('');
      setShowCreateFaculty(false);
    }
  }

  // ----- Admin: Khóa -----
  async function handleCreateCourse(e: FormEvent) {
    e.preventDefault();
    if (!courseFacultyId) {
      setFeedback((f) => ({ ...f, course: { type: 'err', text: 'Chọn khoa cho khóa.' } }));
      return;
    }
    const ok = await run(
      'course',
      async () => {
        await apiRequest('/api/courses', {
          method: 'POST',
          body: JSON.stringify({
            name: courseName.trim(),
            facultyId: Number(courseFacultyId),
          }),
        });
        await loadCourses();
      },
      'Đã tạo khóa.',
    );
    if (ok) {
      setCourseName('');
      setShowCreateCourse(false);
    }
  }

  async function handleAssignLecturer(e: FormEvent, course: Course) {
    e.preventDefault();
    const email = (assignEmail[course.id] || '').trim();
    if (!email) return;
    const key = `assign-${course.id}`;
    const ok = await run(
      key,
      async () => {
        await apiRequest(`/api/courses/${course.id}/lecturers`, {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        await loadCourses();
      },
      'Đã phân công giảng viên vào khóa.',
    );
    if (ok) setAssignEmail((m) => ({ ...m, [course.id]: '' }));
  }

  // ----- Admin: tài khoản từng người -----
  async function handleCreateAccount(e: FormEvent) {
    e.preventDefault();
    const ok = await run(
      'account',
      async () => {
        await apiRequest('/api/admin/accounts', {
          method: 'POST',
          body: JSON.stringify({
            role: accountRole,
            fullName: accountName.trim(),
            ...(accountEmail.trim() ? { email: accountEmail.trim() } : {}),
            ...(accountRole === 'member' && accountStudentCode.trim()
              ? { studentCode: accountStudentCode.trim() }
              : {}),
            password: accountPassword,
          }),
        });
        await loadAccounts(accountFilter);
      },
      'Đã tạo tài khoản.',
    );
    if (ok) {
      setAccountName('');
      setAccountEmail('');
      setAccountStudentCode('');
      setAccountExisting(null);
      setAccountPassword('');
      setShowCreateAccount(false);
    }
  }

  // ----- Admin: nhập Excel -----
  async function handleImportPreview(e: FormEvent) {
    e.preventDefault();
    if (!importFile) {
      setFeedback((f) => ({ ...f, import: { type: 'err', text: 'Chọn tệp Excel trước.' } }));
      return;
    }
    setImportResult(null);
    await run('import', async () => {
      const formData = new FormData();
      formData.append('file', importFile);
      formData.append('role', importRole);
      const data = await apiRequest<ImportPreview>('/api/admin/accounts/import/preview', {
        method: 'POST',
        body: formData,
      });
      setPreview({ role: data.role || importRole, rows: data.rows || [] });
    });
  }

  async function handleImportConfirm() {
    if (!preview) return;
    const ok = await run('importConfirm', async () => {
      const data = await apiRequest<ImportResult>('/api/admin/accounts/import/confirm', {
        method: 'POST',
        body: JSON.stringify({ role: preview.role, rows: preview.rows }),
      });
      setImportResult(data);
      await loadAccounts(accountFilter);
    });
    if (ok) setPreview(null);
  }

  // ----- Giảng viên: lớp học phần + trưởng nhóm -----
  async function handleCreateClass(e: FormEvent) {
    e.preventDefault();
    if (!classCourseId) {
      setFeedback((f) => ({
        ...f,
        class: { type: 'err', text: 'Chọn khóa được phân công cho lớp học phần.' },
      }));
      return;
    }
    const ok = await run(
      'class',
      async () => {
        await apiRequest('/api/classes', {
          method: 'POST',
          body: JSON.stringify({
            name: className.trim(),
            courseId: Number(classCourseId),
          }),
        });
        await loadClasses();
      },
      'Đã tạo lớp.',
    );
    if (ok) {
      setClassName('');
      setShowCreateClass(false);
    }
  }

  async function renderQrFromInviteCode(inviteCode: string) {
    const link = `${window.location.origin}/?joinClass=${encodeURIComponent(inviteCode)}`;
    setQrCodeValue(inviteCode);
    setQrLink(link);
    setQrImg(await QRCode.toDataURL(link, { width: 320, margin: 2 }));
  }

  async function openClassQr(cls: ClassItem) {
    setQrClass(cls);
    setManualLeaderCode('');
    setManualLeaderStudent(null);
    setFeedback((f) => ({ ...f, [`qr-${cls.id}`]: null, [`leader-manual-${cls.id}`]: null }));
    if (cls.inviteCode) {
      setQrCodeValue(cls.inviteCode);
      setQrLink(`${window.location.origin}/?joinClass=${encodeURIComponent(cls.inviteCode)}`);
      setQrImg('');
      try {
        await renderQrFromInviteCode(cls.inviteCode);
      } catch {
        setFeedback((f) => ({ ...f, [`qr-${cls.id}`]: { type: 'err', text: 'Không tạo được hình ảnh QR.' } }));
      }
      return;
    }
    setQrCodeValue('');
    setQrLink('');
    setQrImg('');
    await handleCreateQr(cls, true);
  }

  async function handleCreateQr(cls: ClassItem, initial = false) {
    const ok = await run(
      `qr-${cls.id}`,
      async () => {
        const data = await apiRequest<{ inviteCode: string; joinPath: string }>(
          `/api/classes/${cls.id}/invite-qr`,
          { method: 'POST', body: JSON.stringify({}) },
        );
        setClasses((prev) => prev.map((c) => (c.id === cls.id ? { ...c, inviteCode: data.inviteCode } : c)));
        setQrClass((prev) => (prev && prev.id === cls.id ? { ...prev, inviteCode: data.inviteCode } : prev));
        await renderQrFromInviteCode(data.inviteCode);
      },
      initial ? undefined : 'Đã tạo QR mới. QR cũ không còn hiệu lực.',
    );
    if (!ok) {
      setQrCodeValue('');
      setQrLink('');
      setQrImg('');
    }
  }

  async function handleJoinByCode(e: FormEvent) {
    e.preventDefault();
    const raw = manualInviteCode.trim();
    if (!raw) return;
    const code = raw.includes('joinClass=')
      ? raw.split('joinClass=')[1].split('&')[0]
      : raw.includes('joinGroup=')
        ? raw.split('joinGroup=')[1].split('&')[0]
        : raw;
    await run(
      'joinByCode',
      async () => {
        if (raw.includes('joinGroup=')) {
          await apiRequest(`/api/groups/join/${encodeURIComponent(code)}`, { method: 'POST', body: JSON.stringify({}) });
        } else if (user.role === 'leader') {
          try {
            await apiRequest(`/api/classes/join/${encodeURIComponent(code)}`, { method: 'POST', body: JSON.stringify({}) });
          } catch {
            await apiRequest(`/api/groups/join/${encodeURIComponent(code)}`, { method: 'POST', body: JSON.stringify({}) });
          }
        } else {
          await apiRequest(`/api/groups/join/${encodeURIComponent(code)}`, { method: 'POST', body: JSON.stringify({}) });
        }
        setManualInviteCode('');
        await loadClasses();
      },
      'Đã tham gia bằng mã mời.',
    );
  }

  async function handleAddLeaderManual(e: FormEvent, cls: ClassItem) {
    e.preventDefault();
    const studentCode = manualLeaderCode.trim();
    if (!studentCode) return;
    const ok = await run(
      `leader-manual-${cls.id}`,
      async () => {
        await apiRequest(`/api/classes/${cls.id}/leaders`, {
          method: 'POST',
          body: JSON.stringify({ studentCode }),
        });
        await loadClasses();
      },
      'Đã thêm trưởng nhóm vào lớp.',
    );
    if (ok) {
      setManualLeaderCode('');
      setManualLeaderStudent(null);
    }
  }

  async function handleBulkGroups(e: FormEvent, cls: ClassItem) {
    e.preventDefault();
    const count = Number(bulkCount[cls.id]);
    if (!Number.isInteger(count) || count < 1) return;
    const key = `bulk-${cls.id}`;
    setBusy((b) => ({ ...b, [key]: true }));
    try {
      const data = await apiRequest<{ message: string }>(`/api/classes/${cls.id}/groups/bulk`, {
        method: 'POST',
        body: JSON.stringify({ count }),
      });
      setFeedback((f) => ({ ...f, [key]: { type: 'ok', text: data.message } }));
      await loadClasses();
    } catch (err) {
      setFeedback((f) => ({ ...f, [key]: { type: 'err', text: errText(err, 'Không tạo được nhóm.') } }));
    } finally {
      setBusy((b) => ({ ...b, [key]: false }));
    }
  }

  async function handleClaimGroup(cls: ClassItem, group: ClassGroupItem) {
    const key = `group-${cls.id}`;
    await run(
      key,
      async () => {
        await apiRequest(`/api/groups/${group.id}/claim`, { method: 'POST', body: JSON.stringify({}) });
        await loadClasses();
      },
      `Bạn là trưởng nhóm của ${group.name}.`,
    );
  }

  // ----- Trưởng nhóm: group + thành viên -----
  async function handleCreateGroup(e: FormEvent, cls: ClassItem) {
    e.preventDefault();
    const name = (groupName[cls.id] || '').trim();
    if (!name) return;
    const key = `group-${cls.id}`;
    const ok = await run(
      key,
      async () => {
        await apiRequest(`/api/classes/${cls.id}/groups`, {
          method: 'POST',
          body: JSON.stringify({ name }),
        });
        await loadClasses();
      },
      'Đã tạo nhóm.',
    );
    if (ok) {
      setGroupName((m) => ({ ...m, [cls.id]: '' }));
    }
  }

  async function handleAddMember(e: FormEvent, group: ClassGroupItem) {
    e.preventDefault();
    const studentCode = (memberCode[group.id] || '').trim();
    if (!studentCode) return;
    const key = `member-${group.id}`;
    const ok = await run(
      key,
      async () => {
        await apiRequest(`/api/groups/${group.id}/members`, {
          method: 'POST',
          body: JSON.stringify({ studentCode }),
        });
        await loadClasses();
      },
      'Đã thêm thành viên.',
    );
    if (ok) {
      setMemberCode((m) => ({ ...m, [group.id]: '' }));
      setMemberStudent((m) => ({ ...m, [group.id]: null }));
    }
  }

  function popupShell(title: string, children: ReactNode, actions?: ReactNode) {
    return (
      <Modal
        open
        title={title}
        onClose={() => setClassPopup(null)}
        footer={actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : undefined}
      >
        <div className="space-y-6">{children}</div>
      </Modal>
    );
  }

  function formPopup(title: string, onClose: () => void, children: ReactNode, footer?: ReactNode) {
    return (
      <Modal open title={title} onClose={onClose} footer={footer}>
        <div className="space-y-6">{children}</div>
      </Modal>
    );
  }

  function exportRowsExcel(title: string, headers: string[], rows: string[][]) {
    const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
    ws['!cols'] = headers.map(() => ({ wch: 28 }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Danh sach');
    XLSX.writeFile(wb, `datahub-${title}-${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  function renderClassPopup() {
    if (!classPopup) return null;
    if (classPopup.kind === 'classes') {
      const headers = ['Lớp học phần', 'Khóa', 'Sinh viên', 'Nhóm'];
      const rows = classes.map((cls) => [
        cls.name, cls.courseName || '—',
        String(details[cls.id]?.members.length ?? cls.memberCount ?? 0),
        String(details[cls.id]?.groups.length ?? cls.groupCount ?? 0),
      ]);
      return popupShell(`Danh sách lớp (${classes.length})`,
        rows.length === 0 ? <div className="text-sm text-slate-500">Chưa có lớp học phần.</div> : (
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="data-table border-collapse">
              <thead><tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                {headers.map((h) => <th key={h} scope="col" className="py-3.5 px-5">{h}</th>)}
              </tr></thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {rows.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j} className="py-3.5 px-5">{cell}</td>)}</tr>)}
              </tbody>
            </table>
          </div>
        ),
        <button type="button" onClick={() => exportRowsExcel('lop-hoc-phan', headers, rows)} className={excelBtnCls}>Xuất Excel</button>);
    }
    const cls = classes.find((c) => c.id === classPopup.classId);
    if (!cls) return null;
    const detail = details[cls.id] ?? { members: [], groups: [] };
    if (classPopup.kind === 'students') {
      const headers = ['Họ và tên', 'Mã sinh viên', 'Vai trò'];
      const rows = detail.members.map((m) => [m.fullName || '—', m.studentCode || '—', m.role ? getRoleLabel(m.role) : '—']);
      return popupShell(`${cls.name} · Sinh viên (${detail.members.length})`,
        <div className="space-y-6">
          {user.role === 'lecturer' && (
            <p className="text-sm text-slate-500">Trưởng nhóm tự vào lớp bằng QR rồi tự chọn nhóm của mình; giảng viên không cần gán trưởng nhóm.</p>
          )}
          {rows.length === 0 ? <div className="text-sm text-slate-500">Chưa có sinh viên.</div> : (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="data-table border-collapse">
                <thead><tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  {headers.map((h) => <th key={h} scope="col" className="py-3.5 px-5">{h}</th>)}
                </tr></thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {rows.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j} className="py-3.5 px-5">{cell}</td>)}</tr>)}
                </tbody>
              </table>
            </div>
          )}
        </div>,
        <button type="button" onClick={() => exportRowsExcel('sinh-vien', headers, rows)} className={excelBtnCls}>Xuất Excel</button>);
    }
    const headers = ['Nhóm', 'Thành viên', 'Tiến độ', 'Đã duyệt', 'Quá hạn'];
    const rows = detail.groups.map((g) => [g.name, String(g.memberCount || g.members.length), `${g.progressPercent}%`, `${g.approvedPercent}%`, String(g.overdueCount)]);
    return popupShell(`${cls.name} · Nhóm (${detail.groups.length})`,
      <div className="space-y-6">
        {user.role === 'lecturer' && (
          <form onSubmit={(e) => handleBulkGroups(e, cls)} className="space-y-4 rounded-xl border border-slate-200 p-5 sm:p-6">
            <FeedbackToast feedback={feedback[`bulk-${cls.id}`]} onClose={() => setFeedback((f) => ({ ...f, [`bulk-${cls.id}`]: null }))} />
            <Field label="Số nhóm" htmlFor={`bulk-count-${cls.id}`}>
              <input id={`bulk-count-${cls.id}`} type="number" min={1} max={100} required
                placeholder="Ví dụ: 3"
                value={bulkCount[cls.id] || ''}
                onChange={(e) => setBulkCount((m) => ({ ...m, [cls.id]: e.target.value }))} className={inputCls} />
            </Field>
            <p className="text-sm text-slate-500">Nhập 7 sẽ tạo Nhóm 1 đến Nhóm 7. Trưởng nhóm tự vào chọn nhóm của mình. Bấm lại chỉ tạo phần còn thiếu.</p>
            <div className="form-actions">
              <button type="submit" disabled={busy[`bulk-${cls.id}`]} className={primaryBtnCls}>
                {busy[`bulk-${cls.id}`] ? 'Đang tạo...' : 'Tạo nhóm theo số lượng'}
              </button>
            </div>
          </form>
        )}
        {user.role === 'leader' && detail.groups.length > 0 && (
          <div className="space-y-4 rounded-xl border border-slate-200 p-5 sm:p-6">
            <FeedbackToast feedback={feedback[`group-${cls.id}`]} onClose={() => setFeedback((f) => ({ ...f, [`group-${cls.id}`]: null }))} />
            <h3 className="text-sm font-semibold text-slate-900">Chọn nhóm của bạn</h3>
            <div className="flex flex-wrap gap-3">
              {detail.groups.map((group) => {
                const leader = group.members.find((m) => m.role === 'leader');
                const mine = leader?.id === user.id;
                return (
                  <button key={group.id} type="button"
                    disabled={Boolean(leader) || busy[`group-${cls.id}`]}
                    onClick={() => void handleClaimGroup(cls, group)}
                    className={mine ? primaryBtnCls : 'rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50'}>
                    {group.name}{mine ? ' · Nhóm của bạn' : leader ? ` · Đã có trưởng nhóm (${leader.fullName})` : ''}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {user.role === 'leader' && detail.groups.length === 0 && (
          <form onSubmit={(e) => handleCreateGroup(e, cls)} className="space-y-4 rounded-xl border border-slate-200 p-5 sm:p-6">
            <FeedbackToast feedback={feedback[`group-${cls.id}`]} onClose={() => setFeedback((f) => ({ ...f, [`group-${cls.id}`]: null }))} />
            <Field label="Tên nhóm" htmlFor={`group-name-${cls.id}`}>
              <input id={`group-name-${cls.id}`} type="text" required value={groupName[cls.id] || ''}
                onChange={(e) => setGroupName((m) => ({ ...m, [cls.id]: e.target.value }))} className={inputCls} />
            </Field>
            <div className="form-actions">
              <button type="submit" disabled={busy[`group-${cls.id}`]} className={primaryBtnCls}>
                {busy[`group-${cls.id}`] ? 'Đang tạo...' : 'Tạo nhóm'}
              </button>
            </div>
          </form>
        )}
{user.role === 'lecturer' && detail.groups.length > 0 && <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={detail.groups.every((g)=>selectedIds.includes(g.id))} onChange={(e)=>setSelectedIds(e.target.checked?detail.groups.map((g)=>g.id):[])} /> Chọn tất cả nhóm</label>
          <button type="button" disabled={!selectedIds.length} onClick={() => void deleteMany('/api/groups/delete-many', selectedIds, `${selectedIds.length} nhóm đã chọn`, loadClasses)} className="btn-neutral btn-sm text-red-700 disabled:opacity-50">Xóa đã chọn ({selectedIds.length})</button>
        </div>}
        {detail.groups.length === 0 ? <div className="text-sm text-slate-500">Chưa có nhóm.</div> : detail.groups.map((group) => (
          <div key={group.id} className="rounded-xl border border-slate-200 p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
{user.role === 'lecturer' && <input type="checkbox" aria-label={`Chọn ${group.name}`} checked={selectedIds.includes(group.id)} onChange={(e)=>toggleId(group.id, e.target.checked)} />}
              <h3 className="text-sm font-semibold text-slate-900">{group.name}</h3>
              {user.role === 'lecturer' && <button type="button" onClick={() => void deleteMany('/api/groups/delete-many', [group.id], `nhóm "${group.name}"`, loadClasses)} className="btn-neutral btn-sm text-red-700">Xóa nhóm</button>}
              <span className="text-xs text-slate-500 tabular-nums">
                {group.memberCount || group.members.length} thành viên · Tiến độ {group.progressPercent}% · Đã duyệt {group.approvedPercent}% · Quá hạn {group.overdueCount}
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden" role="progressbar" aria-valuenow={group.progressPercent} aria-valuemin={0} aria-valuemax={100} aria-label={`Tiến độ ${group.name}`}>
              <div className="h-full rounded-full bg-red-600" style={{ width: `${Math.min(100, group.progressPercent)}%` }} />
            </div>
            {group.members.length > 0 && (
              <ul className="divide-y divide-slate-100 text-sm">
                {group.members.map((m) => (
                  <li key={`${m.id}-${m.studentCode}`} className="py-2.5 flex items-center justify-between gap-4">
                    <span className="text-slate-800">{m.fullName || '—'}</span>
                    <span className="text-xs text-slate-500">{m.studentCode || '—'}{m.role ? ` · ${getRoleLabel(m.role)}` : ''}</span>
                  </li>
                ))}
              </ul>
            )}
            {user.role === 'leader' && (
              <form onSubmit={(e) => handleAddMember(e, group)} className="space-y-3">
                <FeedbackToast feedback={feedback[`member-${group.id}`]} onClose={() => setFeedback((f) => ({ ...f, [`member-${group.id}`]: null }))} />
                <StudentCodeNameFields
                  idPrefix={`member-${group.id}`}
                  code={memberCode[group.id] || ''}
                  onCodeChange={(code) => setMemberCode((m) => ({ ...m, [group.id]: code }))}
                  onStudentChange={(student) => setMemberStudent((m) => ({ ...m, [group.id]: student }))}
                  placeholder="Nhập mã sinh viên của thành viên"
                  required
                />
                <div className="form-actions">
                  <button type="submit" disabled={busy[`member-${group.id}`] || !memberStudent[group.id]} className={primaryBtnCls}>
                    {busy[`member-${group.id}`] ? 'Đang thêm...' : 'Thêm thành viên'}
                  </button>
                </div>
              </form>
            )}
          </div>
        ))}
      </div>,
      <button type="button" onClick={() => exportRowsExcel('nhom', headers, rows)} className={excelBtnCls}>Xuất Excel</button>);
  }

  function renderClasses() {
    const totalGroups = classes.reduce((sum, cls) => sum + (details[cls.id]?.groups.length ?? cls.groupCount ?? 0), 0);
    const totalStudents = classes.reduce((sum, cls) => sum + (details[cls.id]?.members.length ?? cls.memberCount ?? 0), 0);
    return (
      <section className={sectionCls}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className={sectionTitleCls}>Lớp học phần</h2>
          <div className="page-actions">
            <button type="button" onClick={() => setClassPopup({ kind: 'classes' })} className={secondaryBtnCls}>
              Xem danh sách lớp
            </button>
            {user.role === 'lecturer' && (
              <button type="button" onClick={() => setShowCreateClass(true)} className={primaryBtnCls}>
                Tạo lớp học phần
              </button>
            )}
          </div>
        </div>
{user.role === 'lecturer' && classes.length > 0 && <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={classes.every((c)=>selectedIds.includes(c.id))} onChange={(e)=>setSelectedIds(e.target.checked?classes.map((c)=>c.id):[])} /> Chọn tất cả lớp</label>
          <button type="button" disabled={!selectedIds.length} onClick={() => void deleteMany('/api/classes/delete-many', selectedIds, `${selectedIds.length} lớp đã chọn`, loadClasses)} className="btn-neutral btn-sm text-red-700 disabled:opacity-50">Xóa đã chọn ({selectedIds.length})</button>
        </div>}
        {(user.role === 'leader' || user.role === 'member') && (
          <form onSubmit={(e) => void handleJoinByCode(e)} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <input
              type="text"
              aria-label="Nhập mã mời lớp hoặc nhóm"
              value={manualInviteCode}
              onChange={(e) => setManualInviteCode(e.target.value)}
              placeholder={user.role === 'leader' ? 'Nhập mã mời lớp hoặc nhóm (hoặc dán link QR)' : 'Nhập mã mời nhóm (hoặc dán link QR)'}
              className={`${inputCls} flex-1 min-w-52`}
            />
            <button type="submit" disabled={busy.joinByCode || !manualInviteCode.trim()} className={primaryBtnCls}>
              {busy.joinByCode ? 'Đang tham gia...' : 'Tham gia bằng mã'}
            </button>
            <div className="w-full">
              <FeedbackToast feedback={feedback.joinByCode} onClose={() => setFeedback((f) => ({ ...f, joinByCode: null }))} />
            </div>
          </form>
        )}
        <FeedbackToast feedback={feedback.class} onClose={() => setFeedback((f) => ({ ...f, class: null }))} />
        <div className="flex flex-wrap gap-x-8 gap-y-2 text-sm text-slate-600 tabular-nums">
          <span><strong className="text-slate-900">{classes.length}</strong> lớp</span>
          <span><strong className="text-slate-900">{totalGroups}</strong> nhóm</span>
          <span><strong className="text-slate-900">{totalStudents}</strong> sinh viên</span>
        </div>
        {classes.length === 0 ? (
          user.role === 'lecturer' ? (
            <EmptyState title="Chưa có lớp học phần" hint="Bấm Tạo lớp học phần, chọn khóa được phân công. Tạo xong bấm vào lớp để nhập số nhóm." />
          ) : (
            <NoGroupState role={user.role} />
          )
        ) : (
          <div className="divide-y divide-slate-100">
            {classes.map((cls) => {
              const detail = details[cls.id];
              return (
                <div key={cls.id} className="py-4 space-y-4">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                  <div className="min-w-0">
{user.role === 'lecturer' && <input type="checkbox" aria-label={`Chọn lớp ${cls.name}`} checked={selectedIds.includes(cls.id)} onChange={(e)=>toggleId(cls.id, e.target.checked)} className="mr-2" />}
                    <button type="button" onClick={() => setClassPopup({ kind: 'groups', classId: cls.id })} className="text-left text-sm font-semibold text-slate-900 truncate hover:text-red-700 hover:underline">{cls.name}</button>
                    <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                      {cls.courseName || '—'}
                      {' · '}{detail?.members.length ?? cls.memberCount ?? 0} sinh viên · {detail?.groups.length ?? cls.groupCount ?? 0} nhóm
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 shrink-0">
                    {user.role === 'lecturer' && (
                      <button type="button" onClick={() => void openClassQr(cls)} className={primaryBtnCls}>
                        QR vào lớp
                      </button>
                    )}
                    <button type="button" onClick={() => setClassPopup({ kind: 'students', classId: cls.id })} className={secondaryBtnCls}>
                      Xem sinh viên
                    </button>
{user.role === 'lecturer' && <button type="button" onClick={() => void deleteMany('/api/classes/delete-many', [cls.id], `lớp "${cls.name}"`, loadClasses)} className="btn-neutral btn-sm text-red-700">Xóa lớp</button>}
                    <button type="button" onClick={() => setClassPopup({ kind: 'groups', classId: cls.id })} className={secondaryBtnCls}>
                      Xem nhóm
                    </button>
                  </div>
                </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    );
  }


  type DetailTable = { title: string; headers: string[]; rows: string[][]; ids?: number[]; deletePath?: string; reload?: () => Promise<void>; label?: string };
  function detailTable(kind: NonNullable<typeof detailPopup>): DetailTable {
    if (kind === 'faculties') return {
      title: 'Danh sách khoa',
      headers: ['Tên khoa', 'Mã khoa'],
      rows: faculties.map((f) => [f.name, f.code || '—']), ids: faculties.map((f) => f.id), deletePath: '/api/faculties/delete-many', reload: loadFaculties, label: 'khoa',
    };
    if (kind === 'courses') return {
      title: 'Danh sách khóa',
      headers: ['Tên khóa', 'Khoa', 'Giảng viên phụ trách'],
      rows: courses.map((c) => [c.name, c.facultyName || '—',
        c.lecturers?.length ? c.lecturers.map((l) => `${l.fullName} (${l.email})`).join('; ') : 'Chưa có']), ids: courses.map((c) => c.id), deletePath: '/api/courses/delete-many', reload: loadCourses, label: 'khóa',
    };
    if (kind === 'assignments') return {
      title: 'Giảng viên phụ trách theo khóa',
      headers: ['Khóa', 'Khoa', 'Giảng viên phụ trách', 'Gmail'],
      rows: courses.flatMap((c) => c.lecturers?.length
        ? c.lecturers.map((l) => [c.name, c.facultyName || '—', l.fullName, l.email])
        : [[c.name, c.facultyName || '—', 'Chưa phân công', '—']]),
    };
    return {
      title: accountFilter === 'lecturer' ? 'Danh sách giảng viên' : 'Danh sách sinh viên',
      headers: ['Họ và tên', 'Gmail', 'Mã sinh viên', 'Vai trò'],
      rows: accounts.map((a) => [a.fullName || '—', a.email || '—', a.studentCode || '—', a.role ? getRoleLabel(a.role) : '—']), ids: accounts.map((a) => a.id), deletePath: '/api/admin/accounts/delete-many', reload: () => loadAccounts(accountFilter), label: 'tài khoản',
    };
  }
  function exportDetailExcel(kind: NonNullable<typeof detailPopup>) {
    const table = detailTable(kind);
    const ws = XLSX.utils.aoa_to_sheet([table.headers, ...table.rows]);
    ws['!cols'] = table.headers.map(() => ({ wch: 28 }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Danh sach');
    XLSX.writeFile(wb, `datahub-${kind}-${new Date().toISOString().slice(0, 10)}.xlsx`);
  }
  function exportDetailPdf(kind: NonNullable<typeof detailPopup>) {
    const table = detailTable(kind);
    const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const win = window.open('', '_blank');
    if (!win) return;
    win.document.write(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${esc(table.title)}</title>
      <style>body{font-family:Arial,sans-serif;padding:24px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #cbd5e1;padding:8px;text-align:left;font-size:13px}th{background:#f1f5f9}</style></head>
      <body><h1>${esc(table.title)}</h1><table><thead><tr>${table.headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
      <tbody>${table.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`);
    win.document.close();
    win.focus();
    win.print();
  }
  function renderDetailPopup() {
    if (!detailPopup) return null;
    const table = detailTable(detailPopup);
    return (
      <Modal
        open
        title={`${table.title} (${table.rows.length})`}
        onClose={() => setDetailPopup(null)}
        footer={
          <>
            <button type="button" onClick={() => exportDetailExcel(detailPopup)} className={excelBtnCls}>Xuất Excel</button>
            <button type="button" onClick={() => exportDetailPdf(detailPopup)} className={pdfBtnCls}>Xuất PDF</button>
          </>
        }
      >
        <div className="space-y-6">
            {detailPopup === 'accounts' && (
              <div className="flex flex-wrap items-end gap-4">
                <div className="min-w-56">
                  <Field label="Tài khoản" htmlFor="popup-account-filter">
                    <select id="popup-account-filter" value={accountFilter}
                      onChange={(e) => handleAccountFilter(e.target.value as 'lecturer' | 'member')} className={inputCls}>
                      <option value="lecturer">Giảng viên</option>
                      <option value="member">Sinh viên</option>
                    </select>
                  </Field>
                </div>
                <div className="min-w-48">
                  <Field label="Khóa" htmlFor="popup-export-course">
                    <select id="popup-export-course" value={exportCourseId}
                      onChange={(e) => setExportCourseId(e.target.value)} className={inputCls}>
                      <option value="">Tất cả khóa</option>
                      {courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </Field>
                </div>
                <button type="button" onClick={handleExportAccounts} disabled={busy.exportAccounts} className={excelBtnCls}>
                  {busy.exportAccounts ? 'Đang xuất...' : 'Xuất Excel'}
                </button>
              </div>
            )}
            <FeedbackToast feedback={feedback.exportAccounts} onClose={() => setFeedback((f) => ({ ...f, exportAccounts: null }))} />
            <FeedbackToast feedback={feedback.accounts} onClose={() => setFeedback((f) => ({ ...f, accounts: null }))} />
            {table.deletePath && table.ids && table.rows.length > 0 && (
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={table.ids.every((id)=>selectedIds.includes(id))} onChange={(e)=>setSelectedIds(e.target.checked?table.ids!:[])} /> Chọn tất cả</label>
                <button type="button" disabled={!selectedIds.length} onClick={() => void deleteMany(table.deletePath!, selectedIds, `${selectedIds.length} ${table.label} đã chọn`, table.reload!)} className="btn-neutral btn-sm text-red-700 disabled:opacity-50">Xóa đã chọn ({selectedIds.length})</button>
              </div>
            )}
            {table.rows.length === 0 ? (
              <div className="text-sm text-slate-500">Chưa có dữ liệu.</div>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="data-table border-collapse">
                  <thead><tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    {table.deletePath && <th className="py-3.5 px-5">Chọn</th>}
                    {table.headers.map((h) => <th key={h} className="py-3.5 px-5">{h}</th>)}
                    {table.deletePath && <th className="py-3.5 px-5">Xóa</th>}
                  </tr></thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {table.rows.map((row, i) => (
                      <tr key={i}>
                        {table.deletePath && table.ids && <td className="py-3.5 px-5"><input type="checkbox" aria-label={`Chọn ${row[0]}`} checked={selectedIds.includes(table.ids[i])} onChange={(e)=>toggleId(table.ids![i], e.target.checked)} /></td>}
                        {row.map((cell, j) => <td key={j} className="py-3.5 px-5">{cell}</td>)}
                        {table.deletePath && table.ids && <td className="py-3.5 px-5"><button type="button" onClick={() => void deleteMany(table.deletePath!, [table.ids![i]], `${table.label} "${row[0]}"`, table.reload!)} className="btn-neutral btn-sm text-red-700">Xóa</button></td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {(detailPopup === 'courses' || detailPopup === 'assignments') && courses.length > 0 && (
              <div className="space-y-4">
                <h3 className={sectionTitleCls}>Phân công giảng viên</h3>
                {courses.map((course) => (
                  <form key={course.id} onSubmit={(e) => handleAssignLecturer(e, course)} className="space-y-4 rounded-xl border border-slate-200 p-5 sm:p-6">
                    <div className="text-sm font-semibold text-slate-900">{course.name}</div>
                    <FeedbackToast feedback={feedback[`assign-${course.id}`]} onClose={() => setFeedback((f) => ({ ...f, [`assign-${course.id}`]: null }))} />
                    <Field label="Gmail giảng viên" htmlFor={`popup-assign-email-${course.id}`}>
                      <input id={`popup-assign-email-${course.id}`} type="email" required
                        value={assignEmail[course.id] || ''}
                        onChange={(e) => setAssignEmail((m) => ({ ...m, [course.id]: e.target.value }))}
                        className={inputCls} />
                    </Field>
                    <div className="form-actions">
                      <button type="submit" disabled={busy[`assign-${course.id}`]} className={primaryBtnCls}>
                        {busy[`assign-${course.id}`] ? 'Đang phân công...' : 'Phân công'}
                      </button>
                    </div>
                  </form>
                ))}
              </div>
            )}
        </div>
      </Modal>
    );
  }

  const importErrorCount = Array.isArray(importResult?.errors)
    ? importResult.errors.length
    : typeof importResult?.errors === 'number'
      ? importResult.errors
      : 0;
  const importErrorList = Array.isArray(importResult?.errors)
    ? importResult.errors.map((item) =>
        typeof item === 'string' ? item : JSON.stringify(item),
      )
    : [];

  return (
    <div className="space-y-8">
      <h1 className="font-display text-xl font-bold text-slate-900">
        {user.role === 'admin' ? 'Phân cấp' : user.role === 'lecturer' ? 'Lớp học phần' : 'Lớp & nhóm'}
      </h1>

      {loadError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {loadError}
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
          Đang tải...
        </div>
      ) : user.role === 'admin' ? (
        <>
          {/* Khoa */}
          <section className={sectionCls}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className={sectionTitleCls}>Khoa</h2>
              <button type="button" onClick={() => setShowCreateFaculty(true)} className={primaryBtnCls}>Tạo khoa</button>
            </div>
            {showCreateFaculty && formPopup('Tạo khoa', () => setShowCreateFaculty(false), (
            <form id="create-faculty-form" onSubmit={handleCreateFaculty} className="space-y-4">
              <FeedbackToast feedback={feedback.faculty} onClose={() => setFeedback((f) => ({ ...f, faculty: null }))} />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Field label="Tên khoa" htmlFor="faculty-name">
                  <input
                    id="faculty-name"
                    type="text"
                    required
                    value={facultyName}
                    onChange={(e) => setFacultyName(e.target.value)}
                    className={inputCls}
                  />
                </Field>
                <Field label="Mã khoa" htmlFor="faculty-code">
                  <input
                    id="faculty-code"
                    type="text"
                    placeholder="Không bắt buộc"
                    value={facultyCode}
                    onChange={(e) => setFacultyCode(e.target.value)}
                    className={inputCls}
                  />
                </Field>
              </div>
            </form>
            ), (<>
              <button type="button" onClick={() => setShowCreateFaculty(false)} className={neutralBtnCls}>Hủy</button>
              <button type="submit" form="create-faculty-form" disabled={busy.faculty} className={primaryBtnCls}>
                {busy.faculty ? 'Đang tạo...' : 'Tạo khoa'}
              </button>
            </>))}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm text-slate-600">{faculties.length} khoa</span>
              <button type="button" onClick={() => setDetailPopup('faculties')} className={secondaryBtnCls}>Xem danh sách khoa</button>
            </div>
          </section>

          {/* Khóa + phân công giảng viên */}
          <section className={sectionCls}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className={sectionTitleCls}>Khóa</h2>
              <button type="button" onClick={() => setShowCreateCourse(true)} className={primaryBtnCls}>Tạo khóa</button>
            </div>
            {showCreateCourse && formPopup('Tạo khóa', () => setShowCreateCourse(false), (
            <form id="create-course-form" onSubmit={handleCreateCourse} className="space-y-4">
              <FeedbackToast feedback={feedback.course} onClose={() => setFeedback((f) => ({ ...f, course: null }))} />
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <Field label="Tên khóa" htmlFor="course-name">
                  <input
                    id="course-name"
                    type="text"
                    required
                    value={courseName}
                    onChange={(e) => setCourseName(e.target.value)}
                    placeholder="K11"
                    className={inputCls}
                  />
                </Field>
                <Field label="Khoa" htmlFor="course-faculty">
                  <select
                    id="course-faculty"
                    required
                    value={courseFacultyId}
                    onChange={(e) => setCourseFacultyId(e.target.value)}
                    className={inputCls}
                  >
                    <option value="">Chọn khoa</option>
                    {faculties.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            </form>
            ), (<>
              <button type="button" onClick={() => setShowCreateCourse(false)} className={neutralBtnCls}>Hủy</button>
              <button type="submit" form="create-course-form" disabled={busy.course} className={primaryBtnCls}>
                {busy.course ? 'Đang tạo...' : 'Tạo khóa'}
              </button>
            </>))}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm text-slate-600">{courses.length} khóa</span>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => setDetailPopup('courses')} className={secondaryBtnCls}>Xem danh sách khóa</button>
                <button type="button" onClick={() => setDetailPopup('assignments')} className={secondaryBtnCls}>Xem giảng viên phụ trách</button>
              </div>
            </div>
          </section>

          {/* Tài khoản từng người */}
          <section className={sectionCls}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className={sectionTitleCls}>Tài khoản</h2>
              <button
                type="button"
                onClick={() => setShowCreateAccount(true)}
                className={primaryBtnCls}
              >
                Tạo tài khoản
              </button>
            </div>
            {showCreateAccount && formPopup('Tạo tài khoản', () => setShowCreateAccount(false), (
            <form id="create-account-form" onSubmit={handleCreateAccount} className="space-y-4">
              <FeedbackToast feedback={feedback.account} onClose={() => setFeedback((f) => ({ ...f, account: null }))} />
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <Field label="Vai trò" htmlFor="account-role">
                  <select
                    id="account-role"
                    value={accountRole}
                    onChange={(e) => setAccountRole(e.target.value as 'lecturer' | 'member')}
                    className={inputCls}
                  >
                    <option value="lecturer">Giảng viên</option>
                    <option value="member">Sinh viên</option>
                  </select>
                </Field>
                <Field label="Họ và tên" htmlFor="account-name">
                  <input
                    id="account-name"
                    type="text"
                    required
                    value={accountName}
                    onChange={(e) => setAccountName(e.target.value)}
                    className={inputCls}
                  />
                </Field>
                <Field
                  label="Gmail"
                  htmlFor="account-email"
                >
                  <input
                    id="account-email"
                    type="email"
                    required={accountRole === 'lecturer'}
                    placeholder={accountRole === 'lecturer' ? '' : 'Không bắt buộc'}
                    value={accountEmail}
                    onChange={(e) => setAccountEmail(e.target.value)}
                    className={inputCls}
                  />
                </Field>
                {accountRole === 'member' && (
                  <Field label="Mã sinh viên" htmlFor="account-student-code">
                    <input
                      id="account-student-code"
                      type="text"
                      required
                      value={accountStudentCode}
                      onChange={(e) => setAccountStudentCode(e.target.value)}
                      className={inputCls}
                    />
                  </Field>
                )}
                <Field label="Mật khẩu" htmlFor="account-password">
                  <input
                    id="account-password"
                    type="password"
                    placeholder="Admin tự đặt mật khẩu ban đầu"
                    required
                    value={accountPassword}
                    onChange={(e) => setAccountPassword(e.target.value)}
                    autoComplete="new-password"
                    className={inputCls}
                  />
                </Field>
              </div>
            </form>
            ), (<>
              <button type="button" onClick={() => setShowCreateAccount(false)} className={neutralBtnCls}>Hủy</button>
              <button type="submit" form="create-account-form" disabled={busy.account || Boolean(accountExisting)} className={primaryBtnCls}>
                {busy.account ? 'Đang tạo...' : 'Tạo tài khoản'}
              </button>
            </>))}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm text-slate-600">{accounts.length} tài khoản {accountFilter === 'lecturer' ? 'giảng viên' : 'sinh viên'}</span>
              <button type="button" onClick={() => setDetailPopup('accounts')} className={secondaryBtnCls}>Xem danh sách tài khoản</button>
            </div>
          </section>

          {/* Nhập Excel */}
          <section className={sectionCls}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className={sectionTitleCls}>Nhập từ Excel</h2>
              <button
                type="button"
                onClick={() => setShowImport(true)}
                className={primaryBtnCls}
              >
                Nhập từ Excel
              </button>
            </div>
            {showImport && formPopup('Nhập từ Excel', () => setShowImport(false), (
            <>
            <form id="import-preview-form" onSubmit={handleImportPreview} className="space-y-4">
              <FeedbackToast feedback={feedback.import} onClose={() => setFeedback((f) => ({ ...f, import: null }))} />
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <Field label="Vai trò" htmlFor="import-role">
                  <select
                    id="import-role"
                    value={importRole}
                    onChange={(e) => {
                      setImportRole(e.target.value as 'lecturer' | 'member');
                      setPreview(null);
                      setImportResult(null);
                    }}
                    className={inputCls}
                  >
                    <option value="lecturer">Giảng viên</option>
                    <option value="member">Sinh viên</option>
                  </select>
                </Field>
                <Field label="Tệp Excel" htmlFor="import-file">
                  <input
                    id="import-file"
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    required
                    onChange={(e) => {
                      setImportFile(e.target.files?.[0] || null);
                      setPreview(null);
                      setImportResult(null);
                    }}
                    className={inputCls}
                  />
                </Field>
              </div>
            </form>

            {preview && (
              <div className="space-y-4">
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="data-table border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                        <th className="py-3.5 px-5">Dòng</th>
                        <th className="py-3.5 px-5">Họ và tên</th>
                        <th className="py-3.5 px-5">Gmail</th>
                        <th className="py-3.5 px-5">Mã sinh viên</th>
                        <th className="py-3.5 px-5">Trạng thái</th>
                        <th className="py-3.5 px-5">Lỗi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {preview.rows.map((row) => (
                        <tr key={row.row}>
                          <td className="py-2.5 px-4 tabular-nums">{row.row}</td>
                          <td className="py-3.5 px-5">{row.fullName || '—'}</td>
                          <td className="py-3.5 px-5">{row.email || '—'}</td>
                          <td className="py-3.5 px-5">{row.studentCode || '—'}</td>
                          <td className="py-2.5 px-4 font-medium">{row.status}</td>
                          <td className="py-2.5 px-4 text-red-700">
                            {row.errors && row.errors.length > 0 ? row.errors.join('; ') : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <FeedbackToast feedback={feedback.importConfirm} onClose={() => setFeedback((f) => ({ ...f, importConfirm: null }))} />
              </div>
            )}

            {importResult && (
              <div className="space-y-2">
                <div
                  role="status"
                  className="rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm text-slate-900"
                >
                  Đã tạo: {importResult.created} · Bỏ qua: {importResult.skipped} · Lỗi:{' '}
                  {importErrorCount}
                </div>
                {importErrorList.length > 0 && (
                  <ul className="list-disc pl-5 text-sm text-red-700 space-y-1">
                    {importErrorList.map((item, index) => (
                      <li key={index}>{item}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            </>
            ), (<>
              <button type="button" onClick={() => setShowImport(false)} className={neutralBtnCls}>Hủy</button>
              <button type="submit" form="import-preview-form" disabled={busy.import} className={primaryBtnCls}>
                {busy.import ? 'Đang kiểm tra...' : 'Xem trước'}
              </button>
              {preview && (
                <button
                  type="button"
                  onClick={handleImportConfirm}
                  disabled={busy.importConfirm || preview.rows.length === 0}
                  className={primaryBtnCls}
                >
                  {busy.importConfirm ? 'Đang tạo...' : 'Xác nhận tạo tài khoản'}
                </button>
              )}
            </>))}
          </section>
        </>
      ) : user.role === 'lecturer' ? (
        <>
            {showCreateClass && formPopup('Tạo lớp học phần', () => setShowCreateClass(false), (
            <form id="create-class-form" onSubmit={handleCreateClass} className="space-y-4">
              <FeedbackToast feedback={feedback.class} onClose={() => setFeedback((f) => ({ ...f, class: null }))} />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Field label="Tên lớp" htmlFor="class-name">
                  <input
                    id="class-name"
                    type="text"
                    required
                    value={className}
                    onChange={(e) => setClassName(e.target.value)}
                    className={inputCls}
                  />
                </Field>
                <Field label="Khóa" htmlFor="class-course">
                  <select
                    id="class-course"
                    required
                    value={classCourseId}
                    onChange={(e) => setClassCourseId(e.target.value)}
                    className={inputCls}
                  >
                    <option value="">Chọn khóa</option>
                    {courses.map((course) => (
                      <option key={course.id} value={course.id}>
                        {[course.name, course.facultyName].filter(Boolean).join(' · ')}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            </form>
            ), (<>
              <button type="button" onClick={() => setShowCreateClass(false)} className={neutralBtnCls}>Hủy</button>
              <button type="submit" form="create-class-form" disabled={busy.class} className={primaryBtnCls}>
                {busy.class ? 'Đang tạo...' : 'Tạo lớp học phần'}
              </button>
            </>))}
          {renderClasses()}
        </>
      ) : (
        renderClasses()
      )}
      {qrClass && formPopup(`QR vào lớp · ${qrClass.name}`, () => setQrClass(null), (
        <div className="mx-auto w-full max-w-xl space-y-6">
          <FeedbackToast feedback={feedback[`qr-${qrClass.id}`]} onClose={() => setFeedback((f) => ({ ...f, [`qr-${qrClass.id}`]: null }))} />
          <FeedbackToast feedback={feedback[`leader-manual-${qrClass.id}`]} onClose={() => setFeedback((f) => ({ ...f, [`leader-manual-${qrClass.id}`]: null }))} />
          <p className="text-center text-sm text-slate-600">
            Trưởng nhóm quét mã, đăng nhập bằng mã sinh viên rồi xác nhận tham gia lớp.
            Sinh viên thường không vào lớp bằng QR này được. Tạo QR mới sẽ làm QR cũ hết hiệu lực.
          </p>
          {qrImg ? (
            <div className="flex flex-col items-center space-y-4 text-center">
              <img src={qrImg} alt={`Mã QR vào lớp ${qrClass.name}`} className="h-72 w-72 rounded-xl border border-slate-200" />
              {qrCodeValue && (
                <div className="w-full rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm">
                  <span className="text-slate-500">Mã mời: </span>
                  <span className="font-mono font-semibold text-slate-900 select-all">{qrCodeValue}</span>
                </div>
              )}
              <div className="w-full break-all text-center text-xs text-slate-600 font-mono">{qrLink}</div>
              <LocalhostWarning action="dùng" />
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  className={secondaryBtnCls}
                  onClick={() => {
                    void copyText(qrLink).then((ok) => {
                      setFeedback((f) => ({
                        ...f,
                        [`qr-${qrClass.id}`]: ok
                          ? { type: 'ok', text: 'Đã sao chép link mời vào lớp.' }
                          : { type: 'err', text: 'Không sao chép tự động được, hãy chọn link để sao chép tay.' },
                      }));
                    });
                  }}
                >
                  Sao chép link
                </button>
                {qrCodeValue && (
                  <button
                    type="button"
                    className={neutralBtnCls}
                    onClick={() => {
                      void copyText(qrCodeValue).then((ok) => {
                        setFeedback((f) => ({
                          ...f,
                          [`qr-${qrClass.id}`]: ok
                            ? { type: 'ok', text: 'Đã sao chép mã mời.' }
                            : { type: 'err', text: 'Không sao chép được mã mời.' },
                        }));
                      });
                    }}
                  >
                    Sao chép mã
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="text-center text-sm text-slate-500">
              {busy[`qr-${qrClass.id}`] ? 'Đang tạo mã QR...' : 'Chưa có mã QR cho lớp này.'}
            </div>
          )}
          <div className="border-t border-slate-200 pt-6">
            <h3 className="mb-4 text-center text-sm font-semibold text-slate-900">Thêm trưởng nhóm thủ công</h3>
            <form id="add-leader-manual-form" onSubmit={(e) => void handleAddLeaderManual(e, qrClass)} className="space-y-4">
              <StudentCodeNameFields
                idPrefix="manual-leader"
                code={manualLeaderCode}
                onCodeChange={setManualLeaderCode}
                onStudentChange={setManualLeaderStudent}
                placeholder="Nhập mã sinh viên của trưởng nhóm"
                required
                className="grid grid-cols-1 gap-4"
              />
            </form>
          </div>
        </div>
      ), (<>
        <button type="button" onClick={() => setQrClass(null)} className={neutralBtnCls}>Hủy</button>
        <button type="button" disabled={busy[`qr-${qrClass.id}`]} onClick={() => handleCreateQr(qrClass)} className={secondaryBtnCls}>
          {busy[`qr-${qrClass.id}`] ? 'Đang tạo...' : qrImg ? 'Tạo QR mới' : 'Tạo QR'}
        </button>
        <button
          type="submit"
          form="add-leader-manual-form"
          disabled={busy[`leader-manual-${qrClass.id}`] || !manualLeaderStudent}
          className={primaryBtnCls}
        >
          {busy[`leader-manual-${qrClass.id}`] ? 'Đang thêm...' : 'Thêm trưởng nhóm'}
        </button>
      </>))}
      {renderDetailPopup()}
      {renderClassPopup()}
      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Xác nhận xóa"
        message={
          pendingDelete
            ? `Xóa ${pendingDelete.label}? Hành động này không hoàn tác được. Nếu còn dữ liệu liên quan, hệ thống sẽ chặn và báo lý do.`
            : ''
        }
        confirmLabel="Xác nhận xóa"
        busy={deleteBusy}
        onConfirm={() => { void executeDeleteMany(); }}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
