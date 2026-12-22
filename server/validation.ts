import crypto from 'node:crypto';
import path from 'node:path';

export const DEFAULT_ALLOWED_EXTENSIONS = [
  'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'pdf',
  'zip', 'rar', 'txt', 'sql', 'cs', 'js', 'ts', 'tsx',
  'html', 'css', 'json', 'md', 'png', 'jpg', 'jpeg',
  'psd', 'ai', 'svg',
];

export const BLOCKED_EXECUTABLE_EXTENSIONS = new Set([
  'exe', 'bat', 'cmd', 'sh', 'ps1', 'msi', 'dll', 'vbs', 'scr', 'com', 'pif', 'jar', 'app',
]);

export const BLOCKED_MIME_TYPES = new Set([
  'application/x-msdownload',
  'application/x-msdos-program',
  'application/x-executable',
  'application/x-dosexec',
  'application/x-sh',
  'application/x-csh',
  'application/x-bat',
]);

export const DIFFABLE_EXTENSIONS = new Set([
  'txt', 'sql', 'cs', 'js', 'ts', 'tsx', 'html', 'css', 'json', 'md', 'svg', 'xml', 'csv',
]);

export interface FileValidationResult {
  valid: boolean;
  error?: string;
  extension: string;
  sanitizedFilename: string;
}

export function sanitizeFilename(rawName: string): string {
  const base = path.basename(rawName || 'file');
  const cleaned = base
    .normalize('NFKC')
    .replace(/[^\w.\-()\u00C0-\u024F\u1E00-\u1EFF ]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^\.+/, '');
  return cleaned.length > 0 ? cleaned.slice(0, 160) : 'uploaded_file';
}

export function extractExtension(filename: string): string {
  const ext = path.extname(filename).toLowerCase().replace(/^\./, '');
  return ext;
}

export function normalizeLogicalAssetName(filename: string): string {
  const sanitized = sanitizeFilename(filename);
  const ext = path.extname(sanitized);
  const stem = ext ? sanitized.slice(0, -ext.length) : sanitized;
  const stripped = stem.replace(/([_\-. ]+v?\d+)$/i, '');
  const finalStem = stripped.length > 0 ? stripped : stem;
  return `${finalStem}${ext.toLowerCase()}`;
}

export function hasExecutableSignature(buffer: Buffer): boolean {
  if (!buffer || buffer.length < 2) return false;
  // MZ header (Windows PE/EXE/DLL)
  if (buffer[0] === 0x4d && buffer[1] === 0x5a) return true;
  // ELF header (Linux executable)
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x7f &&
    buffer[1] === 0x45 &&
    buffer[2] === 0x4c &&
    buffer[3] === 0x46
  ) {
    return true;
  }
  return false;
}

export function validateUploadFile(params: {
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  buffer: Buffer;
  allowedExtensions: string[];
  maxSizeMb: number;
}): FileValidationResult {
  const sanitizedFilename = sanitizeFilename(params.originalName);
  const extension = extractExtension(sanitizedFilename);

  if (!extension) {
    return {
      valid: false,
      error: 'Tệp tin phải có phần mở rộng hợp lệ (ví dụ: .docx, .pdf, .sql, .zip).',
      extension: '',
      sanitizedFilename,
    };
  }

  if (BLOCKED_EXECUTABLE_EXTENSIONS.has(extension)) {
    return {
      valid: false,
      error: `Định dạng tệp .${extension} bị chặn vì lý do an toàn hệ thống.`,
      extension,
      sanitizedFilename,
    };
  }

  const normalizedAllowed = new Set(
    params.allowedExtensions.map((e) => e.trim().toLowerCase().replace(/^\./, '')).filter(Boolean),
  );
  if (!normalizedAllowed.has(extension)) {
    return {
      valid: false,
      error: `Định dạng .${extension} chưa được phép tải lên theo cấu hình hệ thống.`,
      extension,
      sanitizedFilename,
    };
  }

  const normalizedMime = (params.mimeType || '').toLowerCase().split(';')[0].trim();
  if (normalizedMime && BLOCKED_MIME_TYPES.has(normalizedMime)) {
    return {
      valid: false,
      error: `Loại nội dung tệp (${normalizedMime}) không được phép tải lên.`,
      extension,
      sanitizedFilename,
    };
  }

  if (hasExecutableSignature(params.buffer)) {
    return {
      valid: false,
      error: 'Nội dung tệp chứa mã thực thi nhị phân không hợp lệ.',
      extension,
      sanitizedFilename,
    };
  }

  if (params.sizeBytes <= 0) {
    return {
      valid: false,
      error: 'Tệp tin trống (0 byte) không thể tải lên.',
      extension,
      sanitizedFilename,
    };
  }

  const maxBytes = params.maxSizeMb * 1024 * 1024;
  if (params.sizeBytes > maxBytes) {
    return {
      valid: false,
      error: `Dung lượng tệp vượt quá giới hạn tối đa ${params.maxSizeMb} MB.`,
      extension,
      sanitizedFilename,
    };
  }

  return {
    valid: true,
    extension,
    sanitizedFilename,
  };
}

export function computeSha256(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function isDiffableExtension(ext: string): boolean {
  return DIFFABLE_EXTENSIONS.has(ext.trim().toLowerCase().replace(/^\./, ''));
}

export interface DiffLine {
  type: 'same' | 'added' | 'removed';
  oldLineNumber: number | null;
  newLineNumber: number | null;
  text: string;
}

export function computeLineDiff(oldText: string, newText: string): {
  lines: DiffLine[];
  addedCount: number;
  removedCount: number;
  unchangedCount: number;
} {
  const a = oldText.replace(/\r\n/g, '\n').split('\n');
  const b = newText.replace(/\r\n/g, '\n').split('\n');

  const n = a.length;
  const m = b.length;

  // Guard against overly huge files in LCS table
  if (n * m > 250000) {
    const lines: DiffLine[] = [
      ...a.slice(0, 200).map((text, idx) => ({
        type: 'removed' as const,
        oldLineNumber: idx + 1,
        newLineNumber: null,
        text,
      })),
      ...b.slice(0, 200).map((text, idx) => ({
        type: 'added' as const,
        oldLineNumber: null,
        newLineNumber: idx + 1,
        text,
      })),
    ];
    return {
      lines,
      addedCount: b.length,
      removedCount: a.length,
      unchangedCount: 0,
    };
  }

  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let addedCount = 0;
  let removedCount = 0;
  let unchangedCount = 0;

  while (i < n && j < m) {
    if (a[i] === b[j]) {
      lines.push({
        type: 'same',
        oldLineNumber: i + 1,
        newLineNumber: j + 1,
        text: a[i],
      });
      unchangedCount++;
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push({
        type: 'removed',
        oldLineNumber: i + 1,
        newLineNumber: null,
        text: a[i],
      });
      removedCount++;
      i++;
    } else {
      lines.push({
        type: 'added',
        oldLineNumber: null,
        newLineNumber: j + 1,
        text: b[j],
      });
      addedCount++;
      j++;
    }
  }

  while (i < n) {
    lines.push({
      type: 'removed',
      oldLineNumber: i + 1,
      newLineNumber: null,
      text: a[i],
    });
    removedCount++;
    i++;
  }

  while (j < m) {
    lines.push({
      type: 'added',
      oldLineNumber: null,
      newLineNumber: j + 1,
      text: b[j],
    });
    addedCount++;
    j++;
  }

  return { lines, addedCount, removedCount, unchangedCount };
}
