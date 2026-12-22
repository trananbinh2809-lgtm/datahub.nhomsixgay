import { useEffect, useState, type FormEvent } from 'react';
import {
  Award,
  Check,
  Copy,
  Download,
  GitCompare,
  RotateCcw,
  Search,
} from 'lucide-react';
import { apiRequest, downloadVersionFile } from '../api/client.ts';
import type { FileAsset, FileVersion, User } from '../types.ts';
import { copyText } from '../utils/clipboard.ts';
import { formatBytes, formatVietnamDateTime } from '../utils/hubLogic.ts';
import { Avatar } from './Avatar.tsx';
import { Modal } from './Modal.tsx';

interface VersionHistoryViewProps {
  user: User;
  initialAssetId?: number | null;
  onClearAssetFilter: () => void;
}

interface CompareResult {
  left: FileVersion;
  right: FileVersion;
  diff: {
    lines: Array<{
      type: 'same' | 'added' | 'removed';
      oldLineNumber: number | null;
      newLineNumber: number | null;
      text: string;
    }>;
    addedCount: number;
    removedCount: number;
    unchangedCount: number;
  };
}

export function VersionHistoryView({
  user,
  initialAssetId = null,
  onClearAssetFilter,
}: VersionHistoryViewProps) {
  const [assets, setAssets] = useState<FileAsset[]>([]);
  const [selectedAssetId, setSelectedAssetId] = useState<string>(
    initialAssetId ? String(initialAssetId) : 'all',
  );
  const [versions, setVersions] = useState<FileVersion[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Compare selection
  const [compareIds, setCompareIds] = useState<number[]>([]);
  const [compareResult, setCompareResult] = useState<CompareResult | null>(null);
  const [copiedVersionId, setCopiedVersionId] = useState<number | null>(null);

  const canMarkOfficial = user.role === 'admin' || user.role === 'leader';
  const canRestore = user.role !== 'lecturer';

  useEffect(() => {
    if (initialAssetId) {
      setSelectedAssetId(String(initialAssetId));
    }
  }, [initialAssetId]);

  async function loadData() {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (selectedAssetId !== 'all') qs.set('assetId', selectedAssetId);
      if (search.trim()) qs.set('search', search.trim());

      const [aRes, vRes] = await Promise.all([
        apiRequest<{ files: FileAsset[] }>('/api/files'),
        apiRequest<{ versions: FileVersion[] }>(`/api/versions?${qs.toString()}`),
      ]);
      setAssets(aRes.files);
      setVersions(vRes.versions);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Không tải được lịch sử phiên bản.',
      });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [selectedAssetId]);

  async function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    await loadData();
  }

  async function handleDownload(v: FileVersion) {
    setFeedback(null);
    try {
      await downloadVersionFile(v.id, v.original_filename);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Lỗi tải phiên bản.' });
    }
  }

  async function handleMarkOfficial(v: FileVersion) {
    setFeedback(null);
    try {
      await apiRequest(`/api/versions/${v.id}/official`, { method: 'POST' });
      setFeedback({
        type: 'ok',
        text: `Đã đánh dấu phiên bản v${v.version_number} (${v.original_filename}) là phiên bản chính thức.`,
      });
      await loadData();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Lỗi đánh dấu bản chính thức.' });
    }
  }

  async function handleRestore(v: FileVersion) {
    setFeedback(null);
    try {
      const res = await apiRequest<{ versionNumber: number }>(`/api/versions/${v.id}/restore`, {
        method: 'POST',
      });
      setFeedback({
        type: 'ok',
        text: `Đã khôi phục nội dung v${v.version_number} thành phiên bản mới v${res.versionNumber} (không ghi đè lịch sử cũ).`,
      });
      await loadData();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Lỗi khôi phục phiên bản.' });
    }
  }

  function toggleCompare(versionId: number) {
    setCompareIds((prev) => {
      if (prev.includes(versionId)) return prev.filter((id) => id !== versionId);
      if (prev.length >= 2) return [prev[1], versionId];
      return [...prev, versionId];
    });
  }

  async function handleRunCompare() {
    if (compareIds.length !== 2) return;
    setFeedback(null);
    try {
      // Ensure older version is left, newer version is right
      const [idA, idB] = compareIds;
      const vA = versions.find((v) => v.id === idA);
      const vB = versions.find((v) => v.id === idB);
      const leftId = vA && vB && vA.version_number > vB.version_number ? idB : idA;
      const rightId = leftId === idA ? idB : idA;

      const res = await apiRequest<CompareResult>(
        `/api/versions/compare?leftId=${leftId}&rightId=${rightId}`,
      );
      setCompareResult(res);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Không thể so sánh hai phiên bản này.',
      });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">Lịch sử phiên bản</h1>
        </div>

        {compareIds.length === 2 && (
          <button
            type="button"
            onClick={handleRunCompare}
            className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 whitespace-nowrap shrink-0"
          >
            <GitCompare className="w-4 h-4" />
            <span>So sánh 2 phiên bản đã chọn</span>
          </button>
        )}
      </div>

      {feedback && (
        <div
          role="status"
          className={`rounded-lg border px-4 py-3 text-sm ${
            feedback.type === 'ok'
              ? 'border-slate-300 bg-white text-slate-900'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <select
            aria-label="Chọn tài liệu để xem lịch sử phiên bản"
            value={selectedAssetId}
            onChange={(e) => {
              const val = e.target.value;
              setSelectedAssetId(val);
              setCompareIds([]);
              if (val === 'all') onClearAssetFilter();
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-red-600 focus:outline-none"
          >
            <option value="all">Tất cả tài liệu ({assets.length})</option>
            {assets.map((a) => (
              <option key={a.id} value={String(a.id)}>
                {a.logical_name} — {a.project_name} ({a.version_count} bản)
              </option>
            ))}
          </select>

          {compareIds.length > 0 && (
            <span className="text-xs text-red-700 font-medium">
              Đã chọn {compareIds.length}/2 phiên bản để so sánh
            </span>
          )}
        </div>

        <form onSubmit={handleSearchSubmit} className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Tìm theo tên tệp hoặc mã SHA-256"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm tên phiên bản hoặc SHA-256..."
              className="w-full sm:w-64 rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm focus:border-red-600 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Lọc
          </button>
        </form>
      </div>

      {/* Versions List */}
      <div className="space-y-3">
        {loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
            Đang tải lịch sử phiên bản...
          </div>
        ) : versions.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
            Chưa có phiên bản nào phù hợp.
          </div>
        ) : (
          versions.map((v) => {
            const selectedForCompare = compareIds.includes(v.id);
            return (
              <div
                key={v.id}
                className={`bg-white border rounded-xl p-5 space-y-3 ${
                  v.is_official === 1 ? 'border-red-300' : 'border-slate-200'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                      <span className="font-mono font-bold text-red-700 tabular-nums">
                        ID #{v.id} · v{v.version_number}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">|</span>
                      <span className="font-medium text-slate-700">{v.project_name}</span>
                      {v.is_official === 1 && (
                        <>
                          <span className="text-slate-300" aria-hidden="true">|</span>
                          <span className="font-semibold text-slate-900">
                            Phiên bản chính thức
                          </span>
                        </>
                      )}
                      {v.restored_from_version_number && (
                        <>
                          <span className="text-slate-300" aria-hidden="true">|</span>
                          <span className="text-slate-600">
                            Khôi phục từ v{v.restored_from_version_number}
                          </span>
                        </>
                      )}
                    </div>

                    {v.task_title && (
                      <div className="text-xs text-slate-500">
                        Nhiệm vụ: <span className="text-slate-700 font-medium">{v.task_title}</span>
                      </div>
                    )}

                    <h3 className="font-display text-base font-bold text-slate-900 break-all">
                      {v.original_filename}
                    </h3>

                    <p className="text-sm text-slate-700">{v.work_summary}</p>
                    {v.update_notes && (
                      <p className="text-xs text-slate-500">Ghi chú: {v.update_notes}</p>
                    )}
                  </div>

                  {/* Version Action Controls */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {v.isDiffable && (
                      <button
                        type="button"
                        onClick={() => toggleCompare(v.id)}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          selectedForCompare
                            ? 'border-red-600 bg-red-50 text-red-700'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <GitCompare className="w-3.5 h-3.5" />
                        <span>{selectedForCompare ? 'Đã chọn so sánh' : 'Chọn so sánh'}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleDownload(v)}
                      aria-label={`Tải phiên bản v${v.version_number} ${v.original_filename}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Tải bản này</span>
                    </button>

                    {canRestore && (
                      <button
                        type="button"
                        onClick={() => handleRestore(v)}
                        aria-label={`Khôi phục phiên bản v${v.version_number}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Khôi phục</span>
                      </button>
                    )}

                    {canMarkOfficial && v.is_official !== 1 && (
                      <button
                        type="button"
                        onClick={() => handleMarkOfficial(v)}
                        aria-label={`Đánh dấu v${v.version_number} là phiên bản chính thức`}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 whitespace-nowrap"
                      >
                        <Award className="w-3.5 h-3.5" />
                        <span>Đánh dấu chính thức</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Metadata & Integrity Footer */}
                <div className="pt-3 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs text-slate-600">
                  <div className="flex items-center gap-2">
                    <Avatar name={v.uploader_name} src={v.uploader_avatar} size="sm" />
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 truncate">{v.uploader_name}</div>
                      <div className="text-slate-500 tabular-nums">
                        {formatVietnamDateTime(v.created_at)}
                      </div>
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Dung lượng</div>
                    <div className="font-mono font-medium text-slate-800 tabular-nums">
                      {formatBytes(v.file_size)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Mã toàn vẹn SHA-256</div>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-slate-800 truncate" title={v.sha256_hash}>
                        {v.sha256_hash}
                      </span>
                      <button
                        type="button"
                        aria-label={`Sao chép mã SHA-256 của phiên bản v${v.version_number}`}
                        onClick={() => {
                          void copyText(v.sha256_hash).then((ok) => {
                            if (ok) {
                              setCopiedVersionId(v.id);
                              setTimeout(() => setCopiedVersionId(null), 1500);
                            } else {
                              setFeedback({ type: 'err', text: 'Không sao chép được mã SHA-256.' });
                            }
                          });
                        }}
                        className="p-1 rounded text-slate-500 hover:text-red-600 hover:bg-slate-100 shrink-0"
                      >
                        {copiedVersionId === v.id ? (
                          <Check className="w-3.5 h-3.5 text-slate-700" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Diff Modal */}
      <Modal
        open={Boolean(compareResult)}
        title={
          compareResult
            ? `So sánh v${compareResult.left.version_number} (${compareResult.left.original_filename}) -> v${compareResult.right.version_number} (${compareResult.right.original_filename})`
            : ''
        }
        onClose={() => setCompareResult(null)}
      >
        {compareResult && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
              <span className="text-slate-900 font-semibold">
                +{compareResult.diff.addedCount} dòng thêm
              </span>
              <span className="text-red-700 font-semibold">
                -{compareResult.diff.removedCount} dòng xóa
              </span>
              <span className="text-slate-500">
                {compareResult.diff.unchangedCount} dòng giữ nguyên
              </span>
            </div>
            <div className="overflow-auto rounded-lg border border-slate-200 bg-slate-50 font-mono text-xs divide-y divide-slate-200/60">
              {compareResult.diff.lines.map((line, idx) => (
                <div
                  key={idx}
                  className={`flex items-start px-4 py-1 ${
                    line.type === 'added'
                      ? 'bg-slate-100 text-slate-900 font-semibold'
                      : line.type === 'removed'
                        ? 'bg-red-50 text-red-900'
                        : 'bg-white text-slate-700'
                  }`}
                >
                  <span className="w-10 text-right pr-2 text-slate-400 select-none tabular-nums shrink-0">
                    {line.oldLineNumber ?? ''}
                  </span>
                  <span className="w-10 text-right pr-3 text-slate-400 select-none tabular-nums shrink-0">
                    {line.newLineNumber ?? ''}
                  </span>
                  <span className="w-5 font-bold select-none shrink-0">
                    {line.type === 'added' ? '+' : line.type === 'removed' ? '-' : ' '}
                  </span>
                  <span className="whitespace-pre-wrap break-all">{line.text || ' '}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
