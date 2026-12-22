import { useEffect, useState } from 'react';
import { apiRequest, downloadApiFile } from '../api/client.ts';
import { FeedbackToast } from './FeedbackToast.tsx';
import { EmptyState, NoGroupState } from './EmptyState.tsx';
import { useDataChanged } from '../utils/realtime.ts';
import type { User } from '../types.ts';

interface ScoreRow {
  taskId: number; taskCode: string; title: string; weightPercent: number; effectiveWeightPercent: number;
  evaluatedPercent: number | null; score: number | null; status: string;
  dueDate: string; submittedAt: string | null; lateMinutes: number; late: boolean;
  assigneeName: string; studentCode: string; projectName: string; groupName: string;
  className: string; evaluatorName: string; evaluationNote: string;
}
interface ProjectSummaryItem {
  projectId: number; projectName: string; groupId: number; groupName: string;
  totalWeight: number; effectiveTotalWeight: number; normalized: boolean; weightComplete: boolean;
  groupPercent: number; autoGroupScore: number; lecturerScore: number | null; groupScore: number;
  scoringMode: 'webpa_soft' | 'webpa_strict'; memberCount: number; evaluatedCount: number; taskCount: number;
}
interface StudentSummaryItem {
  userId: number; studentCode: string; fullName: string; groupId: number; groupName: string;
  projectCount: number; taskCount: number; totalWeight: number; assignedWeightPercent: number;
  qualityPercent: number; contributionPercent: number; contributionFactor: number;
  percent: number; score: number;
}
interface Summary {
  projects: ProjectSummaryItem[];
  students: StudentSummaryItem[];
}
interface MineScore {
  hasGroup?: boolean;
  percent: number | null;
  score: number | null;
  contributionPercent: number | null;
  qualityPercent: number | null;
  assignedWeightPercent: number | null;
  contributionFactor: number | null;
  scoringMode?: 'webpa_soft' | 'webpa_strict';
  groupPercent: number | null;
  groupScore: number | null;
  lecturerScore: number | null;
  rows: ScoreRow[];
  history: Array<Record<string, unknown>>;
}
interface ChartPoint { date: string; progress_percent: number; approved_percent: number; overdue_count: number }

