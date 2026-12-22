import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Download, Search, Trash2, UploadCloud } from 'lucide-react';
import { apiRequest, downloadVersionFile } from '../api/client.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { FeedbackToast } from './FeedbackToast.tsx';
import { NoGroupState } from './EmptyState.tsx';
import { useDataChanged } from '../utils/realtime.ts';
import type { FileAsset, Project, User } from '../types.ts';
import { Avatar } from './Avatar.tsx';
import { FileTypeIcon } from './FileTypeIcon.tsx';

interface RepositoryViewProps {
  user: User;
  onOpenAssetVersions: (assetId: number) => void;
  onUploadNewVersion: (projectId: number, taskId: number | null, assetId: number) => void;
}

export function RepositoryView({
  user,
  onUploadNewVersion,
}: RepositoryViewProps) {
  const [files, setFiles] = useState<FileAsset[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [hasGroup, setHasGroup] = useState<boolean | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<{ ids: number[]; label: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);

  async function loadFiles() {
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());

      const [fRes, pRes, gRes] = await Promise.all([
        apiRequest<{ files: FileAsset[] }>(`/api/files?${qs.toString()}`),
        apiRequest<{ projects: Project[] }>('/api/projects'),
        apiRequest<{ groups: unknown[] }>('/api/groups').catch(() => ({ groups: [] })),
      ]);
      setHasGroup(gRes.groups.length > 0);
      setFiles(fRes.files);
      setSelected((prev) => new Set([...prev].filter((id) => fRes.files.some((f) => f.id === id && f.can_delete))));
      setProjects(pRes.projects);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được tài liệu.');
    } finally {
      setLoading(false);
    }
  }

  useDataChanged(() => { void loadFiles().catch(() => undefined); });

  useEffect(() => {
    loadFiles();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSearch(e: FormEvent) {
    e.preventDefault();
    await loadFiles();
  }

  async function handleDownload(file: FileAsset) {
    setError(null);
    try {
      await downloadVersionFile(file.current_version_id, file.latest_filename);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tải xuống tệp.');
    }
  }

  const deletable = files.filter((f) => f.can_delete);
  const allSelected = deletable.length > 0 && deletable.every((f) => selected.has(Number(f.id)));
  const someSelected = deletable.some((f) => selected.has(Number(f.id)));

  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = someSelected && !allSelected;
  }, [someSelected, allSelected]);

  function toggleSelect(id: number, checked: boolean) {
    const fileId = Number(id);
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(fileId); else next.delete(fileId);
      return next;
    });
  }

  function handleDelete(ids: number[], label: string) {
    if (ids.length === 0) return;
    setPendingDelete({ ids, label });
  }

  async function executeDelete() {
    if (!pendingDelete) return;
    const { ids } = pendingDelete;
    setDeleting(true); setError(null); setNotice(null);
    try {
      const res = ids.length === 1
        ? await apiRequest<{ deleted: number[] }>(`/api/files/${ids[0]}`, { method: 'DELETE' })
        : await apiRequest<{ deleted: number[]; denied: number[] }>('/api/files/delete-many', { method: 'POST', body: JSON.stringify({ ids }) });
      setSelected(new Set());
      setNotice(`Đã xóa ${res.deleted.length} tài liệu.`);
      setPendingDelete(null);
      await loadFiles();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không xóa được tài liệu.');
    } finally { setDeleting(false); }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-xl font-bold text-slate-900">Tài liệu</h1>
        {projects.length > 0 && (
          <button type="button" onClick={() => onUploadNewVersion(projects[0].id, null, 0)} className="btn-primary">
            <UploadCloud className="w-4 h-4" /><span>Đăng tài liệu</span>
          </button>
        )}
      </div>

      {notice && (
        <div role="status" className="rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm text-slate-900">{notice}</div>
      )}
      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {!loading && hasGroup === false ? (
        <NoGroupState role={user.role} />
      ) : (
      <>
      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <form onSubmit={handleSearch} className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Tìm kiếm tài liệu"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm tài liệu..."
              className="w-full sm:w-64 rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm focus:border-red-600 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="btn-neutral"
          >
            Tìm kiếm
          </button>
        </form>
      </div>

      {deletable.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={deleting || selected.size === 0}
            onClick={() => void handleDelete([...selected], `${selected.size} tài liệu đã chọn`)}
            className="btn-danger btn-sm disabled:opacity-50">
            <Trash2 className="w-3.5 h-3.5" /><span>Xóa đã chọn ({selected.size})</span>
          </button>
        </div>
      )}

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Đang tải...</div>
        ) : files.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">
            Chưa có tài liệu. Bấm Đăng tài liệu để gửi file Word, PowerPoint, Excel, PDF cho cả nhóm đọc.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4 w-10">
                    {deletable.length > 0 && (
                      <input ref={selectAllRef} type="checkbox" checked={allSelected} aria-label="Chọn tất cả tài liệu xóa được"
                        onChange={(e) => setSelected(e.target.checked ? new Set(deletable.map((f) => Number(f.id))) : new Set())} />
                    )}
                  </th>
                  <th className="py-3 px-4">Tài liệu</th>
                  <th className="py-3 px-4">Người đăng</th>
                  <th className="py-3 px-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {files.map((f) => (
                  <tr key={f.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3.5 px-4">
                      {f.can_delete && (
                        <input type="checkbox" checked={selected.has(Number(f.id))}
                          aria-label={`Chọn ${f.latest_filename} để xóa`}
                          onChange={(e) => toggleSelect(f.id, e.target.checked)} />
                      )}
                    </td>
                    <td className="py-3.5 px-4 max-w-xs">
                      <div className="flex items-center gap-3">
                        <FileTypeIcon filename={f.latest_filename} />
                        <div className="font-semibold text-slate-900 truncate">{f.latest_filename}</div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <Avatar name={f.uploader_name} src={f.uploader_avatar} size="sm" />
                        <span className="text-slate-800 text-xs font-medium">{f.uploader_name}</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button type="button" onClick={() => handleDownload(f)}
                          aria-label={`Tải xuống ${f.latest_filename}`} className="btn-neutral btn-sm">
                          <Download className="w-3.5 h-3.5" /><span>Tải xuống</span>
                        </button>
                        {f.can_delete && (
                          <button type="button" disabled={deleting}
                            onClick={() => void handleDelete([f.id], `tài liệu "${f.latest_filename}"`)}
                            aria-label={`Xóa ${f.latest_filename}`} className="btn-danger btn-sm disabled:opacity-50">
                            <Trash2 className="w-3.5 h-3.5" /><span>Xóa</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      </>
      )}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Xác nhận xóa tài liệu"
        message={pendingDelete ? `Xóa ${pendingDelete.label}? Không khôi phục được.` : ''}
        confirmLabel="Xóa tài liệu"
        busy={deleting}
        onConfirm={() => { void executeDelete(); }}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
