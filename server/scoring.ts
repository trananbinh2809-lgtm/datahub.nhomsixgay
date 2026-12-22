export type ScoringMode = 'webpa_soft' | 'webpa_strict';

export interface ScoreTaskInput {
  task_id: number;
  task_code: string;
  title: string;
  weight_percent: number;
  evaluated_percent: number | null;
  progress_percent: number;
  status: string;
  due_date: string;
  submitted_at: string | null;
  late_minutes: number;
  assignee_id: number | null;
  assignee_name: string | null;
  student_code: string | null;
  project_id: number;
  project_name: string;
  group_id: number;
  group_name: string;
  class_name: string | null;
  evaluator_name: string | null;
  evaluated_at: string | null;
  evaluation_note: string;
  lecturer_score?: number | null;
  scoring_mode?: string | null;
}

export interface GroupMemberInput {
  group_id: number;
  user_id: number;
  full_name: string;
  student_code: string | null;
  group_role?: string;
}

export interface ProjectScoreSummary {
  projectId: number;
  projectName: string;
  groupId: number;
  groupName: string;
  totalWeight: number;
  effectiveTotalWeight: number;
  normalized: boolean;
  weightComplete: boolean;
  groupPercent: number;
  autoGroupScore: number;
  lecturerScore: number | null;
  groupScore: number;
  scoringMode: ScoringMode;
  memberCount: number;
  evaluatedCount: number;
  taskCount: number;
}

export interface StudentScoreSummary {
  userId: number;
  studentCode: string;
  fullName: string;
  groupId: number;
  groupName: string;
  projectCount: number;
  taskCount: number;
  totalWeight: number;
  assignedWeightPercent: number;
  qualityPercent: number;
  contributionPercent: number;
  contributionFactor: number;
  percent: number;
  score: number;
}

export interface ComputedScores {
  effectiveWeights: Map<number, number>;
  projects: ProjectScoreSummary[];
  students: StudentScoreSummary[];
}

export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function normalizeScoringMode(raw: unknown): ScoringMode {
  return raw === 'webpa_strict' ? 'webpa_strict' : 'webpa_soft';
}

/** Chia đều 100% thành count phần (làm tròn 2 chữ số thập phân, tổng chính xác 100.00). */
export function equalizeWeights(count: number): number[] {
  if (!Number.isInteger(count) || count <= 0) return [];
  const base = Math.floor(10000 / count) / 100;
  const result = Array.from({ length: count }, () => base);
  const used = round2(base * (count - 1));
  result[count - 1] = round2(100 - used);
  return result;
}

/**
 * Chuẩn hóa trọng số nhiệm vụ trong 1 dự án về tổng 100%:
 * - Nếu tổng trọng số nhập > 0: tỷ trọng thực = weight / sum * 100.
 * - Nếu tất cả trọng số = 0: mặc định các nhiệm vụ ngang nhau (100 / n).
 */
export function normalizeTaskWeights(
  tasks: Array<{ task_id: number; weight_percent: number }>,
): { rawTotal: number; normalized: boolean; weights: Map<number, number> } {
  const weights = new Map<number, number>();
  if (tasks.length === 0) {
    return { rawTotal: 0, normalized: false, weights };
  }
  const clean = tasks.map((t) => ({
    id: t.task_id,
    w: Math.max(0, Number(t.weight_percent) || 0),
  }));
  const rawTotal = clean.reduce((sum, item) => sum + item.w, 0);
  if (rawTotal > 0) {
    for (const item of clean) {
      weights.set(item.id, (item.w / rawTotal) * 100);
    }
  } else {
    const equal = 100 / clean.length;
    for (const item of clean) {
      weights.set(item.id, equal);
    }
  }
  return {
    rawTotal,
    normalized: Math.abs(rawTotal - 100) >= 0.01,
    weights,
  };
}

