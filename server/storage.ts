import fs from 'node:fs';
import path from 'node:path';
import { sanitizeFilename } from './validation.ts';

export const UPLOAD_ROOT = path.resolve(process.cwd(), 'uploads');
fs.mkdirSync(UPLOAD_ROOT, { recursive: true });

export function resolveSafeStoragePath(relPath: string): string {
  const normalized = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
  const resolved = path.resolve(UPLOAD_ROOT, normalized);
  if (!resolved.startsWith(UPLOAD_ROOT + path.sep)) {
    throw new Error('Invalid storage path outside upload root');
  }
  return resolved;
}

export function writeVersionFileToDisk(params: {
  groupId: number;
  projectId: number;
  taskId: number | null;
  versionNumber: number;
  originalFilename: string;
  buffer: Buffer;
}): { storedRelPath: string; absolutePath: string } {
  const safeName = sanitizeFilename(params.originalFilename);
  const taskSegment = params.taskId ? `task_${params.taskId}` : 'task_general';
  const dirRel = path.join(
    `group_${params.groupId}`,
    `project_${params.projectId}`,
    taskSegment,
  );
  const dirAbs = resolveSafeStoragePath(dirRel);
  fs.mkdirSync(dirAbs, { recursive: true });

  const fileName = `v${params.versionNumber}_${Date.now()}_${safeName}`;
  const storedRelPath = path.join(dirRel, fileName).replace(/\\/g, '/');
  const absolutePath = resolveSafeStoragePath(storedRelPath);

  fs.writeFileSync(absolutePath, params.buffer);
  return { storedRelPath, absolutePath };
}

export function readVersionFileFromDisk(storedRelPath: string): Buffer {
  const absPath = resolveSafeStoragePath(storedRelPath);
  if (!fs.existsSync(absPath)) {
    throw new Error('File does not exist on disk');
  }
  return fs.readFileSync(absPath);
}

export function fileExistsOnDisk(storedRelPath: string): boolean {
  try {
    const absPath = resolveSafeStoragePath(storedRelPath);
    return fs.existsSync(absPath);
  } catch {
    return false;
  }
}
