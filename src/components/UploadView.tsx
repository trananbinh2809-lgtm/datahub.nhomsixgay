import { useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { CheckCircle2, FileUp, Trash2, UploadCloud } from 'lucide-react';
import { apiRequest, uploadFilesWithProgress } from '../api/client.ts';
import { Modal } from './Modal.tsx';
import { useDataChanged } from '../utils/realtime.ts';
import type { FileAsset, Project, Task, UploadPolicy, User } from '../types.ts';
import { formatBytes, validateClientFileSelection } from '../utils/hubLogic.ts';

interface UploadViewProps {
  user: User;
  initialProjectId?: number | null;
  initialTaskId?: number | null;
  initialAssetId?: number | null;
  onUploadComplete: () => void;
}

export function UploadView({
  user,
  initialProjectId = null,
  initialTaskId = null,
  initialAssetId = null,
  onUploadComplete,
}: UploadViewProps) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [assets, setAssets] = useState<FileAsset[]>([]);
  const [policy, setPolicy] = useState<UploadPolicy>({
    maxFileSizeMb: 25,
    allowedExtensions: [],
  });
  const [loadingInit, setLoadingInit] = useState(true);
  const [initError, setInitError] = useState<string | null>(null);

  const [projectId, setProjectId] = useState<number>(initialProjectId || 0);
  const [taskId, setTaskId] = useState<string>(initialTaskId ? String(initialTaskId) : '');
  const [existingAssetId, setExistingAssetId] = useState<string>(initialAssetId ? String(initialAssetId) : '');
  const [workSummary, setWorkSummary] = useState('');
  const [taskStatus, setTaskStatus] = useState<string>('in_progress');

  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [uploadedSummary, setUploadedSummary] = useState<
    Array<{
      assetId: number;
      versionId: number;
      versionNumber: number;
      originalFilename: string;
      fileSize: number;
      sha256Hash: string;
    }>
  >([]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  useDataChanged(() => setReloadKey((k) => k + 1));

  useEffect(() => {
    let active = true;
    setInitError(null);
    Promise.all([
      apiRequest<{ projects: Project[] }>('/api/projects'),
      apiRequest<{ tasks: Task[] }>('/api/tasks'),
      apiRequest<{ files: FileAsset[] }>('/api/files'),
      apiRequest<UploadPolicy>('/api/settings/upload-policy'),
    ])
      .then(([pRes, tRes, fRes, polRes]) => {
        if (!active) return;
        setProjects(pRes.projects);
        setTasks(tRes.tasks);
        setAssets(fRes.files);
        setPolicy(polRes);
        setProjectId((prev) =>
          prev && pRes.projects.some((pr) => pr.id === prev) ? prev : pRes.projects[0]?.id || 0,
        );
      })
      .catch((err) => {
        if (!active) return;
        setInitError(err instanceof Error ? err.message : 'Không tải được danh sách dự án và chính sách tệp.');
      })
      .finally(() => {
        if (active) setLoadingInit(false);
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  if (user.role === 'lecturer') {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
        Tài khoản Giảng viên ở chế độ xem và đánh giá, không tải tệp lên kho lưu trữ nhóm.
      </div>
    );
  }

  const projectTasks = tasks.filter((t) => t.project_id === projectId);
  const projectAssets = assets.filter((a) => a.project_id === projectId);
  const acceptAttr =
    policy.allowedExtensions.length > 0
      ? policy.allowedExtensions.map((ext) => `.${ext}`).join(',')
      : undefined;

  function addFiles(fileList: FileList | null) {
    if (!fileList || uploading) return;
    setError(null);
    const next: File[] = [...selectedFiles];
    const rejected: string[] = [];
    for (let i = 0; i < fileList.length; i++) {
      const f = fileList[i];
      if (policy.allowedExtensions.length > 0) {
        const check = validateClientFileSelection(
          { name: f.name, size: f.size },
          policy.allowedExtensions,
          policy.maxFileSizeMb,
        );
        if (!check.valid) {
          rejected.push(`${f.name}: ${check.error || 'không hợp lệ'}`);
          continue;
        }
      }
      next.push(f);
    }
    if (rejected.length > 0) {
      setError(`Tệp bị loại: ${rejected.join(' | ')}`);
    }
    setSelectedFiles(next);
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    addFiles(e.dataTransfer.files);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (uploading) return;
    setError(null);
    setUploadedSummary([]);

    if (!projectId) {
      setError('Vui lòng chọn dự án đích.');
      return;
    }
    if (selectedFiles.length === 0) {
      setError('Vui lòng chọn hoặc kéo thả ít nhất một tệp tin.');
      return;
    }
    if (!workSummary.trim()) {
      setError('Vui lòng nhập nội dung công việc vừa thực hiện.');
      return;
    }

    const formData = new FormData();
    formData.append('projectId', String(projectId));
    if (taskId) formData.append('taskId', taskId);
    if (existingAssetId && selectedFiles.length === 1) {
      formData.append('existingAssetId', existingAssetId);
    }
    formData.append('workSummary', workSummary.trim());
    formData.append('updateNotes', '');
    formData.append('taskStatus', taskStatus);
    for (const f of selectedFiles) {
      formData.append('files', f);
    }

    setUploading(true);
    setProgress(5);
    try {
      const res = await uploadFilesWithProgress(formData, (pct) => setProgress(pct));
      setUploadedSummary(res.uploaded);
      setSelectedFiles([]);
      setWorkSummary('');
      const refreshedAssets = await apiRequest<{ files: FileAsset[] }>('/api/files');
      setAssets(refreshedAssets.files);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tải lên thất bại.');
    } finally {
      setUploading(false);
    }
  }

  return (
    <Modal
      open
      title="Tải tệp & Tạo phiên bản mới"
      onClose={onUploadComplete}
      busy={uploading}
      footer={
        <>
          <button type="button" disabled={uploading} onClick={onUploadComplete} className="btn-neutral">
            Hủy
          </button>
          <button
            type="submit"
            form="upload-form"
            disabled={uploading || loadingInit || Boolean(initError) || projects.length === 0}
            className="btn-primary"
          >
            <UploadCloud className="w-4 h-4" />
            <span>{uploading ? 'Đang lưu trữ...' : 'Tải lên & Lưu phiên bản'}</span>
          </button>
        </>
      }
    >
      <div className="space-y-6">
        {loadingInit ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            Đang tải danh sách dự án và chính sách tệp...
          </div>
        ) : initError ? (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-6 text-center space-y-3">
            <div className="text-sm font-medium text-red-700">{initError}</div>
            <button
              type="button"
              onClick={() => { setLoadingInit(true); setReloadKey((k) => k + 1); }}
              className="btn-primary btn-sm"
            >
              Thử lại
            </button>
          </div>
        ) : projects.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            Nhóm của bạn chưa có dự án nào để tải tệp. Hãy tạo dự án trước ở mục Dự án nhóm.
          </div>
        ) : (
          <>
            {error && (
              <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                {error}
              </div>
            )}

            {uploadedSummary.length > 0 && (
              <div role="status" className="rounded-xl border border-slate-200 bg-slate-50 p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm">
                    <CheckCircle2 className="w-5 h-5 text-red-600 shrink-0" />
                    <span>Đã lưu {uploadedSummary.length} phiên bản tệp lên máy chủ thành công</span>
                  </div>
                  <button type="button" onClick={onUploadComplete} className="btn-primary btn-sm">
                    Xem trong kho lưu trữ
                  </button>
                </div>
                <div className="divide-y divide-slate-200">
                  {uploadedSummary.map((item) => (
                    <div key={item.versionId} className="py-2 text-xs text-slate-700 space-y-0.5">
                      <div className="font-semibold text-slate-900">
                        v{item.versionNumber} - {item.originalFilename} ({formatBytes(item.fileSize)})
                      </div>
                      <div className="font-mono text-slate-600 break-all">SHA-256: {item.sha256Hash.slice(0, 16)}...</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <form id="upload-form" onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="up-project" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Dự án đích
                  </label>
                  <select
                    id="up-project"
                    disabled={uploading}
                    value={projectId}
                    onChange={(e) => {
                      setProjectId(Number(e.target.value));
                      setTaskId('');
                      setExistingAssetId('');
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm disabled:opacity-60"
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.group_name})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="up-task" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Nhiệm vụ liên quan
                  </label>
                  <select
                    id="up-task"
                    disabled={uploading}
                    value={taskId}
                    onChange={(e) => setTaskId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm disabled:opacity-60"
                  >
                    <option value="">-- Tài liệu chung của dự án --</option>
                    {projectTasks.map((t) => (
                      <option key={t.id} value={String(t.id)}>
                        {t.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="up-asset" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Phiên bản cho tài liệu
                  </label>
                  <select
                    id="up-asset"
                    value={existingAssetId}
                    onChange={(e) => setExistingAssetId(e.target.value)}
                    disabled={uploading || selectedFiles.length > 1}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm disabled:bg-slate-100 disabled:opacity-60"
                  >
                    <option value="">Tự động ghép theo tên hoặc tạo tài liệu mới</option>
                    {projectAssets.map((a) => (
                      <option key={a.id} value={String(a.id)}>
                        Cập nhật bản mới cho: {a.logical_name} (hiện tại v{a.latest_version_number})
                      </option>
                    ))}
                  </select>
                  {selectedFiles.length > 1 && (
                    <p className="mt-1 text-xs text-slate-500">Chọn nhiều tệp sẽ tự động ghép theo tên từng tệp.</p>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Chọn tệp từ máy tính (kéo thả hoặc chọn nhiều tệp)
                </label>
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (!uploading) setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={handleDrop}
                  className={`rounded-xl border-2 border-dashed px-6 py-8 text-center transition-colors ${
                    isDragging
                      ? 'border-red-600 bg-red-50/70'
                      : 'border-slate-300 bg-slate-50/60 hover:border-red-400'
                  }`}
                >
                  <UploadCloud className="w-8 h-8 text-red-600 mx-auto mb-3" />
                  <p className="text-sm font-medium text-slate-800">
                    Kéo thả tệp vào đây hoặc nhấn nút bên dưới để chọn tệp
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Hỗ trợ: {policy.allowedExtensions.slice(0, 14).join(', ').toUpperCase()} - Tối đa{' '}
                    <span className="tabular-nums font-medium">{policy.maxFileSizeMb} MB</span> mỗi tệp
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept={acceptAttr}
                    tabIndex={-1}
                    disabled={uploading}
                    aria-hidden="true"
                    onChange={(e) => addFiles(e.target.files)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                    className="btn-secondary btn-sm mt-4"
                  >
                    <FileUp className="w-4 h-4 text-red-600" />
                    <span>Chọn tệp từ thiết bị</span>
                  </button>
                </div>

                {selectedFiles.length > 0 && (
                  <div className="mt-3 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
                    {selectedFiles.map((f, idx) => (
                      <div key={`${f.name}-${idx}`} className="px-4 py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-slate-900 truncate" title={f.name}>{f.name}</div>
                          <div className="text-xs text-slate-500 tabular-nums">{formatBytes(f.size)}</div>
                        </div>
                        <button
                          type="button"
                          disabled={uploading}
                          aria-label={`Bỏ tệp ${f.name}`}
                          onClick={() => setSelectedFiles((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-2 text-slate-500 hover:text-red-600 rounded-md hover:bg-slate-100 disabled:opacity-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-4">
                <div>
                  <label htmlFor="up-summary" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Nội dung công việc vừa thực hiện (bắt buộc)
                  </label>
                  <textarea
                    id="up-summary"
                    required
                    disabled={uploading}
                    rows={2}
                    value={workSummary}
                    onChange={(e) => setWorkSummary(e.target.value)}
                    placeholder="Ví dụ: Hoàn thiện chương 3 thiết kế CSDL và xuất sơ đồ ERD..."
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm disabled:opacity-60"
                  />
                </div>

                <div>
                  <label htmlFor="up-status" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Trạng thái công việc sau khi tải lên
                  </label>
                  <select
                    id="up-status"
                    disabled={uploading}
                    value={taskStatus}
                    onChange={(e) => setTaskStatus(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm disabled:opacity-60"
                  >
                    <option value="in_progress">Đang thực hiện (cập nhật tiến độ)</option>
                    <option value="submitted">Nộp bài (chờ Trưởng nhóm duyệt)</option>
                  </select>
                </div>
              </div>

              {uploading && (
                <div className="space-y-1.5" aria-live="polite">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-700 tabular-nums">
                    <span>Đang tải tệp lên máy chủ và tính mã SHA-256...</span>
                    <span>{progress}%</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
                    <div
                      className="h-full rounded-full bg-red-600 transition-all duration-150"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                </div>
              )}
            </form>
          </>
        )}
      </div>
    </Modal>
  );
}
