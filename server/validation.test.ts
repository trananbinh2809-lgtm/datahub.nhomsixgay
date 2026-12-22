import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ALLOWED_EXTENSIONS,
  computeLineDiff,
  computeSha256,
  isDiffableExtension,
  normalizeLogicalAssetName,
  sanitizeFilename,
  validateUploadFile,
} from './validation.ts';

test('normalizeLogicalAssetName groups versioned filenames consistently', () => {
  assert.equal(normalizeLogicalAssetName('BaoCao_v1.docx'), 'BaoCao.docx');
  assert.equal(normalizeLogicalAssetName('BaoCao_v2.docx'), 'BaoCao.docx');
  assert.equal(normalizeLogicalAssetName('BaoCao-v3.docx'), 'BaoCao.docx');
  assert.equal(normalizeLogicalAssetName('Schema.sql'), 'Schema.sql');
});

test('sanitizeFilename strips dangerous traversal characters', () => {
  assert.equal(sanitizeFilename('../../etc/passwd.txt'), 'passwd.txt');
  assert.equal(sanitizeFilename('Báo cáo đồ án v1.docx'), 'Báo_cáo_đồ_án_v1.docx');
});

test('validateUploadFile accepts supported formats and blocks executables or oversized files', () => {
  const ok = validateUploadFile({
    originalName: 'BaoCao_v1.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    sizeBytes: 1024,
    buffer: Buffer.from('hello world'),
    allowedExtensions: DEFAULT_ALLOWED_EXTENSIONS,
    maxSizeMb: 25,
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.extension, 'docx');

  const badExt = validateUploadFile({
    originalName: 'payload.exe',
    mimeType: 'application/octet-stream',
    sizeBytes: 512,
    buffer: Buffer.from('test'),
    allowedExtensions: DEFAULT_ALLOWED_EXTENSIONS,
    maxSizeMb: 25,
  });
  assert.equal(badExt.valid, false);

  const disguisedExe = validateUploadFile({
    originalName: 'fake_doc.txt',
    mimeType: 'text/plain',
    sizeBytes: 512,
    buffer: Buffer.from([0x4d, 0x5a, 0x90, 0x00]),
    allowedExtensions: DEFAULT_ALLOWED_EXTENSIONS,
    maxSizeMb: 25,
  });
  assert.equal(disguisedExe.valid, false);

  const tooBig = validateUploadFile({
    originalName: 'archive.zip',
    mimeType: 'application/zip',
    sizeBytes: 30 * 1024 * 1024,
    buffer: Buffer.from('zipdata'),
    allowedExtensions: DEFAULT_ALLOWED_EXTENSIONS,
    maxSizeMb: 25,
  });
  assert.equal(tooBig.valid, false);
});

test('computeSha256 produces deterministic 64-char hex digest', () => {
  const hash = computeSha256(Buffer.from('DATAHUB'));
  assert.equal(hash.length, 64);
  assert.equal(hash, computeSha256(Buffer.from('DATAHUB')));
  assert.notEqual(hash, computeSha256(Buffer.from('DATAHUB v2')));
});

test('computeLineDiff detects added, removed, and unchanged lines accurately', () => {
  const diff = computeLineDiff('line 1\nline 2\nline 3', 'line 1\nline 2 edited\nline 3\nline 4');
  assert.equal(diff.unchangedCount, 2);
  assert.equal(diff.removedCount, 1);
  assert.equal(diff.addedCount, 2);
  assert.equal(isDiffableExtension('md'), true);
  assert.equal(isDiffableExtension('docx'), false);
});
