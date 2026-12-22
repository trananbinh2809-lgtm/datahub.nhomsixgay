import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Download, MessageSquare, Plus, Search, UploadCloud } from 'lucide-react';
import { apiRequest, downloadVersionFile } from '../api/client.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { FeedbackToast } from './FeedbackToast.tsx';
import { EmptyState, NoGroupState } from './EmptyState.tsx';
import { Modal } from './Modal.tsx';
import { useDataChanged } from '../utils/realtime.ts';
import type { FileAsset, Group, Project, Task, TaskComment, User } from '../types.ts';
import { formatDueDate, formatVietnamDateTime, getTaskStatusLabel, isTaskOverdue } from '../utils/hubLogic.ts';
import { Avatar } from './Avatar.tsx';
import { StudentCodeNameFields, type LookedUpStudent } from './StudentLookup.tsx';
import { FileTypeIcon } from './FileTypeIcon.tsx';

interface TasksViewProps {
  user: User;
  initialProjectId?: number | null;
  onUploadForTask: (projectId: number, taskId: number) => void;
}

export function TasksView({ user, initialProjectId = null, onUploadForTask }: TasksViewProps) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [taskFiles, setTaskFiles] = useState<FileAsset[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);

  const [filterProject, setFilterProject] = useState<string>(initialProjectId ? String(initialProjectId) : 'all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [search, setSearch] = useState('');

  const [showCreate, setShowCreate] = useState(false);
  const [newProjectId, setNewProjectId] = useState<number>(0);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newAssigneeCode, setNewAssigneeCode] = useState('');
  const [newAssignee, setNewAssignee] = useState<LookedUpStudent | null>(null);
  const [newGroupId, setNewGroupId] = useState<number>(0);
  const [groups, setGroups] = useState<Group[]>([]);
  const [classNames, setClassNames] = useState<Record<number, string>>({});
  const [newDueDate, setNewDueDate] = useState('2026-12-30T23:59');
  const [newTaskCode, setNewTaskCode] = useState('');
  const [newWeight, setNewWeight] = useState('');

  const [activeTask, setActiveTask] = useState<Task | null>(null);
  const [comments, setComments] = useState<TaskComment[]>([]);
  const [newComment, setNewComment] = useState('');
  const [selectedGroup, setSelectedGroup] = useState<Group | null>(null);
  const [selectedTaskIds, setSelectedTaskIds] = useState<number[]>([]);
  const [pendingDelete, setPendingDelete] = useState<{ ids: number[]; label: string } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const canManage = user.role === 'leader' || user.role === 'lecturer';
  const canApprove = user.role === 'leader';
  const canContribute = user.role !== 'lecturer';

  async function loadTasksAndMeta() {
    try {
      const qs = new URLSearchParams();
      if (filterProject !== 'all') qs.set('projectId', filterProject);
      if (filterStatus !== 'all') qs.set('status', filterStatus);
      if (search.trim()) qs.set('search', search.trim());

      const [tRes, pRes] = await Promise.all([
        apiRequest<{ tasks: Task[] }>(`/api/tasks?${qs.toString()}`),
        apiRequest<{ projects: Project[] }>('/api/projects'),
      ]);
      setTasks(tRes.tasks);
      setProjects(pRes.projects);
      try {
        const fRes = await apiRequest<{ files: FileAsset[] }>('/api/files');
        setTaskFiles(fRes.files.filter((f) => f.task_id));
      } catch { setTaskFiles([]); }
      if (pRes.projects.length > 0 && newProjectId === 0) {
        setNewProjectId(pRes.projects[0].id);
      }
      {
        const [gRes, cRes] = await Promise.all([
          apiRequest<{ groups: Group[] }>('/api/groups'),
          user.role === 'lecturer'
            ? apiRequest<{ classes: Array<{ id: number; name: string }> }>('/api/classes')
            : Promise.resolve({ classes: [] as Array<{ id: number; name: string }> }),
        ]);
        setGroups(gRes.groups);
        setClassNames(Object.fromEntries(cRes.classes.map((c) => [c.id, c.name])));
        if (gRes.groups.length > 0 && newGroupId === 0) {
          setNewGroupId(gRes.groups[0].id);
        }
      }
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Lỗi tải nhiệm vụ.' });
    } finally {
      setLoading(false);
    }
  }

  useDataChanged(() => { void loadTasksAndMeta().catch(() => undefined); });

  useEffect(() => {
    loadTasksAndMeta();
  }, [filterProject, filterStatus]);

  async function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    await loadTasksAndMeta();
  }

  async function handleCreateTask(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      // Giảng viên chỉ chọn nhóm nhận bài; server tự gắn dự án của nhóm.
      // Thời hạn chọn theo giờ Asia/Bangkok, gửi kèm múi giờ +07:00.
      const dueDate = newDueDate.length === 16 ? `${newDueDate}:00+07:00` : newDueDate;
      await apiRequest('/api/tasks', {
        method: 'POST',
        body: JSON.stringify(
          user.role === 'lecturer'
            ? { groupId: newGroupId, title: newTitle, description: newDesc, dueDate }
            : {
                projectId: newProjectId,
                title: newTitle,
                description: newDesc,
                assigneeStudentCode: newAssignee ? newAssigneeCode.trim() : '',
                dueDate,
                taskCode: newTaskCode,
                weightPercent: newWeight ? Number(newWeight) : 0,
              },
        ),
      });
      setNewTitle('');
      setNewAssigneeCode('');
      setNewAssignee(null);
      setNewDesc('');
      setNewTaskCode('');
      setNewWeight('');
      setShowCreate(false);
      setFeedback({ type: 'ok', text: user.role === 'lecturer' ? 'Đã giao bài tập.' : 'Đã tạo nhiệm vụ.' });
      await loadTasksAndMeta();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Lỗi tạo nhiệm vụ.' });
    }
  }

  async function handleTaskAction(taskId: number, action: string, extra?: Record<string, unknown>) {
    setFeedback(null);
    try {
      await apiRequest(`/api/tasks/${taskId}`, {
        method: 'PATCH',
        body: JSON.stringify({ action, ...extra }),
      });
      setFeedback({ type: 'ok', text: 'Đã cập nhật.' });
      await loadTasksAndMeta();
      if (activeTask && activeTask.id === taskId) {
        const updated = tasks.find((t) => t.id === taskId);
        if (updated) setActiveTask(updated);
      }
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Lỗi cập nhật nhiệm vụ.' });
      await loadTasksAndMeta().catch(() => undefined);
    }
  }

  async function openCommentsDrawer(task: Task) {
    setActiveTask(task);
    try {
      const res = await apiRequest<{ comments: TaskComment[] }>(`/api/tasks/${task.id}/comments`);
      setComments(res.comments);
    } catch {
      setComments([]);
    }
  }

  async function handleSendComment(e: FormEvent) {
    e.preventDefault();
    if (!activeTask || !newComment.trim()) return;
    try {
      await apiRequest(`/api/tasks/${activeTask.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ content: newComment }),
      });
      setNewComment('');
      const res = await apiRequest<{ comments: TaskComment[] }>(`/api/tasks/${activeTask.id}/comments`);
      setComments(res.comments);
      await loadTasksAndMeta();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Không gửi được bình luận.' });
    }
  }


  const canDeleteTask = (t: Task) => user.role === 'leader' || (user.role === 'lecturer' && t.created_by === user.id);
  function deleteTasks(ids: number[], label: string) {
    if (!ids.length) return;
    setPendingDelete({ ids, label });
  }
  async function executeDeleteTasks() {
    if (!pendingDelete) return;
    setDeleteBusy(true);
    try {
      const res = await apiRequest<{ deleted: number; errors: string[] }>('/api/tasks/delete-many', {
        method: 'POST',
        body: JSON.stringify({ ids: pendingDelete.ids }),
      });
      setSelectedTaskIds([]);
      setFeedback(res.errors?.length ? { type: 'err', text: res.errors.join(' ') } : { type: 'ok', text: `Đã xóa ${res.deleted} nhiệm vụ.` });
      setPendingDelete(null);
      await loadTasksAndMeta();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Không xóa được nhiệm vụ.' });
    } finally {
      setDeleteBusy(false);
    }
  }
  const toggleTask = (id: number, checked: boolean) => setSelectedTaskIds((prev) => checked ? Array.from(new Set([...prev, id])) : prev.filter((x) => x !== id));
  function renderTaskRow(t: Task) {
    const overdue = isTaskOverdue(t.status, t.due_date);
    const statusInfo = getTaskStatusLabel(t.status);
    return (
      <div key={t.id} className="p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            {canDeleteTask(t) && <input type="checkbox" aria-label={`Chọn nhiệm vụ ${t.title}`} checked={selectedTaskIds.includes(t.id)} onChange={(e) => toggleTask(t.id, e.target.checked)} />}
            <span className="font-medium text-slate-700">{t.group_name} · {t.project_name}</span><span>·</span>
            <span className="tabular-nums">Hạn: {formatDueDate(t.due_date)}{overdue ? ' (Quá hạn)' : ''}</span><span>·</span>
            <span className="font-semibold text-slate-700">{statusInfo.label}</span>
          </div>
          <h3 className="font-display text-base font-bold text-slate-900">{t.task_code ? `${t.task_code} · ` : ''}{t.title}</h3>
          {t.description && <p className="text-sm text-slate-600">{t.description}</p>}
          <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-500">
            <span>{t.assignee_name ? `Người làm: ${t.assignee_name}` : 'Chưa có người nhận'}</span>
            <span className="tabular-nums">Tiến độ: {t.progress_percent}%</span>
            {Number(t.weight_percent) > 0 && <span className="tabular-nums">Trọng số {t.weight_percent}%</span>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canContribute && !t.assignee_id && <button type="button" onClick={() => handleTaskAction(t.id, 'claim')} className="btn-secondary btn-sm">Chọn nhiệm vụ này</button>}
          {canContribute && t.assignee_id === user.id && t.status !== 'submitted' && t.status !== 'approved' && <button type="button" onClick={() => handleTaskAction(t.id, 'unclaim')} className="btn-neutral btn-sm">Hủy chọn</button>}
          {canContribute && <button type="button" onClick={() => onUploadForTask(t.project_id, t.id)} className="btn-secondary btn-sm"><UploadCloud className="w-3.5 h-3.5 text-red-600" /><span>Nộp tệp</span></button>}
          {canContribute && ['in_progress','needs_revision','todo'].includes(t.status) && <button type="button" onClick={() => handleTaskAction(t.id, 'submit')} className="btn-primary btn-sm">Nộp bài</button>}
          {canApprove && t.status === 'submitted' && <><button type="button" onClick={() => handleTaskAction(t.id, 'approve')} className="btn-excel btn-sm"><CheckCircle2 className="w-3.5 h-3.5" /><span>Duyệt đạt</span></button><button type="button" onClick={() => handleTaskAction(t.id, 'request_revision')} className="btn-secondary btn-sm">Yêu cầu sửa</button></>}
          <button type="button" onClick={() => openCommentsDrawer(t)} className="btn-neutral btn-sm tabular-nums"><MessageSquare className="w-3.5 h-3.5" /><span>{t.comment_count}</span></button>
          {canDeleteTask(t) && <button type="button" onClick={() => void deleteTasks([t.id], `nhiệm vụ "${t.title}"`)} className="btn-neutral btn-sm text-red-700">Xóa</button>}
        </div>
      </div>
    );
  }

  const statusTabs = [
    { key: 'all', label: 'Tất cả' },
    { key: 'todo', label: 'Chờ nhận' },
    { key: 'in_progress', label: 'Đang làm' },
    { key: 'submitted', label: 'Chờ duyệt' },
    { key: 'approved', label: 'Hoàn thành' },
    { key: 'needs_revision', label: 'Cần sửa' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            Nhiệm vụ
          </h1>
        </div>

        {canManage && groups.length > 0 && (
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="btn-primary shrink-0 sm:ml-auto"
          >
            <Plus className="w-4 h-4" />
            <span>{user.role === 'lecturer' ? 'Giao bài tập' : 'Tạo nhiệm vụ'}</span>
          </button>
        )}
      </div>

      <FeedbackToast feedback={feedback} onClose={() => setFeedback(null)} />

      <Modal
        open={Boolean(showCreate && canManage)}
        title={user.role === 'lecturer' ? 'Giao bài tập' : 'Tạo nhiệm vụ'}
        onClose={() => setShowCreate(false)}
        footer={
          <>
            <button type="button" onClick={() => setShowCreate(false)} className="btn-neutral">Hủy</button>
            <button type="submit" form="create-task-form" className="btn-primary">
              {user.role === 'lecturer' ? 'Giao bài tập' : 'Tạo nhiệm vụ'}
            </button>
          </>
        }
      >
        <form id="create-task-form" onSubmit={handleCreateTask} className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {user.role === 'lecturer' ? (
              <div>
                <label htmlFor="task-group" className="block text-sm font-medium text-slate-700 mb-1">
                  Nhóm nhận bài
                </label>
                <select
                  id="task-group"
                  required
                  value={newGroupId}
                  onChange={(e) => setNewGroupId(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-red-600 focus:outline-none"
                >
                  {groups.length === 0 && <option value={0}>Chưa có nhóm nào trong lớp của bạn</option>}
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.class_id && classNames[g.class_id] ? `${classNames[g.class_id]} · ` : ''}{g.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label htmlFor="task-proj" className="block text-sm font-medium text-slate-700 mb-1">
                  Dự án
                </label>
                <select
                  id="task-proj"
                  value={newProjectId}
                  onChange={(e) => setNewProjectId(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-red-600 focus:outline-none"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label htmlFor="task-title" className="block text-sm font-medium text-slate-700 mb-1">
                {user.role === 'lecturer' ? 'Tên bài tập' : 'Tên nhiệm vụ'}
              </label>
              <input
                id="task-title"
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder={user.role === 'lecturer' ? 'Ví dụ: Báo cáo phân tích thiết kế hệ thống' : 'Thiết kế giao diện trang chủ & báo cáo tiến độ'}
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-red-600 focus:outline-none"
              />
            </div>
            {user.role !== 'lecturer' && (
              <div className="md:col-span-2">
                <StudentCodeNameFields
                  idPrefix="task-assignee"
                  code={newAssigneeCode}
                  onCodeChange={setNewAssigneeCode}
                  onStudentChange={setNewAssignee}
                  codeLabel="Mã sinh viên phụ trách"
                  nameLabel="Họ và tên người phụ trách"
                  placeholder="Nhập mã sinh viên, để trống nếu chưa giao"
                />
              </div>
            )}
            <div>
              <label htmlFor="task-due" className="block text-sm font-medium text-slate-700 mb-1">
                Thời hạn (giờ Hà Nội)
              </label>
              <input
                id="task-due"
                type="datetime-local"
                required
                value={newDueDate}
                onChange={(e) => setNewDueDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-red-600 focus:outline-none"
              />
            </div>
          </div>
          {user.role !== 'lecturer' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="task-code" className="block text-sm font-medium text-slate-700 mb-1">Mã nhiệm vụ</label>
                <input id="task-code" type="text" value={newTaskCode} onChange={(e) => setNewTaskCode(e.target.value)}
                  placeholder="Để trống tự sinh NV01"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-red-600 focus:outline-none" />
              </div>
              <div>
                <label htmlFor="task-weight" className="block text-sm font-medium text-slate-700 mb-1">
                  Trọng số % (hiện có {Math.round(tasks.filter((t) => t.project_id === newProjectId).reduce((sum, t) => sum + (Number(t.weight_percent) || 0), 0) * 10) / 10}%)
                </label>
                <input id="task-weight" type="number" min={0} max={100} step="0.1" value={newWeight}
                  onChange={(e) => setNewWeight(e.target.value)} placeholder="Để trống = chia đều (tự chuẩn hóa)"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-red-600 focus:outline-none" />
              </div>
            </div>
          )}
          <div>
            <label htmlFor="task-desc" className="block text-sm font-medium text-slate-700 mb-1">
              {user.role === 'lecturer' ? 'Mô tả / yêu cầu' : 'Mô tả'}
            </label>
            <textarea
              id="task-desc"
              rows={3}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Yêu cầu nộp..."
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-red-600 focus:outline-none"
            />
          </div>
        </form>
      </Modal>

      {!loading && groups.length === 0 ? (
        user.role === 'lecturer' ? (
          <EmptyState title="Chưa có nhóm nào trong lớp của bạn" hint="Tạo lớp học phần, thêm trưởng nhóm hoặc cấp mã QR vào lớp để trưởng nhóm tạo nhóm, rồi mới giao bài tập được." />
        ) : (
          <NoGroupState role={user.role} />
        )
      ) : (
      <>

      {user.role === 'lecturer' ? (
        <>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {groups.map((g) => {
            const gTasks = tasks.filter((t) => t.group_id === g.id);
            const gProjects = projects.filter((pr) => pr.group_id === g.id);
            const avg = gTasks.length ? Math.round(gTasks.reduce((a, t) => a + Number(t.progress_percent || 0), 0) / gTasks.length) : 0;
            return (
              <button key={g.id} type="button" onClick={() => { setSelectedGroup(g); setSelectedTaskIds([]); }} className="bg-white border border-slate-200 rounded-xl p-5 text-left hover:border-red-400">
                <div className="text-xs text-slate-500">{g.class_id && classNames[g.class_id] ? classNames[g.class_id] : 'Lớp học phần'}</div>
                <div className="font-display text-lg font-bold text-slate-900">{g.name}</div>
                <div className="mt-1 text-sm text-slate-600">{gProjects.length ? gProjects.map((pr) => pr.name).join(' · ') : 'Chưa có dự án/đề tài'}</div>
                <div className="mt-3 h-2 rounded bg-slate-100"><div className="h-2 rounded bg-red-600" style={{ width: `${avg}%` }} /></div>
                <div className="mt-2 flex justify-between text-xs text-slate-500 tabular-nums"><span>Tiến độ {avg}%</span><span>{gTasks.filter((t)=>t.status==='approved').length}/{gTasks.length} nhiệm vụ hoàn thành</span></div>
              </button>
            );
          })}
        </div>
        <Modal
          open={Boolean(selectedGroup)}
          title={selectedGroup ? selectedGroup.name : ''}
          onClose={() => setSelectedGroup(null)}
          footer={
            selectedGroup ? (
              <button type="button" className="btn-primary" onClick={() => { setNewGroupId(selectedGroup.id); setShowCreate(true); }}>
                Giao bài tập
              </button>
            ) : undefined
          }
        >
          {selectedGroup && (
            <div className="space-y-4">
              <div className="text-sm text-slate-600">
                {projects.filter((pr) => pr.group_id === selectedGroup.id).map((pr) => pr.name).join(' · ') || 'Chưa có dự án/đề tài'}
              </div>
              {(() => {
                const gTasks = tasks.filter((t) => t.group_id === selectedGroup.id);
                const deletable = gTasks.filter(canDeleteTask);
                return gTasks.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">Nhóm chưa có nhiệm vụ/bài tập.</div>
                ) : (
                  <div className="rounded-xl border border-slate-200 overflow-hidden">
                    {deletable.length > 0 && (
                      <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-3 bg-slate-50">
                        <label className="flex items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={deletable.every((t) => selectedTaskIds.includes(t.id))}
                            onChange={(e) => setSelectedTaskIds(e.target.checked ? deletable.map((t) => t.id) : [])}
                          />{' '}
                          Chọn tất cả
                        </label>
                        <button
                          type="button"
                          disabled={!selectedTaskIds.length}
                          onClick={() => void deleteTasks(selectedTaskIds, `${selectedTaskIds.length} nhiệm vụ đã chọn của ${selectedGroup.name}`)}
                          className="btn-danger btn-sm disabled:opacity-50"
                        >
                          Xóa đã chọn ({selectedTaskIds.length})
                        </button>
                      </div>
                    )}
                    <div className="divide-y divide-slate-100">{gTasks.map(renderTaskRow)}</div>
                  </div>
                );
              })()}
            </div>
          )}
        </Modal>
        </>
      ) : (<>
      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {statusTabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilterStatus(tab.key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                filterStatus === tab.key
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <select
            aria-label="Lọc nhiệm vụ theo dự án"
            value={filterProject}
            onChange={(e) => setFilterProject(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-red-600 focus:outline-none"
          >
            <option value="all">Tất cả dự án</option>
            {projects.map((p) => (
              <option key={p.id} value={String(p.id)}>
                {p.name}
              </option>
            ))}
          </select>

          <form onSubmit={handleSearchSubmit} className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Tìm kiếm nhiệm vụ"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm tên nhiệm vụ..."
                className="w-full sm:w-56 rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm focus:border-red-600 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="btn-neutral"
            >
              Tìm
            </button>
          </form>
        </div>
      </div>

      {tasks.some(canDeleteTask) && <div className="flex items-center gap-3">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={tasks.filter(canDeleteTask).every((t)=>selectedTaskIds.includes(t.id))} onChange={(e)=>setSelectedTaskIds(e.target.checked?tasks.filter(canDeleteTask).map((t)=>t.id):[])} /> Chọn tất cả</label>
        <button type="button" disabled={!selectedTaskIds.length} onClick={() => void deleteTasks(selectedTaskIds, `${selectedTaskIds.length} nhiệm vụ đã chọn`)} className="btn-neutral btn-sm text-red-700 disabled:opacity-50">Xóa đã chọn ({selectedTaskIds.length})</button>
      </div>}
      {/* Tasks List */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Đang tải...</div>
        ) : tasks.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">
            Chưa có nhiệm vụ.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {tasks.map((t) => {
              const overdue = isTaskOverdue(t.status, t.due_date);
              const statusInfo = getTaskStatusLabel(t.status);
              return (
                <div key={t.id} className="p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      {canDeleteTask(t) && <input type="checkbox" aria-label={`Chọn nhiệm vụ ${t.title}`} checked={selectedTaskIds.includes(t.id)} onChange={(e) => toggleTask(t.id, e.target.checked)} />}
                      <span className="font-medium text-slate-700">{t.group_name} · {t.project_name}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        Hạn: {formatDueDate(t.due_date)}
                        {overdue ? ' (Quá hạn)' : ''}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`font-semibold ${
                          statusInfo.tone === 'green'
                            ? 'text-slate-900'
                            : statusInfo.tone === 'amber'
                              ? 'text-red-700'
                              : statusInfo.tone === 'red'
                                ? 'text-red-700'
                                : statusInfo.tone === 'blue'
                                  ? 'text-red-700'
                                  : 'text-slate-600'
                        }`}
                      >
                        {statusInfo.label}
                      </span>
                    </div>

                    <h3 className="font-display text-base font-bold text-slate-900">
                      {t.task_code ? `${t.task_code} · ` : ''}{t.title}
                    </h3>
                    <div className="flex flex-wrap gap-2 text-xs tabular-nums">
                      {Number(t.weight_percent) > 0 && <span className="font-semibold text-red-700">Trọng số {t.weight_percent}%</span>}
                      {t.evaluated_percent !== null && t.evaluated_percent !== undefined && (
                        <span className="font-semibold text-slate-900">{t.evaluated_percent}% · {(Math.round(t.evaluated_percent) / 10).toFixed(1)} điểm</span>
                      )}
                      {Number(t.late_minutes) > 0 && <span className="font-semibold text-red-700">Nộp trễ {t.late_minutes} phút</span>}
                    </div>
                    {t.description && <p className="text-sm text-slate-600">{t.description}</p>}

                    <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-500">
                      <div className="flex items-center gap-2">
                        {t.assignee_name ? (
                          <>
                            <Avatar name={t.assignee_name} src={t.assignee_avatar} size="sm" />
                            <span className="text-slate-700 font-medium">{t.assignee_name}</span>
                          </>
                        ) : (
                          <span>Chưa có người nhận</span>
                        )}
                      </div>
                      <span className="tabular-nums">{t.file_count} tệp đính kèm</span>
                      <span className="tabular-nums">Tiến độ: {t.progress_percent}%</span>
                    </div>
                  </div>

                  {taskFiles.filter((f) => f.task_id === t.id).length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {taskFiles.filter((f) => f.task_id === t.id).map((f) => (
                        <button key={f.id} type="button"
                          onClick={() => void downloadVersionFile(f.current_version_id, f.latest_filename)}
                          className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left hover:bg-slate-100"
                          title={`Tải ${f.latest_filename}`}>
                          <FileTypeIcon filename={f.latest_filename} size="sm" />
                          <span className="min-w-0">
                            <span className="block max-w-[180px] truncate text-xs font-medium text-slate-800">{f.latest_filename}</span>
                            <span className="block text-[11px] text-slate-500">{f.uploader_name} · {formatVietnamDateTime(f.latest_uploaded_at)}</span>
                          </span>
                          <Download className="h-3.5 w-3.5 shrink-0 text-red-600" />
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {canContribute && !t.assignee_id && (
                      <button
                        type="button"
                        onClick={() => handleTaskAction(t.id, 'claim')}
                        className="btn-secondary btn-sm"
                      >
                        Chọn nhiệm vụ này
                      </button>
                    )}

                    {canContribute && t.assignee_id === user.id && t.status !== 'submitted' && t.status !== 'approved' && (
                      <button
                        type="button"
                        onClick={() => handleTaskAction(t.id, 'unclaim')}
                        className="btn-neutral btn-sm"
                      >
                        Hủy chọn
                      </button>
                    )}

                    {canContribute && (
                      <button
                        type="button"
                        onClick={() => onUploadForTask(t.project_id, t.id)}
                        className="btn-secondary btn-sm"
                      >
                        <UploadCloud className="w-3.5 h-3.5 text-red-600" />
                        <span>Nộp tệp</span>
                      </button>
                    )}

                    {canContribute && (t.status === 'in_progress' || t.status === 'needs_revision' || t.status === 'todo') && (
                      <button
                        type="button"
                        onClick={() => handleTaskAction(t.id, 'submit')}
                        className="btn-primary btn-sm"
                      >
                        Nộp bài
                      </button>
                    )}

                    {canApprove && t.status === 'submitted' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleTaskAction(t.id, 'approve')}
                          className="btn-excel btn-sm"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Duyệt đạt</span>
                        </button>
                        {t.status === 'submitted' && (
                          <button
                            type="button"
                            onClick={() => handleTaskAction(t.id, 'request_revision')}
                            className="btn-secondary btn-sm"
                          >
                            Yêu cầu sửa
                          </button>
                        )}
                      </>
                    )}

{canDeleteTask(t) && <button type="button" onClick={() => void deleteTasks([t.id], `nhiệm vụ "${t.title}"`)} className="btn-neutral btn-sm text-red-700">Xóa</button>}
                    <button
                      type="button"
                      onClick={() => openCommentsDrawer(t)}
                      aria-label={`Bình luận nhiệm vụ ${t.title}`}
                      className="btn-neutral btn-sm tabular-nums"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>{t.comment_count}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      </>)}
      {/* Comments Modal */}
      <Modal
        open={Boolean(activeTask)}
        title={activeTask ? `${activeTask.title} (${activeTask.project_name})` : ''}
        onClose={() => setActiveTask(null)}
        footer={
          activeTask ? (
            <form onSubmit={handleSendComment} className="flex w-full items-center gap-2">
              <input
                type="text"
                aria-label="Nhập nội dung bình luận"
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                placeholder="Viết bình luận..."
                className="flex-1 rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-red-600 focus:outline-none"
              />
              <button type="submit" className="btn-primary">
                Gửi
              </button>
            </form>
          ) : undefined
        }
      >
        {activeTask && (
          <div className="space-y-4">
            {comments.length === 0 ? (
              <p className="text-sm text-slate-500 text-center py-6">
                Chưa có bình luận nào trên nhiệm vụ này.
              </p>
            ) : (
              comments.map((c) => (
                <div key={c.id} className="flex items-start gap-3">
                  <Avatar name={c.user_name} src={c.user_avatar} size="sm" />
                  <div className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs mb-1">
                      <span className="font-semibold text-slate-900">{c.user_name}</span>
                      <span className="text-slate-500 tabular-nums">
                        {formatVietnamDateTime(c.created_at)}
                      </span>
                    </div>
                    <p className="text-sm text-slate-700 leading-relaxed break-words">{c.content}</p>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Xác nhận xóa nhiệm vụ"
        message={pendingDelete ? `Xóa ${pendingDelete.label}? Hành động này không hoàn tác được.` : ''}
        confirmLabel="Xóa nhiệm vụ"
        busy={deleteBusy}
        onConfirm={() => { void executeDeleteTasks(); }}
        onCancel={() => setPendingDelete(null)}
      />
      </>
      )}
    </div>
  );
}
