import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeScoreSummary,
  equalizeWeights,
  normalizeTaskWeights,
  type GroupMemberInput,
  type ScoreTaskInput,
} from './scoring.ts';

function makeTask(partial: Partial<ScoreTaskInput> & { task_id: number }): ScoreTaskInput {
  return {
    task_code: `NV0${partial.task_id}`,
    title: `Task ${partial.task_id}`,
    weight_percent: 0,
    evaluated_percent: null,
    progress_percent: 0,
    status: 'todo',
    due_date: '2026-12-30',
    submitted_at: null,
    late_minutes: 0,
    assignee_id: null,
    assignee_name: null,
    student_code: null,
    project_id: 1,
    project_name: 'Du an 1',
    group_id: 10,
    group_name: 'Nhom 1',
    class_name: 'Lop 1',
    evaluator_name: null,
    evaluated_at: null,
    evaluation_note: '',
    lecturer_score: null,
    scoring_mode: 'webpa_soft',
    ...partial,
  };
}

test('equalizeWeights splits 100% cleanly with exact sum', () => {
  const three = equalizeWeights(3);
  assert.deepEqual(three, [33.33, 33.33, 33.34]);
  assert.equal(Math.round(three.reduce((a, b) => a + b, 0) * 100) / 100, 100);

  const seven = equalizeWeights(7);
  assert.equal(seven.length, 7);
  assert.equal(Math.round(seven.reduce((a, b) => a + b, 0) * 100) / 100, 100);
});

test('normalizeTaskWeights handles unequal totals (33+33+33) and all-zero totals', () => {
  const n99 = normalizeTaskWeights([
    { task_id: 1, weight_percent: 33 },
    { task_id: 2, weight_percent: 33 },
    { task_id: 3, weight_percent: 33 },
  ]);
  assert.equal(n99.normalized, true);
  assert.ok(Math.abs((n99.weights.get(1) ?? 0) - 100 / 3) < 0.001);

  const n0 = normalizeTaskWeights([
    { task_id: 1, weight_percent: 0 },
    { task_id: 2, weight_percent: 0 },
  ]);
  assert.equal(n0.normalized, true);
  assert.equal(n0.weights.get(1), 50);
  assert.equal(n0.weights.get(2), 50);
});

test('WebPA soft (50/50) rewards heavy contributor and penalizes light contributor fairly', () => {
  const members: GroupMemberInput[] = [
    { group_id: 10, user_id: 1, full_name: 'An', student_code: 'SV01' },
    { group_id: 10, user_id: 2, full_name: 'Binh', student_code: 'SV02' },
  ];
  const tasks = [
    makeTask({ task_id: 1, weight_percent: 80, evaluated_percent: 90, assignee_id: 1, assignee_name: 'An', student_code: 'SV01' }),
    makeTask({ task_id: 2, weight_percent: 20, evaluated_percent: 100, assignee_id: 2, assignee_name: 'Binh', student_code: 'SV02' }),
  ];

  const summary = computeScoreSummary(tasks, members);
  assert.equal(summary.projects[0].groupPercent, 92);
  assert.equal(summary.projects[0].groupScore, 9.2);

  const an = summary.students.find((s) => s.userId === 1)!;
  const binh = summary.students.find((s) => s.userId === 2)!;
  assert.equal(an.contributionPercent, 78.3);
  assert.equal(binh.contributionPercent, 21.7);
  assert.equal(an.score, 10);
  assert.equal(binh.score, 6.6);
  assert.ok(an.score > binh.score);
});

test('WebPA strict (100%) and free-rider 0% rule work with lecturer base score', () => {
  const members: GroupMemberInput[] = [
    { group_id: 10, user_id: 1, full_name: 'An', student_code: 'SV01' },
    { group_id: 10, user_id: 2, full_name: 'Binh', student_code: 'SV02' },
    { group_id: 10, user_id: 3, full_name: 'Cuong', student_code: 'SV03' },
  ];
  const tasks = [
    makeTask({
      task_id: 1, weight_percent: 60, evaluated_percent: 100, assignee_id: 1,
      assignee_name: 'An', student_code: 'SV01', lecturer_score: 8.0, scoring_mode: 'webpa_strict',
    }),
    makeTask({
      task_id: 2, weight_percent: 40, evaluated_percent: 50, assignee_id: 2,
      assignee_name: 'Binh', student_code: 'SV02', lecturer_score: 8.0, scoring_mode: 'webpa_strict',
    }),
  ];

  const summary = computeScoreSummary(tasks, members);
  assert.equal(summary.projects[0].groupScore, 8);
  assert.equal(summary.projects[0].memberCount, 3);
  assert.equal(summary.students.length, 3);

  const an = summary.students.find((s) => s.userId === 1)!;
  const binh = summary.students.find((s) => s.userId === 2)!;
  const cuong = summary.students.find((s) => s.userId === 3)!;
  // Earned: An = 60, Binh = 20, Cuong = 0; Total = 80 -> An = 75% (k=2.25 -> cap 10), Binh = 25% (k=0.75 -> 6.0), Cuong = 0% -> 0.0
  assert.equal(an.score, 10);
  assert.equal(binh.score, 6);
  assert.equal(cuong.contributionPercent, 0);
  assert.equal(cuong.score, 0);
});

test('Unequal weights 33+33+33 all 100% give full 10.0 group and personal scores', () => {
  const members: GroupMemberInput[] = [
    { group_id: 10, user_id: 1, full_name: 'An', student_code: 'SV01' },
    { group_id: 10, user_id: 2, full_name: 'Binh', student_code: 'SV02' },
    { group_id: 10, user_id: 3, full_name: 'Cuong', student_code: 'SV03' },
  ];
  const tasks = [1, 2, 3].map((id) =>
    makeTask({
      task_id: id,
      weight_percent: 33,
      evaluated_percent: 100,
      assignee_id: id,
      assignee_name: members[id - 1].full_name,
      student_code: members[id - 1].student_code,
    }),
  );

  const summary = computeScoreSummary(tasks, members);
  assert.equal(summary.projects[0].normalized, true);
  assert.equal(summary.projects[0].groupPercent, 100);
  assert.equal(summary.projects[0].groupScore, 10);
  for (const s of summary.students) {
    assert.equal(s.score, 10);
    assert.equal(s.contributionPercent, 33.3);
  }
});