/**
 * Tính điểm nhóm & điểm cá nhân công bằng theo độ đóng góp (WebPA):
 * - Điểm cá nhân = 0 nếu chưa có đóng góp được đánh giá (earned <= 0).
 * - Nếu có đóng góp:
 *   + WebPA mềm (webpa_soft, alpha = 0.5): min(10, G * (0.5 + 0.5 * k))
 *   + WebPA chặt (webpa_strict, alpha = 1.0): min(10, G * k)
 *   với k = (p_u) / (100% / N), N là số thành viên nhóm.
 */
export function computeScoreSummary(
  rows: ScoreTaskInput[],
  members: GroupMemberInput[] = [],
): ComputedScores {
  const effectiveWeights = new Map<number, number>();
  const rowsByProject = new Map<number, ScoreTaskInput[]>();
  for (const row of rows) {
    const list = rowsByProject.get(row.project_id) || [];
    list.push(row);
    rowsByProject.set(row.project_id, list);
  }

  const membersByGroup = new Map<number, GroupMemberInput[]>();
  for (const m of members) {
    const list = membersByGroup.get(m.group_id) || [];
    if (!list.some((existing) => existing.user_id === m.user_id)) {
      list.push(m);
    }
    membersByGroup.set(m.group_id, list);
  }

  const projects: ProjectScoreSummary[] = [];
  const studentAgg = new Map<
    string,
    {
      userId: number;
      studentCode: string;
      fullName: string;
      groupId: number;
      groupName: string;
      projectCount: number;
      taskCount: number;
      assignedWeightSum: number;
      qualitySum: number;
      contributionSum: number;
      factorSum: number;
      percentSum: number;
      scoreSum: number;
    }
  >();

  for (const [, projectRows] of rowsByProject) {
    const head = projectRows[0];
    const norm = normalizeTaskWeights(projectRows);
    let groupPercentExact = 0;
    let evaluatedCount = 0;

    for (const r of projectRows) {
      const eff = norm.weights.get(r.task_id) ?? 0;
      effectiveWeights.set(r.task_id, eff);
      const evalPct = r.evaluated_percent === null || r.evaluated_percent === undefined
        ? 0
        : Math.max(0, Math.min(100, Number(r.evaluated_percent) || 0));
      groupPercentExact += (eff * evalPct) / 100;
      if (r.evaluated_percent !== null && r.evaluated_percent !== undefined) {
        evaluatedCount += 1;
      }
    }

    const scoringMode = normalizeScoringMode(head.scoring_mode);
    const lecturerScoreRaw = head.lecturer_score;
    const lecturerScore =
      lecturerScoreRaw !== null && lecturerScoreRaw !== undefined && Number.isFinite(Number(lecturerScoreRaw))
        ? Math.max(0, Math.min(10, Number(lecturerScoreRaw)))
        : null;
    const autoGroupScore = round1(groupPercentExact / 10);
    const baseGroupScoreExact = lecturerScore !== null ? lecturerScore : groupPercentExact / 10;

    // Gộp danh sách thành viên chính thức của nhóm + mọi người đang giữ nhiệm vụ (tránh mất dữ liệu nếu ai đó rời nhóm)
    const rosterMap = new Map<number, { userId: number; fullName: string; studentCode: string }>();
    for (const gm of membersByGroup.get(head.group_id) || []) {
      rosterMap.set(gm.user_id, {
        userId: gm.user_id,
        fullName: gm.full_name,
        studentCode: gm.student_code || '',
      });
    }
    for (const r of projectRows) {
      if (r.assignee_id && !rosterMap.has(r.assignee_id)) {
        rosterMap.set(r.assignee_id, {
          userId: r.assignee_id,
          fullName: r.assignee_name || '',
          studentCode: r.student_code || '',
        });
      }
    }
    const roster = Array.from(rosterMap.values());
    const memberCount = roster.length;

    projects.push({
      projectId: head.project_id,
      projectName: head.project_name,
      groupId: head.group_id,
      groupName: head.group_name,
      totalWeight: round1(norm.rawTotal),
      effectiveTotalWeight: projectRows.length > 0 ? 100 : 0,
      normalized: norm.normalized,
      weightComplete: !norm.normalized && projectRows.length > 0,
      groupPercent: round1(groupPercentExact),
      autoGroupScore,
      lecturerScore: lecturerScore !== null ? round1(lecturerScore) : null,
      groupScore: round1(baseGroupScoreExact),
      scoringMode,
      memberCount,
      evaluatedCount,
      taskCount: projectRows.length,
    });

    if (memberCount === 0) continue;

    const memberStats = new Map<number, { assignedWeight: number; earned: number; taskCount: number }>();
    for (const m of roster) {
      memberStats.set(m.userId, { assignedWeight: 0, earned: 0, taskCount: 0 });
    }
    for (const r of projectRows) {
      if (!r.assignee_id) continue;
      const st = memberStats.get(r.assignee_id);
      if (!st) continue;
      const eff = norm.weights.get(r.task_id) ?? 0;
      const evalPct = r.evaluated_percent === null || r.evaluated_percent === undefined
        ? 0
        : Math.max(0, Math.min(100, Number(r.evaluated_percent) || 0));
      st.assignedWeight += eff;
      st.earned += (eff * evalPct) / 100;
      st.taskCount += 1;
    }

    const totalEarned = Array.from(memberStats.values()).reduce((sum, st) => sum + st.earned, 0);
    const equalShare = 100 / memberCount;
    const alpha = scoringMode === 'webpa_strict' ? 1 : 0.5;

    for (const m of roster) {
      const st = memberStats.get(m.userId)!;
      const qualityPct = st.assignedWeight > 0 ? (st.earned / st.assignedWeight) * 100 : 0;
      const contributionPct = totalEarned > 0 ? (st.earned / totalEarned) * 100 : 0;
      const factor = equalShare > 0 ? contributionPct / equalShare : 0;

      let personalScore = 0;
      let personalPercent = 0;
      if (st.earned > 0 && baseGroupScoreExact > 0) {
        const multiplier = (1 - alpha) + alpha * factor;
        personalScore = Math.min(10, Math.max(0, baseGroupScoreExact * multiplier));
        personalPercent = Math.min(100, Math.max(0, baseGroupScoreExact * 10 * multiplier));
      }

      const key = `${head.group_id}:${m.userId}`;
      const agg = studentAgg.get(key) || {
        userId: m.userId,
        studentCode: m.studentCode,
        fullName: m.fullName,
        groupId: head.group_id,
        groupName: head.group_name,
        projectCount: 0,
        taskCount: 0,
        assignedWeightSum: 0,
        qualitySum: 0,
        contributionSum: 0,
        factorSum: 0,
        percentSum: 0,
        scoreSum: 0,
      };
      agg.projectCount += 1;
      agg.taskCount += st.taskCount;
      agg.assignedWeightSum += st.assignedWeight;
      agg.qualitySum += qualityPct;
      agg.contributionSum += contributionPct;
      agg.factorSum += factor;
      agg.percentSum += personalPercent;
      agg.scoreSum += personalScore;
      studentAgg.set(key, agg);
    }
  }

  const students: StudentScoreSummary[] = Array.from(studentAgg.values())
    .map((a) => {
      const count = Math.max(1, a.projectCount);
      const assigned = round1(a.assignedWeightSum / count);
      return {
        userId: a.userId,
        studentCode: a.studentCode,
        fullName: a.fullName,
        groupId: a.groupId,
        groupName: a.groupName,
        projectCount: a.projectCount,
        taskCount: a.taskCount,
        totalWeight: assigned,
        assignedWeightPercent: assigned,
        qualityPercent: round1(a.qualitySum / count),
        contributionPercent: round1(a.contributionSum / count),
        contributionFactor: round2(a.factorSum / count),
        percent: round1(a.percentSum / count),
        score: round1(a.scoreSum / count),
      };
    })
    .sort((a, b) => a.groupName.localeCompare(b.groupName, 'vi') || b.score - a.score || a.fullName.localeCompare(b.fullName, 'vi'));

  return { effectiveWeights, projects, students };
}