export function ScoresView({ user }: { user: User }) {
  const isLecturer = user.role === 'lecturer';
  const isLeader = user.role === 'leader';
  const canEditLecturerScore = isLecturer || user.role === 'admin';
  const canEditScoringMode = isLecturer || isLeader || user.role === 'admin';
  const [scope, setScope] = useState<'group' | 'class'>(isLecturer ? 'class' : 'group');
  const [scopeId, setScopeId] = useState<number>(0);
  const [options, setOptions] = useState<Array<{ id: number; name: string }>>([]);
  const [rows, setRows] = useState<ScoreRow[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [mine, setMine] = useState<MineScore | null>(null);
  const [chart, setChart] = useState<ChartPoint[]>([]);
  const [google, setGoogle] = useState<{ configured: boolean; connected: boolean; googleEmail: string } | null>(null);
  const [syncInfo, setSyncInfo] = useState<{ spreadsheetUrl: string; lastStatus: string; lastError: string; lastSyncedAt: string | null } | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [evalInputs, setEvalInputs] = useState<Record<number, string>>({});
  const [evalNotes, setEvalNotes] = useState<Record<number, string>>({});
  const [weightInputs, setWeightInputs] = useState<Record<number, string>>({});
  const [lecturerScoreInputs, setLecturerScoreInputs] = useState<Record<number, string>>({});
  const [busyProjectId, setBusyProjectId] = useState<number | null>(null);

  async function loadOptions(nextScope: 'group' | 'class') {
    try {
      if (nextScope === 'class') {
        const res = await apiRequest<{ classes: Array<{ id: number; name: string }> }>('/api/classes');
        setOptions(res.classes);
        if (res.classes.length > 0) setScopeId(res.classes[0].id);
      } else {
        const res = await apiRequest<{ groups: Array<{ id: number; name: string }> }>('/api/groups');
        setOptions(res.groups);
        if (res.groups.length > 0) setScopeId(res.groups[0].id);
      }
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Không tải được danh sách.' });
    }
  }

  async function loadScores() {
    if (!scopeId) { setLoading(false); return; }
    setLoading(true);
    try {
      const res = await apiRequest<{ rows: ScoreRow[]; summary: Summary }>(`/api/scores?scope=${scope}&id=${scopeId}`);
      setRows(res.rows);
      setSummary(res.summary);
      setWeightInputs(Object.fromEntries(res.rows.map((r) => [r.taskId, String(r.weightPercent)])));
      setLecturerScoreInputs(
        Object.fromEntries(
          res.summary.projects.map((p) => [p.projectId, p.lecturerScore !== null ? String(p.lecturerScore) : '']),
        ),
      );
      const chartRes = await apiRequest<{ points: ChartPoint[] }>(
        scope === 'class' ? `/api/progress/chart?classId=${scopeId}` : `/api/progress/chart?groupId=${scopeId}`,
      ).catch(() => ({ points: [] }));
      setChart(chartRes.points);
      const st = await apiRequest<{ sync: typeof syncInfo }>(`/api/scores/sheets/status?scope=${scope}&id=${scopeId}`).catch(() => ({ sync: null }));
      setSyncInfo(st.sync);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Không tải được bảng điểm.' });
    } finally {
      setLoading(false);
    }
  }

  useDataChanged(() => {
    if (user.role === 'member') {
      apiRequest<typeof mine>('/api/scores/mine').then(setMine).catch(() => undefined);
    } else {
      void loadOptions(scope).then(() => loadScores()).catch(() => undefined);
    }
  });

  useEffect(() => {
    apiRequest<{ configured: boolean; connected: boolean; googleEmail: string }>('/api/integrations/google/status')
      .then(setGoogle).catch(() => setGoogle(null));
    if (user.role === 'member') {
      apiRequest<typeof mine>('/api/scores/mine').then(setMine).catch(() => setMine(null)).finally(() => setLoading(false));
    } else {
      void loadOptions(scope);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (user.role !== 'member') void loadScores();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeId, scope]);

  async function evaluate(taskId: number) {
    const raw = evalInputs[taskId];
    const current = rows.find((r) => r.taskId === taskId)?.evaluatedPercent;
    const percent = Number(raw !== undefined ? raw : current);
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
      setFeedback({ type: 'err', text: 'Nhập phần trăm từ 0 đến 100.' });
      return;
    }
    try {
      await apiRequest(`/api/tasks/${taskId}/evaluate`, {
        method: 'POST',
        body: JSON.stringify({ percent, note: evalNotes[taskId] || '' }),
      });
      setFeedback({ type: 'ok', text: 'Đã đánh giá.' });
      await loadScores();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Không đánh giá được.' });
    }
  }

  async function saveTaskWeight(taskId: number) {
    const weightPercent = Number(weightInputs[taskId]);
    if (!Number.isFinite(weightPercent) || weightPercent < 0 || weightPercent > 100) {
      setFeedback({ type: 'err', text: 'Trọng số phải từ 0 đến 100.' });
      return;
    }
    try {
      await apiRequest(`/api/tasks/${taskId}`, {
        method: 'PATCH',
        body: JSON.stringify({ weightPercent }),
      });
      setFeedback({ type: 'ok', text: 'Đã cập nhật trọng số.' });
      await loadScores();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Không cập nhật được trọng số.' });
    }
  }

  async function equalizeProjectWeights(projectId: number) {
    setBusyProjectId(projectId);
    try {
      await apiRequest(`/api/projects/${projectId}/weights/equalize`, { method: 'POST', body: '{}' });
      setFeedback({ type: 'ok', text: 'Đã chia đều trọng số 100%.' });
      await loadScores();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Không chia đều được trọng số.' });
    } finally {
      setBusyProjectId(null);
    }
  }

  async function updateProjectScoring(projectId: number, payload: { scoringMode?: 'webpa_soft' | 'webpa_strict'; lecturerScore?: number | null }) {
    setBusyProjectId(projectId);
    try {
      await apiRequest(`/api/projects/${projectId}/scoring`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setFeedback({ type: 'ok', text: 'Đã cập nhật cấu hình tính điểm.' });
      await loadScores();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Không cập nhật được cấu hình điểm.' });
    } finally {
      setBusyProjectId(null);
    }
  }

  async function connectGoogle() {
    try {
      const res = await apiRequest<{ url: string }>('/api/integrations/google/connect');
      window.location.href = res.url;
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Không kết nối được Google.' });
    }
  }

  async function syncSheets() {
    try {
      const res = await apiRequest<{ spreadsheetUrl: string }>('/api/scores/sheets/sync', {
        method: 'POST', body: JSON.stringify({ scope, id: scopeId }),
      });
      setFeedback({ type: 'ok', text: 'Đã đồng bộ Google Sheets.' });
      setSyncInfo({ spreadsheetUrl: res.spreadsheetUrl, lastStatus: 'ok', lastError: '', lastSyncedAt: new Date().toISOString() });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Đồng bộ thất bại.' });
    }
  }

  const maxChart = Math.max(100, ...chart.map((p) => p.progress_percent));

  if (user.role === 'member') {
    return (
      <div className="space-y-6">
        <h1 className="font-display text-xl font-bold text-slate-900">Điểm của mình</h1>
        {loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">Đang tải...</div>
        ) : mine && mine.hasGroup === false ? (
          <NoGroupState role={user.role} />
        ) : (
          <>
            <section className="bg-white border border-slate-200 rounded-xl p-6 grid grid-cols-2 lg:grid-cols-4 gap-6">
              <div><div className="text-xs text-slate-500">Đóng góp thực trong nhóm</div>
                <div className="font-display text-2xl font-bold tabular-nums mt-1">{mine?.contributionPercent ?? 'Chưa có'}{mine?.contributionPercent !== null && mine?.contributionPercent !== undefined ? '%' : ''}</div></div>
              <div><div className="text-xs text-slate-500">Điểm cá nhân</div>
                <div className="font-display text-2xl font-bold tabular-nums text-red-700 mt-1">{mine?.score ?? 'Chưa có'}</div></div>
              <div><div className="text-xs text-slate-500">Hoàn thành việc nhận</div>
                <div className="font-display text-2xl font-bold tabular-nums mt-1">{mine?.qualityPercent ?? 'Chưa có'}{mine?.qualityPercent !== null && mine?.qualityPercent !== undefined ? '%' : ''}</div></div>
              <div><div className="text-xs text-slate-500">Điểm nhóm{mine?.lecturerScore !== null && mine?.lecturerScore !== undefined ? ' (GV)' : ''}</div>
                <div className="font-display text-2xl font-bold tabular-nums mt-1">{mine?.groupScore ?? 'Chưa có'}</div></div>
            </section>
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200"><h2 className="font-display text-base font-semibold">Nhiệm vụ của mình</h2></div>
              <div className="overflow-x-auto"><table className="data-table text-sm">
                <thead><tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                  <th scope="col" className="py-3 px-5">Mã</th><th scope="col" className="py-3 px-5">Nhiệm vụ</th>
                  <th scope="col" className="py-3 px-5 text-right">Trọng số</th><th scope="col" className="py-3 px-5 text-right">Hoàn thành</th>
                  <th scope="col" className="py-3 px-5 text-right">Điểm NV</th><th scope="col" className="py-3 px-5">Nộp</th>
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {(mine?.rows || []).map((r) => (
                    <tr key={r.taskId}><td className="py-3 px-5 font-mono text-xs">{r.taskCode || '-'}</td>
                      <td className="py-3 px-5 font-medium">{r.title}</td>
                      <td className="py-3 px-5 text-right tabular-nums">
                        {r.weightPercent}%
                        {Math.abs(r.effectiveWeightPercent - r.weightPercent) >= 0.1 && (
                          <span className="ml-1 text-xs text-slate-500">({r.effectiveWeightPercent}%)</span>
                        )}
                      </td>
                      <td className="py-3 px-5 text-right tabular-nums">{r.evaluatedPercent ?? '-'}{r.evaluatedPercent !== null ? '%' : ''}</td>
                      <td className="py-3 px-5 text-right tabular-nums font-semibold">{r.score ?? '-'}</td>
                      <td className="py-3 px-5 text-xs">{r.late ? `Trễ ${r.lateMinutes} phút` : r.submittedAt ? 'Đúng hạn' : 'Chưa nộp'}</td></tr>
                  ))}
                </tbody></table></div>
            </section>
            {(mine?.history || []).length > 0 && (
              <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
                <h2 className="font-display text-base font-semibold">Lịch sử đánh giá</h2>
                {(mine?.history || []).map((h, i) => (
                  <div key={i} className="text-sm text-slate-700">
                    {String(h.task_code || h.task_title)}: {String(h.old_percent ?? '-')}% -&gt; {String(h.new_percent ?? '-')}%
                    {h.note ? ` · ${String(h.note)}` : ''} · {String(h.evaluator_name)}
                  </div>
                ))}
              </section>
            )}
          </>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
        <h1 className="font-display text-xl font-bold text-slate-900">Bảng điểm</h1>
        <div className="page-actions">
          {isLecturer && (
            <select aria-label="Phạm vi" value={scope}
              onChange={(e) => { const v = e.target.value as 'group' | 'class'; setScope(v); void loadOptions(v); }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
              <option value="class">Lớp học phần</option>
              <option value="group">Nhóm</option>
            </select>
          )}
          <select aria-label="Chọn phạm vi điểm" value={scopeId} onChange={(e) => setScopeId(Number(e.target.value))}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
            {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
          <button type="button" className="btn-excel"
            onClick={() => downloadApiFile(`/api/scores/export.xlsx?scope=${scope}&id=${scopeId}`, 'datahub-bang-diem.xlsx')
              .catch((err) => setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Không xuất được Excel.' }))}>
            Xuất Excel
          </button>
          <button type="button" className="btn-pdf"
            onClick={() => downloadApiFile(scope === 'class' ? `/api/progress/export.pdf?classId=${scopeId}` : `/api/progress/export.pdf?groupId=${scopeId}`, 'datahub-tien-do.pdf')
              .catch((err) => setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Không xuất được PDF.' }))}>
            Xuất PDF
          </button>
          {google?.configured && (google.connected ? (
            <>
              <button type="button" className="btn-primary" onClick={syncSheets}>Đồng bộ Google Sheets</button>
              {syncInfo?.spreadsheetUrl && (
                <a className="btn-secondary" href={syncInfo.spreadsheetUrl} target="_blank" rel="noreferrer">Mở bảng tính</a>
              )}
            </>
          ) : (
            <button type="button" className="btn-primary" onClick={connectGoogle}>Kết nối Google</button>
          ))}
        </div>
      </div>

      <FeedbackToast feedback={feedback} onClose={() => setFeedback(null)} />
      {!loading && options.length === 0 && (
        user.role === 'lecturer' ? (
          <EmptyState title="Chưa có lớp hoặc nhóm để xem điểm" hint="Tạo lớp học phần và để trưởng nhóm tạo nhóm trong lớp, bảng điểm sẽ hiện tại đây." />
        ) : (
          <NoGroupState role={user.role} />
        )
      )}
      {syncInfo?.lastStatus === 'error' && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          Đồng bộ lỗi: {syncInfo.lastError}
        </div>
      )}

      {summary && (
        <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {summary.projects.map((p) => (
            <div key={p.projectId} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div>
                <div className="font-semibold text-slate-900">{p.projectName}</div>
                <div className="text-xs text-slate-500">{p.groupName} · {p.memberCount} thành viên</div>
              </div>
              <div className="flex items-baseline gap-3">
                <span className="font-display text-2xl font-bold tabular-nums text-red-700">{p.groupScore}</span>
                <span className="text-sm text-slate-600 tabular-nums">
                  {p.lecturerScore !== null ? `GV chấm (tiến độ ${p.groupPercent}%)` : `${p.groupPercent}% tiến độ`}
                </span>
              </div>
              {p.normalized && (
                <div className="text-xs text-slate-600">
                  Trọng số nhập {p.totalWeight}% - đang tự chuẩn hóa về 100%.
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
                {canEditScoringMode && (
                  <select
                    aria-label={`Chế độ tính điểm ${p.projectName}`}
                    value={p.scoringMode}
                    disabled={busyProjectId === p.projectId}
                    onChange={(e) => void updateProjectScoring(p.projectId, { scoringMode: e.target.value as 'webpa_soft' | 'webpa_strict' })}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="webpa_soft">Đóng góp: Mềm 50/50</option>
                    <option value="webpa_strict">Đóng góp: Chặt 100%</option>
                  </select>
                )}
                {isLeader && (
                  <button
                    type="button"
                    disabled={busyProjectId === p.projectId}
                    onClick={() => void equalizeProjectWeights(p.projectId)}
                    className="btn-secondary btn-sm"
                  >
                    Chia đều 100%
                  </button>
                )}
                {canEditLecturerScore && (
                  <div className="flex items-center gap-1.5">
                    <input
                      aria-label={`Điểm nhóm GV ${p.projectName}`}
                      type="number"
                      min={0}
                      max={10}
                      step="0.1"
                      placeholder={`Tự tính ${p.autoGroupScore}`}
                      value={lecturerScoreInputs[p.projectId] ?? ''}
                      onChange={(e) => setLecturerScoreInputs((prev) => ({ ...prev, [p.projectId]: e.target.value }))}
                      className="w-24 rounded-lg border border-slate-300 px-2 py-1 text-xs tabular-nums"
                    />
                    <button
                      type="button"
                      disabled={busyProjectId === p.projectId}
                      onClick={() => {
                        const raw = (lecturerScoreInputs[p.projectId] ?? '').trim();
                        void updateProjectScoring(p.projectId, { lecturerScore: raw === '' ? null : Number(raw) });
                      }}
                      className="btn-primary btn-sm"
                    >
                      Lưu điểm GV
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </section>
      )}

      {chart.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="font-display text-base font-semibold">Biểu đồ tiến độ</h2>
          <div className="mt-4 flex items-end gap-2 h-36 overflow-x-auto">
            {chart.map((p) => (
              <div key={String(p.date)} className="flex min-w-10 flex-col items-center gap-1">
                <span className="text-xs tabular-nums">{p.progress_percent}%</span>
                <div className="w-8 rounded-t bg-red-600" style={{ height: `${Math.max(4, (p.progress_percent / maxChart) * 100)}px` }} />
                <span className="text-[10px] text-slate-500">{String(p.date).slice(5, 10)}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Đang tải...</div>
        ) : rows.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">Chưa có nhiệm vụ.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table min-w-[980px] text-sm">
              <thead><tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                <th scope="col" className="py-3 px-4">Mã nhiệm vụ</th><th scope="col" className="py-3 px-4">Nhiệm vụ</th>
                <th scope="col" className="py-3 px-4">Mã sinh viên</th><th scope="col" className="py-3 px-4">Họ tên</th>
                <th scope="col" className="py-3 px-4 text-right">Trọng số</th><th scope="col" className="py-3 px-4 text-right">Hoàn thành</th>
                <th scope="col" className="py-3 px-4 text-right">Điểm NV</th><th scope="col" className="py-3 px-4">Nộp</th>
                {isLeader && <th scope="col" className="py-3 px-4">Đánh giá</th>}
              </tr></thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.taskId}>
                    <td className="py-3 px-4 font-mono text-xs">{r.taskCode || '-'}</td>
                    <td className="py-3 px-4"><div className="font-medium">{r.title}</div><div className="text-xs text-slate-500">{r.groupName} · {r.projectName}</div></td>
                    <td className="py-3 px-4 font-mono text-xs">{r.studentCode || '-'}</td>
                    <td className="py-3 px-4">{r.assigneeName || 'Chưa giao'}</td>
                    <td className="py-3 px-4 text-right tabular-nums">
                      {isLeader ? (
                        <div className="inline-flex items-center gap-1.5 justify-end">
                          <input
                            aria-label={`Trọng số ${r.title}`}
                            type="number"
                            min={0}
                            max={100}
                            step="0.1"
                            value={weightInputs[r.taskId] ?? String(r.weightPercent)}
                            onChange={(e) => setWeightInputs((prev) => ({ ...prev, [r.taskId]: e.target.value }))}
                            className="w-16 rounded-lg border border-slate-300 px-2 py-1 text-right text-xs tabular-nums"
                          />
                          <button type="button" onClick={() => void saveTaskWeight(r.taskId)} className="btn-neutral btn-sm">Lưu</button>
                          {Math.abs(r.effectiveWeightPercent - r.weightPercent) >= 0.1 && (
                            <span className="text-xs text-slate-500">({r.effectiveWeightPercent}%)</span>
                          )}
                        </div>
                      ) : (
                        <>
                          {r.weightPercent}%
                          {Math.abs(r.effectiveWeightPercent - r.weightPercent) >= 0.1 && (
                            <span className="ml-1 text-xs text-slate-500">({r.effectiveWeightPercent}%)</span>
                          )}
                        </>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums">{r.evaluatedPercent ?? '-'}{r.evaluatedPercent !== null ? '%' : ''}</td>
                    <td className="py-3 px-4 text-right tabular-nums font-semibold">{r.score ?? '-'}</td>
                    <td className="py-3 px-4 text-xs">{r.late ? `Trễ ${r.lateMinutes} phút` : r.submittedAt ? 'Đúng hạn' : 'Chưa nộp'}</td>
                    {isLeader && (
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <input aria-label={`Phần trăm ${r.title}`} type="number" min={0} max={100}
                            value={evalInputs[r.taskId] ?? (r.evaluatedPercent ?? '')}
                            onChange={(e) => setEvalInputs((v) => ({ ...v, [r.taskId]: e.target.value }))}
                            className="w-20 rounded-lg border border-slate-300 px-2 py-1.5 text-sm tabular-nums" />
                          <input aria-label={`Lý do ${r.title}`} type="text" placeholder="Lý do"
                            value={evalNotes[r.taskId] ?? ''}
                            onChange={(e) => setEvalNotes((v) => ({ ...v, [r.taskId]: e.target.value }))}
                            className="w-32 rounded-lg border border-slate-300 px-2 py-1.5 text-sm" />
                          <button type="button" className="btn-primary btn-sm" onClick={() => evaluate(r.taskId)}>Chốt</button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {summary && summary.students.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200"><h2 className="font-display text-base font-semibold">Điểm cá nhân theo độ đóng góp</h2></div>
          <div className="overflow-x-auto"><table className="data-table text-sm">
            <thead><tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
              <th scope="col" className="py-3 px-5">Mã sinh viên</th><th scope="col" className="py-3 px-5">Họ tên</th>
              <th scope="col" className="py-3 px-5">Nhóm</th>
              <th scope="col" className="py-3 px-5 text-right">Khối lượng nhận</th>
              <th scope="col" className="py-3 px-5 text-right">Chất lượng</th>
              <th scope="col" className="py-3 px-5 text-right">Đóng góp thực</th>
              <th scope="col" className="py-3 px-5 text-right">Hệ số</th>
              <th scope="col" className="py-3 px-5 text-right">Điểm cá nhân</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {summary.students.map((s) => (
                <tr key={`${s.groupId}-${s.userId}`}>
                  <td className="py-3 px-5 font-mono text-xs">{s.studentCode || '-'}</td>
                  <td className="py-3 px-5 font-medium">{s.fullName}</td>
                  <td className="py-3 px-5 text-xs text-slate-600">{s.groupName}</td>
                  <td className="py-3 px-5 text-right tabular-nums">{s.assignedWeightPercent}%</td>
                  <td className="py-3 px-5 text-right tabular-nums">{s.qualityPercent}%</td>
                  <td className="py-3 px-5 text-right tabular-nums font-medium">{s.contributionPercent}%</td>
                  <td className="py-3 px-5 text-right tabular-nums text-slate-600">x{s.contributionFactor}</td>
                  <td className={`py-3 px-5 text-right tabular-nums font-semibold ${s.contributionPercent === 0 ? 'text-red-700' : 'text-slate-900'}`}>{s.score}</td>
                </tr>
              ))}
            </tbody></table></div>
        </section>
      )}
    </div>
  );
}
