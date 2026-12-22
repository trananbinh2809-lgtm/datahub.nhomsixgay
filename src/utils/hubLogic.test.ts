import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatBytes,
  getTaskStatusLabel,
  isTaskOverdue,
  validateClientFileSelection,
} from './hubLogic.ts';

test('formatBytes formats sizes cleanly', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(2 * 1024 * 1024), '2.00 MB');
});

test('isTaskOverdue ignores approved tasks and flags past-due active tasks', () => {
  assert.equal(isTaskOverdue('in_progress', '2026-12-10', '2026-12-17'), true);
  assert.equal(isTaskOverdue('approved', '2026-12-10', '2026-12-17'), false);
  assert.equal(isTaskOverdue('todo', '2026-12-25', '2026-12-17'), false);
});

test('getTaskStatusLabel maps workflow statuses to Vietnamese labels', () => {
  assert.equal(getTaskStatusLabel('approved').tone, 'green');
  assert.equal(getTaskStatusLabel('submitted').tone, 'amber');
});

test('validateClientFileSelection enforces extension and size limits', () => {
  const ok = validateClientFileSelection({ name: 'report.docx', size: 5000 }, ['docx', 'pdf'], 10);
  assert.equal(ok.valid, true);

  const badExt = validateClientFileSelection({ name: 'script.exe', size: 5000 }, ['docx', 'pdf'], 10);
  assert.equal(badExt.valid, false);
});
