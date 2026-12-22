import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Download, FolderPlus, QrCode, Trash2, UploadCloud, UserPlus } from 'lucide-react';
import QRCode from 'qrcode';
import { apiRequest, downloadVersionFile, uploadFilesWithProgress } from '../api/client.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { FeedbackToast } from './FeedbackToast.tsx';
import { LocalhostWarning } from './LocalhostWarning.tsx';
import { Modal } from './Modal.tsx';
import { NoGroupState } from './EmptyState.tsx';
import { copyText } from '../utils/clipboard.ts';
import { useDataChanged } from '../utils/realtime.ts';
import type { FileAsset, Group, Project, User } from '../types.ts';
import { formatDueDate, formatVietnamDateTime, getRoleLabel } from '../utils/hubLogic.ts';
import { StudentCodeNameFields, type LookedUpStudent } from './StudentLookup.tsx';
import { FileTypeIcon } from './FileTypeIcon.tsx';
import { Avatar } from './Avatar.tsx';

interface AvailableGroup {
  id: number;
  name: string;
  classId: number;
  className: string;
  leaderName: string | null;
  isMine: boolean;
  memberCount: number;
}

interface ProjectsViewProps {
  user: User;
  onSelectProjectTasks: (projectId: number) => void;
}

export function ProjectsView({ user, onSelectProjectTasks }: ProjectsViewProps) {
  const [groups, setGroups] = useState<Group[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [memberPopupGroupId, setMemberPopupGroupId] = useState<number | null>(null);
  const [inviteGroup, setInviteGroup] = useState<Group | null>(null);
  const [inviteCodeValue, setInviteCodeValue] = useState('');
  const [inviteQr, setInviteQr] = useState('');
  const [inviteLink, setInviteLink] = useState('');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [manualJoinCode, setManualJoinCode] = useState('');
  const [joiningByCode, setJoiningByCode] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<{
    kind: 'entities' | 'files';
    path?: string;
    ids: number[];
    label: string;
    onDone: () => void;
  } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [manualStudent, setManualStudent] = useState<LookedUpStudent | null>(null);
  const [files, setFiles] = useState<FileAsset[]>([]);
  const [shareProjectId, setShareProjectId] = useState<number>(0);
  const [shareFiles, setShareFiles] = useState<File[]>([]);
  const [sharing, setSharing] = useState(false);
  const [availableGroups, setAvailableGroups] = useState<AvailableGroup[]>([]);
  const [claimingId, setClaimingId] = useState<number | null>(null);
  const [selectedProjects, setSelectedProjects] = useState<number[]>([]);
  const [selectedGroups, setSelectedGroups] = useState<number[]>([]);
  const [selectedFiles, setSelectedFiles] = useState<Set<number>>(new Set());
  const [deletingFiles, setDeletingFiles] = useState(false);
  const selectAllFilesRef = useRef<HTMLInputElement>(null);

  // Create Project form
  const [showProjectForm, setShowProjectForm] = useState(false);
  const [projGroupId, setProjGroupId] = useState<number>(0);
  const [projName, setProjName] = useState('');
  const [projDesc, setProjDesc] = useState('');
  const [projDue, setProjDue] = useState('2027-01-15T23:59');

  const canManage = user.role === 'leader';

  async function loadAll() {
    try {
      const [gRes, pRes] = await Promise.all([
        apiRequest<{ groups: Group[] }>('/api/groups'),
        apiRequest<{ projects: Project[] }>('/api/projects'),
      ]);
      setGroups(gRes.groups);
      setProjects(pRes.projects);
      try {
        const fRes = await apiRequest<{ files: FileAsset[] }>('/api/files');
        setFiles(fRes.files);
        setSelectedFiles((prev) => new Set([...prev].filter((id) => fRes.files.some((f) => Number(f.id) === id && f.can_delete))));
      } catch { setFiles([]); }
      if (pRes.projects.length > 0 && shareProjectId === 0) setShareProjectId(pRes.projects[0].id);
      if (user.role === 'leader') {
        try {
          const aRes = await apiRequest<{ groups: AvailableGroup[] }>('/api/my/available-groups');
          setAvailableGroups(aRes.groups);
        } catch { setAvailableGroups([]); }
      }
      if (gRes.groups.length > 0 && projGroupId === 0) {
        setProjGroupId(gRes.groups[0].id);
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Không tải được dự án.',
      });
    } finally {
      setLoading(false);
    }
  }

  useDataChanged(() => { void loadAll().catch(() => undefined); });


  function deleteMany(path: string, ids: number[], label: string, clear: () => void) {
    if (!ids.length) return;
    setPendingDelete({ kind: 'entities', path, ids, label, onDone: clear });
  }

  async function handleClaimGroup(group: AvailableGroup) {
    setClaimingId(group.id);
    setFeedback(null);
    try {
      await apiRequest(`/api/groups/${group.id}/claim`, { method: 'POST', body: JSON.stringify({}) });
      setFeedback({ type: 'ok', text: `Bạn là trưởng nhóm của ${group.name}.` });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Không chọn được nhóm.' });
      await loadAll();
    } finally {
      setClaimingId(null);
    }
  }

  async function renderGroupInviteCode(code: string) {
    const link = `${window.location.origin}/?joinGroup=${encodeURIComponent(code)}`;
    setInviteCodeValue(code);
    setInviteLink(link);
    setInviteQr(await QRCode.toDataURL(link, { width: 280, margin: 2 }));
  }

  async function regenerateInvite(group: Group, initial = false) {
    setInviteBusy(true);
    try {
      const res = await apiRequest<{ inviteCode: string; joinPath: string }>(
        `/api/groups/${group.id}/invite-qr`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      setGroups((prev) => prev.map((g) => (g.id === group.id ? { ...g, invite_code: res.inviteCode } : g)));
      setInviteGroup((prev) => (prev && prev.id === group.id ? { ...prev, invite_code: res.inviteCode } : prev));
      await renderGroupInviteCode(res.inviteCode);
      if (!initial) {
        setFeedback({ type: 'ok', text: 'Đã tạo QR mới. QR cũ không còn hiệu lực.' });
      }
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Không tạo được QR mời vào nhóm.' });
    } finally {
      setInviteBusy(false);
    }
  }

  async function openInvite(group: Group) {
    setInviteGroup(group);
    setManualCode('');
    setManualStudent(null);
    setFeedback(null);
    if (group.invite_code) {
      setInviteQr('');
      setInviteLink('');
      setInviteCodeValue(group.invite_code);
      try {
        await renderGroupInviteCode(group.invite_code);
      } catch {
        setFeedback({ type: 'err', text: 'Không tạo được hình ảnh QR.' });
      }
      return;
    }
    setInviteQr('');
    setInviteLink('');
    setInviteCodeValue('');
    await regenerateInvite(group, true);
  }

  async function handleJoinGroupByCode(e: FormEvent) {
    e.preventDefault();
    const raw = manualJoinCode.trim();
    if (!raw || joiningByCode) return;
    const code = raw.includes('joinGroup=') ? raw.split('joinGroup=')[1].split('&')[0] : raw;
    setJoiningByCode(true);
    setFeedback(null);
    try {
      await apiRequest(`/api/groups/join/${encodeURIComponent(code)}`, { method: 'POST', body: JSON.stringify({}) });
      setManualJoinCode('');
      setFeedback({ type: 'ok', text: 'Đã tham gia nhóm.' });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Mã mời nhóm không hợp lệ.' });
    } finally {
      setJoiningByCode(false);
    }
  }

  async function handleManualAdd() {
    if (!inviteGroup || !manualStudent) return;
    try {
      await apiRequest(`/api/groups/${inviteGroup.id}/members`, {
        method: 'POST',
        body: JSON.stringify({ studentCode: manualCode.trim(), groupRole: 'member' }),
      });
      setFeedback({ type: 'ok', text: `Đã thêm ${manualStudent.fullName} vào ${inviteGroup.name}.` });
      setManualCode(''); setManualStudent(null);
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Không thêm được thành viên.' });
    }
  }

  const deletableFiles = files.filter((f) => f.can_delete);
  const allFilesSelected = deletableFiles.length > 0 && deletableFiles.every((f) => selectedFiles.has(Number(f.id)));
  const someFilesSelected = deletableFiles.some((f) => selectedFiles.has(Number(f.id)));

  useEffect(() => {
    if (selectAllFilesRef.current) selectAllFilesRef.current.indeterminate = someFilesSelected && !allFilesSelected;
  }, [someFilesSelected, allFilesSelected]);

  function toggleSelectFile(id: number, checked: boolean) {
    const fileId = Number(id);
    setSelectedFiles((prev) => {
      const next = new Set(prev);
      if (checked) next.add(fileId); else next.delete(fileId);
      return next;
    });
  }

  function handleDeleteFiles(ids: number[], label: string) {
    if (ids.length === 0) return;
    setPendingDelete({
      kind: 'files',
      ids,
      label,
      onDone: () => setSelectedFiles(new Set()),
    });
  }

  async function executePendingDelete() {
    if (!pendingDelete) return;
    setDeleteBusy(true);
    if (pendingDelete.kind === 'files') {
      setDeletingFiles(true);
      try {
        const res = pendingDelete.ids.length === 1
          ? await apiRequest<{ deleted: number[] }>(`/api/files/${pendingDelete.ids[0]}`, { method: 'DELETE' })
          : await apiRequest<{ deleted: number[]; denied: number[] }>('/api/files/delete-many', { method: 'POST', body: JSON.stringify({ ids: pendingDelete.ids }) });
        pendingDelete.onDone();
        setFeedback({ type: 'ok', text: `Đã xóa ${res.deleted.length} tài liệu.` });
        setPendingDelete(null);
        await loadAll();
      } catch (err) {
        setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Không xóa được tài liệu.' });
      } finally {
        setDeletingFiles(false);
        setDeleteBusy(false);
      }
      return;
    }
    try {
      const res = await apiRequest<{ deleted: number; errors: string[] }>(pendingDelete.path!, {
        method: 'POST',
        body: JSON.stringify({ ids: pendingDelete.ids }),
      });
      pendingDelete.onDone();
      setFeedback(res.errors?.length ? { type: 'err', text: res.errors.join(' ') } : { type: 'ok', text: `Đã xóa ${res.deleted} mục.` });
      setPendingDelete(null);
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Không xóa được.' });
    } finally {
      setDeleteBusy(false);
    }
  }

  async function handleShareUpload(e: FormEvent) {
    e.preventDefault();
    if (!shareProjectId || shareFiles.length === 0) return;
    setSharing(true); setFeedback(null);
    try {
      const formData = new FormData();
      formData.append('projectId', String(shareProjectId));
      formData.append('workSummary', `Chia sẻ tài liệu: ${shareFiles.map((f) => f.name).join(', ')}`);
      formData.append('updateNotes', '');
      formData.append('taskStatus', '');
      for (const f of shareFiles) formData.append('files', f);
      await uploadFilesWithProgress(formData, () => undefined);
      setShareFiles([]);
      setFeedback({ type: 'ok', text: 'Đã gửi file cho cả nhóm.' });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Tải file lên thất bại.' });
    } finally { setSharing(false); }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleCreateProject(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiRequest('/api/projects', {
        method: 'POST',
        body: JSON.stringify({
          groupId: projGroupId,
          name: projName,
          description: projDesc,
          dueDate: projDue.length === 16 ? `${projDue}:00+07:00` : projDue,
        }),
      });
      setProjName('');
      setProjDesc('');
      setShowProjectForm(false);
      setFeedback({ type: 'ok', text: 'Đã tạo dự án.' });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Lỗi tạo dự án.' });
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">Dự án nhóm</h1>
        </div>

        {canManage && groups.length > 0 && (
          <div className="page-actions shrink-0">
            <button
              type="button"
              onClick={() => setShowProjectForm(true)}
              className="btn-primary"
            >
              <FolderPlus className="w-4 h-4" />
              <span>Tạo dự án</span>
            </button>
          </div>
        )}
      </div>

      <FeedbackToast feedback={feedback} onClose={() => setFeedback(null)} />

      {/* Create Project Form */}
      <Modal
        open={Boolean(showProjectForm && canManage)}
        title="Tạo dự án"
        onClose={() => setShowProjectForm(false)}
        footer={
          <>
            <button type="button" onClick={() => setShowProjectForm(false)} className="btn-neutral">Hủy</button>
            <button type="submit" form="create-project-form" className="btn-primary">Tạo dự án</button>
          </>
        }
      >
        <form id="create-project-form" onSubmit={handleCreateProject} className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="prj-group" className="block text-sm font-medium text-slate-700 mb-1">
                Nhóm
              </label>
              <select
                id="prj-group"
                value={projGroupId}
                onChange={(e) => setProjGroupId(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-red-600 focus:outline-none"
              >
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="prj-name" className="block text-sm font-medium text-slate-700 mb-1">
                Tên dự án
              </label>
              <input
                id="prj-name"
                type="text"
                required
                value={projName}
                onChange={(e) => setProjName(e.target.value)}
                placeholder="Ứng dụng Web Quản lý Chi tiêu"
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-red-600 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="prj-due" className="block text-sm font-medium text-slate-700 mb-1">
                Hạn (giờ Hà Nội)
              </label>
              <input
                id="prj-due"
                type="datetime-local"
                value={projDue}
                onChange={(e) => setProjDue(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-red-600 focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label htmlFor="prj-desc" className="block text-sm font-medium text-slate-700 mb-1">
              Mô tả
            </label>
            <textarea
              id="prj-desc"
              rows={2}
              value={projDesc}
              onChange={(e) => setProjDesc(e.target.value)}
              placeholder="Mô tả mục tiêu, sản phẩm cần nộp..."
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-red-600 focus:outline-none"
            />
          </div>
        </form>
      </Modal>

      {!loading && groups.length === 0 && user.role === 'leader' && availableGroups.length > 0 ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 space-y-5">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">Chọn nhóm của bạn</h2>
            <p className="mt-1 text-sm text-slate-500">Giảng viên đã tạo sẵn các nhóm. Chọn đúng nhóm số của bạn; nhóm đã có trưởng nhóm khác sẽ không chọn được.</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {availableGroups.map((group) => (
              <div key={group.id} className="rounded-xl border border-slate-200 p-5 space-y-3">
                <div>
                  <p className="text-sm font-semibold text-slate-900">{group.name}</p>
                  <p className="text-xs text-slate-500">{group.className} · {group.memberCount} thành viên</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {group.isMine ? 'Nhóm của bạn' : group.leaderName ? `Đã có trưởng nhóm: ${group.leaderName}` : 'Chưa có trưởng nhóm'}
                  </p>
                </div>
                <button type="button"
                  disabled={Boolean(group.leaderName) || claimingId === group.id}
                  onClick={() => void handleClaimGroup(group)}
                  className="btn-primary ml-auto flex disabled:cursor-not-allowed disabled:opacity-50">
                  {claimingId === group.id ? 'Đang chọn...' : group.leaderName ? 'Đã có trưởng nhóm' : `Chọn ${group.name}`}
                </button>
              </div>
            ))}
          </div>
        </section>
      ) : !loading && groups.length === 0 ? (
        <div className="space-y-4">
          <NoGroupState role={user.role} />
          {(user.role === 'member' || user.role === 'leader') && (
            <form onSubmit={(e) => void handleJoinGroupByCode(e)} className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-4">
              <input
                type="text"
                aria-label="Nhập mã mời nhóm"
                value={manualJoinCode}
                onChange={(e) => setManualJoinCode(e.target.value)}
                placeholder="Nhập mã mời nhóm (hoặc dán link QR mời vào nhóm)"
                className="flex-1 min-w-52 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-red-600 focus:outline-none"
              />
              <button type="submit" disabled={joiningByCode || !manualJoinCode.trim()} className="btn-primary">
                {joiningByCode ? 'Đang tham gia...' : 'Tham gia nhóm'}
              </button>
            </form>
          )}
        </div>
      ) : (
      <section className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-display text-base font-semibold text-slate-900">Dự án ({projects.length})</h2>
        {canManage && projects.length > 0 && <><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={projects.every((p)=>selectedProjects.includes(p.id))} onChange={(e)=>setSelectedProjects(e.target.checked?projects.map((p)=>p.id):[])} /> Chọn tất cả</label>
        <button type="button" disabled={!selectedProjects.length} onClick={() => void deleteMany('/api/projects/delete-many', selectedProjects, `${selectedProjects.length} dự án đã chọn`, () => setSelectedProjects([]))} className="btn-neutral btn-sm text-red-700 disabled:opacity-50">Xóa đã chọn ({selectedProjects.length})</button></>}
        </div>

        {loading ? (
          <div className="h-40 rounded-xl border border-slate-200 bg-white animate-pulse" />
        ) : projects.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
            Chưa có dự án.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {projects.map((p) => {
              const pct = p.task_count > 0 ? Math.round((p.completed_task_count / p.task_count) * 100) : 0;
              return (
                <div
                  key={p.id}
                  className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-5"
                >
                  <div>
                    <div className="flex items-center justify-between gap-3 text-xs text-slate-500 mb-2">
                      {canManage && <input type="checkbox" aria-label={`Chọn dự án ${p.name}`} checked={selectedProjects.includes(p.id)} onChange={(e)=>setSelectedProjects((prev)=>e.target.checked?[...prev,p.id]:prev.filter((x)=>x!==p.id))} />}
                      <span>{p.group_name}</span>
                      <span className="tabular-nums">Hạn: {formatDueDate(p.due_date)}</span>
                    </div>
                    <h3 className="font-display text-lg font-bold text-slate-900">{p.name}</h3>
                    <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">{p.description}</p>
                  </div>

                  <div className="space-y-4 border-t border-slate-100 pt-4">
                    <div>
                      <div className="flex items-center justify-between text-xs text-slate-600 mb-1.5 tabular-nums">
                        <span>
                          Tiến độ ({p.completed_task_count}/{p.task_count} việc · {p.file_count} tài liệu)
                        </span>
                        <span className="font-semibold text-slate-900">{pct}%</span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div className="h-full rounded-full bg-red-600" style={{ width: `${pct}%` }} />
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center -space-x-1.5">
                        {p.members.slice(0, 5).map((m) => (
                          <Avatar key={m.id} name={m.full_name} src={m.avatar_url} size="sm" />
                        ))}
                        {p.members.length > 5 && (
                          <span className="pl-3 text-xs text-slate-500 tabular-nums">
                            +{p.members.length - 5}
                          </span>
                        )}
                      </div>
{canManage && <button type="button" onClick={() => void deleteMany('/api/projects/delete-many', [p.id], `dự án "${p.name}"`, () => setSelectedProjects((prev)=>prev.filter((x)=>x!==p.id)))} className="btn-neutral btn-sm text-red-700">Xóa dự án</button>}
                      <button
                        type="button"
                        onClick={() => onSelectProjectTasks(p.id)}
                        className="btn-secondary btn-sm"
                      >
                        Xem nhiệm vụ
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
      )}

      {groups.length > 0 && (
      <section className="space-y-4">
        <div className="flex flex-wrap items-center gap-3"><h2 className="font-display text-base font-semibold text-slate-900">Nhóm ({groups.length})</h2>
        {canManage && groups.length > 0 && <><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={groups.every((g)=>selectedGroups.includes(g.id))} onChange={(e)=>setSelectedGroups(e.target.checked?groups.map((g)=>g.id):[])} /> Chọn tất cả</label>
        <button type="button" disabled={!selectedGroups.length} onClick={() => void deleteMany('/api/groups/delete-many', selectedGroups, `${selectedGroups.length} nhóm đã chọn`, () => setSelectedGroups([]))} className="btn-neutral btn-sm text-red-700 disabled:opacity-50">Xóa đã chọn ({selectedGroups.length})</button></>}
        </div>

        <div className="space-y-4">
          {groups.map((g) => (
            <div key={g.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    {canManage && <input type="checkbox" aria-label={`Chọn ${g.name}`} checked={selectedGroups.includes(g.id)} onChange={(e)=>setSelectedGroups((prev)=>e.target.checked?[...prev,g.id]:prev.filter((x)=>x!==g.id))} />}
                    <span>{'Nhóm đồ án'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{g.project_count} dự án</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{g.members.length} thành viên</span>
                  </div>
                  <h3 className="font-display text-base font-bold text-slate-900 mt-0.5">{g.name}</h3>
                </div>
              </div>
              <div className="px-6 py-4 flex items-center justify-between gap-4">
                <span className="text-sm text-slate-600 tabular-nums">{g.members.length} thành viên</span>
                <div className="flex flex-wrap gap-2">
                  {canManage && (
                    <button type="button" onClick={() => void openInvite(g)} className="btn-primary btn-sm">
                      <UserPlus className="w-3.5 h-3.5" /><span>Thêm thành viên</span>
                    </button>
                  )}
{canManage && <button type="button" onClick={() => void deleteMany('/api/groups/delete-many', [g.id], `nhóm "${g.name}"`, () => setSelectedGroups((prev)=>prev.filter((x)=>x!==g.id)))} className="btn-neutral btn-sm text-red-700">Xóa nhóm</button>}
                  <button type="button" onClick={() => setMemberPopupGroupId(g.id)} className="btn-secondary btn-sm">
                    Xem thành viên
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
      )}

      {groups.length > 0 && (
      <section className="space-y-4">
        <h2 className="font-display text-base font-semibold text-slate-900">Tài liệu nhóm ({files.length})</h2>
        {projects.length > 0 && (
          <form onSubmit={handleShareUpload} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="share-project" className="block text-sm font-medium text-slate-700 mb-1">Dự án</label>
                <select id="share-project" value={shareProjectId} onChange={(e) => setShareProjectId(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-red-600 focus:outline-none">
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.group_name}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="share-files" className="block text-sm font-medium text-slate-700 mb-1">File Word, PowerPoint, Excel, PDF...</label>
                <input id="share-files" type="file" multiple
                  accept=".doc,.docx,.ppt,.pptx,.xls,.xlsx,.pdf,.zip,.rar,.txt,.png,.jpg,.jpeg"
                  onChange={(e) => setShareFiles(Array.from(e.target.files || []))}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm" />
              </div>
            </div>
            {shareFiles.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {shareFiles.map((f) => (
                  <span key={f.name} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700">
                    <FileTypeIcon filename={f.name} size="sm" />{f.name}
                  </span>
                ))}
              </div>
            )}
            <div className="flex justify-end">
              <button type="submit" disabled={sharing || shareFiles.length === 0} className="btn-primary disabled:opacity-50">
                <UploadCloud className="w-4 h-4" /><span>{sharing ? 'Đang gửi...' : 'Gửi file cho nhóm'}</span>
              </button>
            </div>
          </form>
        )}
        {files.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">Chưa có tài liệu nào được chia sẻ.</div>
        ) : (
          <>
          {deletableFiles.length > 0 && (
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" disabled={deletingFiles || selectedFiles.size === 0}
                onClick={() => void handleDeleteFiles([...selectedFiles], `${selectedFiles.size} tài liệu đã chọn`)}
                className="btn-danger btn-sm disabled:opacity-50">
                <Trash2 className="w-3.5 h-3.5" /><span>Xóa đã chọn ({selectedFiles.size})</span>
              </button>
            </div>
          )}
          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {deletableFiles.length > 0 && (
              <div className="flex items-center gap-3 px-5 py-3 text-sm font-medium text-slate-700">
                <input ref={selectAllFilesRef} type="checkbox" checked={allFilesSelected} aria-label="Chọn tất cả tài liệu xóa được"
                  onChange={(e) => setSelectedFiles(e.target.checked ? new Set(deletableFiles.map((f) => Number(f.id))) : new Set())} />
                <span>Chọn tất cả</span>
              </div>
            )}
            {files.map((f) => (
              <div key={f.id} className="flex flex-wrap items-center gap-4 px-5 py-4">
                {f.can_delete && (
                  <input type="checkbox" checked={selectedFiles.has(Number(f.id))}
                    aria-label={`Chọn ${f.latest_filename} để xóa`}
                    onChange={(e) => toggleSelectFile(f.id, e.target.checked)} />
                )}
                <FileTypeIcon filename={f.latest_filename} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-slate-900">{f.latest_filename}</div>
                  <div className="text-xs text-slate-500">{f.uploader_name} · {formatVietnamDateTime(f.latest_uploaded_at)}</div>
                </div>
                <div className="ml-auto flex items-center gap-1.5">
                  <button type="button" onClick={() => void downloadVersionFile(f.current_version_id, f.latest_filename)}
                    className="btn-secondary btn-sm">
                    <Download className="w-3.5 h-3.5" /><span>Tải xuống</span>
                  </button>
                  {f.can_delete && (
                    <button type="button" disabled={deletingFiles}
                      onClick={() => void handleDeleteFiles([f.id], `tài liệu "${f.latest_filename}"`)}
                      className="btn-danger btn-sm disabled:opacity-50">
                      <Trash2 className="w-3.5 h-3.5" /><span>Xóa</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
          </>
        )}
      </section>
      )}

      <Modal
        open={Boolean(inviteGroup)}
        title={inviteGroup ? `${inviteGroup.name} - Thêm thành viên` : ''}
        onClose={() => setInviteGroup(null)}
        busy={inviteBusy}
        footer={
          inviteGroup ? (
            <>
              <button type="button" onClick={() => setInviteGroup(null)} className="btn-neutral">Hủy</button>
              <button type="button" disabled={inviteBusy} onClick={() => void regenerateInvite(inviteGroup)} className="btn-secondary">
                {inviteBusy ? 'Đang tạo...' : 'Tạo QR mới'}
              </button>
              <button type="button" disabled={!manualStudent} onClick={() => void handleManualAdd()} className="btn-primary disabled:opacity-50">
                Thêm thành viên
              </button>
            </>
          ) : undefined
        }
      >
        {inviteGroup && (
          <div className="mx-auto max-w-xl space-y-8 text-center">
            <div className="space-y-3">
              <h3 className="flex items-center justify-center gap-2 text-sm font-semibold text-slate-900">
                <QrCode className="w-4 h-4" />QR mời vào nhóm
              </h3>
              <p className="text-sm text-slate-500">
                Thành viên quét QR, đăng nhập rồi xác nhận vào nhóm. Tạo QR mới thì QR cũ hết hiệu lực.
              </p>
              {inviteQr ? (
                <img src={inviteQr} alt="QR mời vào nhóm" className="mx-auto h-64 w-64 rounded-xl border border-slate-200" />
              ) : (
                <div className="py-10 text-sm text-slate-500">Đang tạo QR...</div>
              )}
              {inviteCodeValue && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
                  <span className="text-slate-500">Mã mời: </span>
                  <span className="font-mono font-semibold text-slate-900 select-all">{inviteCodeValue}</span>
                </div>
              )}
              {inviteLink && (
                <>
                  <div className="break-all rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 font-mono">{inviteLink}</div>
                  <LocalhostWarning action="nhập" />
                  <div className="flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      onClick={() => {
                        void copyText(inviteLink).then((ok) =>
                          setFeedback(
                            ok
                              ? { type: 'ok', text: 'Đã sao chép link mời vào nhóm.' }
                              : { type: 'err', text: 'Không sao chép tự động được, hãy chọn link để sao chép tay.' },
                          ),
                        );
                      }}
                    >
                      Sao chép link
                    </button>
                    {inviteCodeValue && (
                      <button
                        type="button"
                        className="btn-neutral btn-sm"
                        onClick={() => {
                          void copyText(inviteCodeValue).then((ok) =>
                            setFeedback(
                              ok
                                ? { type: 'ok', text: 'Đã sao chép mã mời nhóm.' }
                                : { type: 'err', text: 'Không sao chép được mã mời.' },
                            ),
                          );
                        }}
                      >
                        Sao chép mã
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
            <div className="space-y-4 border-t border-slate-200 pt-6 text-left">
              <h3 className="text-sm font-semibold text-slate-900">Thêm thủ công</h3>
              <StudentCodeNameFields
                idPrefix="group-manual"
                code={manualCode}
                onCodeChange={setManualCode}
                onStudentChange={setManualStudent}
              />
            </div>
          </div>
        )}
      </Modal>

      {(() => {
        const g = memberPopupGroupId !== null ? groups.find((item) => item.id === memberPopupGroupId) || null : null;
        return (
          <Modal
            open={Boolean(g)}
            title={g ? `${g.name} - Thành viên (${g.members.length})` : ''}
            onClose={() => setMemberPopupGroupId(null)}
          >
            {g && (
              g.members.length === 0 ? (
                <div className="text-sm text-slate-500">Chưa có thành viên.</div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="data-table border-collapse">
                    <thead><tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th scope="col" className="py-3.5 px-5">Họ và tên</th>
                      <th scope="col" className="py-3.5 px-5">Mã sinh viên</th>
                      <th scope="col" className="py-3.5 px-5">Vai trò</th>
                    </tr></thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {g.members.map((m) => (
                        <tr key={m.id}>
                          <td className="py-3.5 px-5">
                            <div className="flex items-center gap-3">
                              <Avatar name={m.full_name} src={m.avatar_url} size="sm" />
                              <span className="font-medium text-slate-900">{m.full_name}</span>
                            </div>
                          </td>
                          <td className="py-3.5 px-5 tabular-nums">{m.student_code || '-'}</td>
                          <td className="py-3.5 px-5">{getRoleLabel(m.group_role)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            )}
          </Modal>
        );
      })()}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Xác nhận xóa"
        message={
          pendingDelete
            ? `Xóa ${pendingDelete.label}? Hành động này không hoàn tác được.`
            : ''
        }
        confirmLabel="Xác nhận xóa"
        busy={deleteBusy}
        onConfirm={() => { void executePendingDelete(); }}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
