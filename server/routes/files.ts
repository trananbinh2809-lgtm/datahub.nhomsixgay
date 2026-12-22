import fs from 'node:fs';
import type express from 'express';
import multer from 'multer';
import { authenticate, canAccessGroup, canContributeToGroup, canLeadGroup, getAccessibleGroupIds, requireRole, type AuthedRequest } from '../auth.ts';
import { getSystemSettings, logActivity, queryAll, queryOne, queryRun, withTransaction } from '../db.ts';
import { asyncHandler, placeholders } from '../http.ts';
import { fileExistsOnDisk, readVersionFileFromDisk, resolveSafeStoragePath, writeVersionFileToDisk } from '../storage.ts';
import { computeLineDiff, computeSha256, extractExtension, isDiffableExtension, normalizeLogicalAssetName, sanitizeFilename, validateUploadFile } from '../validation.ts';

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 200 * 1024 * 1024, files: 10 },
});

export function registerFileRoutes(app: express.Express): void {
app.post('/api/files/upload', authenticate, requireRole('lecturer', 'leader', 'member'), uploadMiddleware.array('files', 10), asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const projectId = Number(req.body?.projectId);
  const taskId = req.body?.taskId ? Number(req.body.taskId) : null;
  const existingAssetId = req.body?.existingAssetId ? Number(req.body.existingAssetId) : null;
  const customDisplayName = typeof req.body?.customDisplayName === 'string' ? req.body.customDisplayName.trim() : '';
  const workSummary = typeof req.body?.workSummary === 'string' ? req.body.workSummary.trim() : '';
  const updateNotes = typeof req.body?.updateNotes === 'string' ? req.body.updateNotes.trim() : '';
  const taskStatus = typeof req.body?.taskStatus === 'string' ? req.body.taskStatus.trim() : '';

  if (!Number.isFinite(projectId)) {
    res.status(400).json({ error: 'Vui lòng chọn dự án đích.' });
    return;
  }

  const project = await queryOne('SELECT id, group_id, name FROM projects WHERE id = $1', [projectId]) as
    | { id: number; group_id: number; name: string }
    | undefined;
  if (!project) {
    res.status(404).json({ error: 'Dự án không tồn tại.' });
    return;
  }
  if (!(await canContributeToGroup(user, project.group_id))) {
    res.status(403).json({ error: 'Bạn không có quyền tải tệp lên dự án của nhóm này.' });
    return;
  }

  if (taskId) {
    const taskRow = await queryOne('SELECT id, project_id FROM tasks WHERE id = $1 AND project_id = $2', [taskId, projectId]);
    if (!taskRow) {
      res.status(400).json({ error: 'Nhiệm vụ được chọn không thuộc dự án này.' });
      return;
    }
  }

  if (!workSummary) {
    res.status(400).json({ error: 'Vui lòng mô tả nội dung công việc vừa thực hiện.' });
    return;
  }

  const files = (req.files as Express.Multer.File[]) || [];
  if (files.length === 0) {
    res.status(400).json({ error: 'Vui lòng chọn ít nhất một tệp tin để tải lên.' });
    return;
  }

  const settings = await getSystemSettings();
  const validatedFiles: Array<{
    file: Express.Multer.File;
    sanitizedFilename: string;
    extension: string;
  }> = [];

  for (const f of files) {
    // Fix UTF-8 filename encoding from multipart headers if latin1
    const decodedName = Buffer.from(f.originalname, 'latin1').toString('utf8');
    const candidateName = decodedName.includes('\uFFFD') ? f.originalname : decodedName;
    const validation = validateUploadFile({
      originalName: candidateName,
      mimeType: f.mimetype,
      sizeBytes: f.size,
      buffer: f.buffer,
      allowedExtensions: settings.allowedExtensions,
      maxSizeMb: settings.maxFileSizeMb,
    });
    if (!validation.valid) {
      res.status(400).json({ error: `${candidateName}: ${validation.error}` });
      return;
    }
    validatedFiles.push({
      file: f,
      sanitizedFilename: validation.sanitizedFilename,
      extension: validation.extension,
    });
  }

  const uploadedResults: Array<Record<string, unknown>> = [];

  for (let i = 0; i < validatedFiles.length; i++) {
    const { file, sanitizedFilename, extension } = validatedFiles[i];
    const effectiveFilename =
      validatedFiles.length === 1 && customDisplayName
        ? sanitizeFilename(
            extractExtension(customDisplayName) ? customDisplayName : `${customDisplayName}.${extension}`,
          )
        : sanitizedFilename;

    let assetRow: { id: number; logical_name: string } | undefined;

    if (existingAssetId && validatedFiles.length === 1) {
      assetRow = await queryOne('SELECT id, logical_name FROM file_assets WHERE id = $1 AND project_id = $2', [existingAssetId, projectId]) as { id: number; logical_name: string } | undefined;
    }

    const logicalName = assetRow ? assetRow.logical_name : normalizeLogicalAssetName(effectiveFilename);
    if (!assetRow) {
      assetRow = await queryOne('SELECT id, logical_name FROM file_assets WHERE project_id = $1 AND lower(logical_name) = lower($2)', [projectId, logicalName]) as { id: number; logical_name: string } | undefined;
    }

    const sha256Hash = computeSha256(file.buffer);
    let writtenRelPath: string | null = null;
    let assetId = 0;
    let isNewAsset = false;
    let nextVersionNumber = 1;
    let versionId = 0;

    try {
      await withTransaction(async (tx) => {
        if (assetRow) {
          assetId = assetRow.id;
        } else {
          isNewAsset = true;
          assetId = Number(
            (await tx.queryRun(`INSERT INTO file_assets (project_id, task_id, logical_name, extension, created_by)
                 VALUES ($1, $2, $3, $4, $5) RETURNING id`, [projectId, taskId, logicalName, extension, user.id])).lastInsertRowid,
          );
        }

        const maxVerRow = (await tx.queryOne(
          'SELECT COALESCE(MAX(version_number), 0) as "maxVer" FROM file_versions WHERE file_asset_id = $1',
          [assetId],
        )) as { maxVer: number };
        nextVersionNumber = maxVerRow.maxVer + 1;

        const written = writeVersionFileToDisk({
          groupId: project.group_id,
          projectId,
          taskId,
          versionNumber: nextVersionNumber,
          originalFilename: effectiveFilename,
          buffer: file.buffer,
        });
        writtenRelPath = written.storedRelPath;

        versionId = Number(
          (await tx.queryRun(`INSERT INTO file_versions (
                file_asset_id, version_number, original_filename, stored_rel_path,
                mime_type, file_size, sha256_hash, work_summary, update_notes,
                task_status_snapshot, uploaded_by, is_official
              ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 0) RETURNING id`, [assetId,
              nextVersionNumber,
              effectiveFilename,
              writtenRelPath,
              file.mimetype || 'application/octet-stream',
              file.size,
              sha256Hash,
              workSummary,
              updateNotes,
              taskStatus,
              user.id])).lastInsertRowid,
        );

        await tx.queryRun(`UPDATE file_assets
           SET current_version_id = $1, task_id = COALESCE($2, task_id), updated_at = now()
           WHERE id = $3`, [versionId, taskId, assetId]);
      });
    } catch (err) {
      if (writtenRelPath) {
        try { fs.unlinkSync(resolveSafeStoragePath(writtenRelPath)); } catch { /* ignore cleanup failure */ }
      }
      throw err;
    }
    const _storedRelPath = writtenRelPath!;
    void _storedRelPath;

    await logActivity({
      userId: user.id,
      groupId: project.group_id,
      projectId,
      taskId,
      activityType: isNewAsset ? 'upload_file' : 'update_version',
      description: isNewAsset
        ? `Tải lên tệp mới ${effectiveFilename} (phiên bản v${nextVersionNumber})`
        : `Cập nhật phiên bản v${nextVersionNumber} (${effectiveFilename}) cho tài liệu ${logicalName}`,
      targetType: 'file_version',
      targetId: versionId,
      targetLabel: effectiveFilename,
    });

    uploadedResults.push({
      assetId,
      versionId,
      versionNumber: nextVersionNumber,
      logicalName,
      originalFilename: effectiveFilename,
      fileSize: file.size,
      sha256Hash,
    });
  }

  // Update linked task status if requested
  if (taskId && taskStatus && ['in_progress', 'submitted'].includes(taskStatus)) {
    const nextProgress = taskStatus === 'submitted' ? 95 : 60;
    await queryRun(`UPDATE tasks
       SET status = CASE WHEN status = 'approved' THEN status ELSE $1 END,
           progress_percent = CASE WHEN status = 'approved' THEN progress_percent ELSE GREATEST(progress_percent, $2) END,
           updated_at = now()
       WHERE id = $3`, [taskStatus, nextProgress, taskId]);

    if (taskStatus === 'submitted') {
      await logActivity({
        userId: user.id,
        groupId: project.group_id,
        projectId,
        taskId,
        activityType: 'submit_task',
        description: `${user.fullName} đã nộp bài kèm tệp đính kèm mới`,
        targetType: 'task',
        targetId: taskId,
        targetLabel: `Task #${taskId}`,
      });
    }
  }

  res.status(201).json({ uploaded: uploadedResults });
}));

app.get('/api/files', authenticate, requireRole('lecturer', 'leader', 'member'), asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const groupIds = await getAccessibleGroupIds(user);
  if (groupIds.length === 0) {
    res.json({ files: [] });
    return;
  }

  const ph = placeholders(groupIds.length);
  const projectId = req.query.projectId ? Number(req.query.projectId) : null;
  const uploaderId = req.query.uploaderId ? Number(req.query.uploaderId) : null;
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

  const where: string[] = [`p.group_id IN (${ph})`];
  const params: Array<string | number> = [...groupIds];

  if (projectId && Number.isFinite(projectId)) {
    where.push(`fa.project_id = $${params.length + 1}`);
    params.push(projectId);
  }
  if (uploaderId && Number.isFinite(uploaderId)) {
    where.push(`cv.uploaded_by = $${params.length + 1}`);
    params.push(uploaderId);
  }
  if (search) {
    where.push(`(fa.logical_name ILIKE $${params.length + 1} OR cv.original_filename ILIKE $${params.length + 2} OR cv.work_summary ILIKE $${params.length + 3})`);
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }

  const files = await queryAll(`SELECT fa.id, fa.project_id, fa.task_id, fa.logical_name, fa.extension, fa.updated_at, fa.created_by,
              p.name as project_name, p.group_id, g.name as group_name,
              t.title as task_title,
              cv.id as current_version_id, cv.version_number as latest_version_number,
              cv.original_filename as latest_filename, cv.file_size as latest_file_size,
              cv.sha256_hash as latest_sha256, cv.work_summary as latest_work_summary,
              cv.created_at as latest_uploaded_at, cv.is_official as latest_is_official,
              u.id as uploader_id, u.full_name as uploader_name, u.avatar_url as uploader_avatar,
              (SELECT COUNT(*) FROM file_versions fv WHERE fv.file_asset_id = fa.id) as version_count,
              (SELECT MAX(is_official) FROM file_versions fv WHERE fv.file_asset_id = fa.id) as has_official_version
       FROM file_assets fa
       JOIN projects p ON p.id = fa.project_id
       JOIN groups g ON g.id = p.group_id
       LEFT JOIN tasks t ON t.id = fa.task_id
       JOIN file_versions cv ON cv.id = fa.current_version_id
       JOIN users u ON u.id = cv.uploaded_by
       WHERE ${where.join(' AND ')}
       ORDER BY fa.updated_at DESC, fa.id DESC`, [...params]) as Array<Record<string, unknown>>;

  for (const f of files) {
    // Chỉ người đăng mới xóa được tài liệu của mình.
    f.can_delete = Number(f.created_by) === user.id;
  }
  res.json({ files });
}));


// Xóa tài liệu: chỉ người đăng mới xóa được tài liệu của mình.
// Giảng viên/trưởng nhóm không xóa tài liệu của người khác. Admin bị chặn bởi requireRole.
async function deleteFileAssets(user: { id: number; role: string }, assetIds: number[]) {
  const deleted: number[] = [];
  const denied: number[] = [];
  for (const assetId of assetIds) {
    const asset = await queryOne(
      `SELECT fa.id, fa.created_by, p.group_id, cv.uploaded_by AS current_uploader
       FROM file_assets fa
       JOIN projects p ON p.id = fa.project_id
       LEFT JOIN file_versions cv ON cv.id = fa.current_version_id
       WHERE fa.id = $1`, [assetId],
    ) as { id: number; created_by: number; group_id: number; current_uploader: number | null } | undefined;
    if (!asset) { denied.push(assetId); continue; }
    const isOwner = Number(asset.created_by) === user.id;
    if (!isOwner) { denied.push(assetId); continue; }
    const versions = await queryAll(
      'SELECT stored_rel_path FROM file_versions WHERE file_asset_id = $1', [assetId],
    ) as Array<{ stored_rel_path: string }>;
    await queryRun('DELETE FROM file_assets WHERE id = $1', [assetId]);
    for (const v of versions) {
      try { fs.unlinkSync(resolveSafeStoragePath(v.stored_rel_path)); } catch { /* file đã mất thì bỏ qua */ }
    }
    deleted.push(assetId);
  }
  return { deleted, denied };
}

app.delete('/api/files/:assetId', authenticate, requireRole('lecturer', 'leader', 'member'), asyncHandler(async (req: AuthedRequest, res) => {
  const assetId = Number(req.params.assetId);
  if (!Number.isFinite(assetId)) { res.status(400).json({ error: 'Tài liệu không hợp lệ.' }); return; }
  const { deleted, denied } = await deleteFileAssets(req.user!, [assetId]);
  if (deleted.length === 0) {
    res.status(denied.length ? 403 : 404).json({ error: 'Bạn không có quyền xóa tài liệu này.' });
    return;
  }
  res.json({ ok: true, deleted });
}));

app.post('/api/files/delete-many', authenticate, requireRole('lecturer', 'leader', 'member'), asyncHandler(async (req: AuthedRequest, res) => {
  const rawIds: unknown[] = Array.isArray(req.body?.ids) ? req.body.ids : [];
  const ids: number[] = [...new Set(rawIds.map((v) => Number(v)).filter((v) => Number.isFinite(v)))];
  if (ids.length === 0) { res.status(400).json({ error: 'Chưa chọn tài liệu nào để xóa.' }); return; }
  const { deleted, denied } = await deleteFileAssets(req.user!, ids);
  res.json({ ok: true, deleted, denied });
}));

app.get('/api/files/:assetId/versions', authenticate, requireRole('lecturer', 'leader', 'member'), asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const assetId = Number(req.params.assetId);

  const asset = await queryOne(`SELECT fa.*, p.name as project_name, p.group_id, g.name as group_name, t.title as task_title
       FROM file_assets fa
       JOIN projects p ON p.id = fa.project_id
       JOIN groups g ON g.id = p.group_id
       LEFT JOIN tasks t ON t.id = fa.task_id
       WHERE fa.id = $1`, [assetId]) as { id: number; group_id: number; extension: string } | undefined;

  if (!asset) {
    res.status(404).json({ error: 'Không tìm thấy tài liệu.' });
    return;
  }
  if (!(await canAccessGroup(user, asset.group_id))) {
    res.status(403).json({ error: 'Không có quyền truy cập tài liệu của nhóm khác.' });
    return;
  }

  const versions = await queryAll(`SELECT fv.*, u.full_name as uploader_name, u.email as uploader_email, u.avatar_url as uploader_avatar,
              rv.version_number as restored_from_version_number
       FROM file_versions fv
       JOIN users u ON u.id = fv.uploaded_by
       LEFT JOIN file_versions rv ON rv.id = fv.restored_from_version_id
       WHERE fv.file_asset_id = $1
       ORDER BY fv.version_number DESC`, [assetId]) as Array<Record<string, unknown>>;

  res.json({
    asset: {
      ...asset,
      isDiffable: isDiffableExtension(asset.extension),
    },
    versions: versions.map(({ stored_rel_path, ...v }) => ({
      ...v,
      onDisk: fileExistsOnDisk(String(stored_rel_path)),
      isDiffable: isDiffableExtension(asset.extension),
    })),
  });
}));

app.get('/api/versions', authenticate, requireRole('lecturer', 'leader', 'member'), asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const groupIds = await getAccessibleGroupIds(user);
  if (groupIds.length === 0) {
    res.json({ versions: [] });
    return;
  }

  const ph = placeholders(groupIds.length);
  const assetId = req.query.assetId ? Number(req.query.assetId) : null;
  const projectId = req.query.projectId ? Number(req.query.projectId) : null;
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

  const where: string[] = [`p.group_id IN (${ph})`];
  const params: Array<string | number> = [...groupIds];

  if (assetId && Number.isFinite(assetId)) {
    where.push(`fv.file_asset_id = $${params.length + 1}`);
    params.push(assetId);
  }
  if (projectId && Number.isFinite(projectId)) {
    where.push(`fa.project_id = $${params.length + 1}`);
    params.push(projectId);
  }
  if (search) {
    where.push(`(fv.original_filename ILIKE $${params.length + 1} OR fa.logical_name ILIKE $${params.length + 2} OR fv.sha256_hash ILIKE $${params.length + 3} OR fv.work_summary ILIKE $${params.length + 4})`);
    params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
  }

  const rows = await queryAll(`SELECT fv.*, fa.logical_name, fa.extension, fa.project_id, fa.task_id,
              p.name as project_name, p.group_id, g.name as group_name,
              t.title as task_title,
              u.full_name as uploader_name, u.avatar_url as uploader_avatar,
              rv.version_number as restored_from_version_number
       FROM file_versions fv
       JOIN file_assets fa ON fa.id = fv.file_asset_id
       JOIN projects p ON p.id = fa.project_id
       JOIN groups g ON g.id = p.group_id
       LEFT JOIN tasks t ON t.id = fa.task_id
       JOIN users u ON u.id = fv.uploaded_by
       LEFT JOIN file_versions rv ON rv.id = fv.restored_from_version_id
       WHERE ${where.join(' AND ')}
       ORDER BY fv.id DESC
       LIMIT 150`, [...params]) as Array<Record<string, unknown>>;

  res.json({
    versions: rows.map(({ stored_rel_path: _storedRelPath, ...r }) => ({
      ...r,
      isDiffable: isDiffableExtension(String(r.extension)),
    })),
  });
}));

app.get('/api/versions/:versionId/download', authenticate, requireRole('lecturer', 'leader', 'member'), asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const versionId = Number(req.params.versionId);

  const row = await queryOne(`SELECT fv.*, fa.project_id, p.group_id
       FROM file_versions fv
       JOIN file_assets fa ON fa.id = fv.file_asset_id
       JOIN projects p ON p.id = fa.project_id
       WHERE fv.id = $1`, [versionId]) as
    | {
        id: number;
        original_filename: string;
        stored_rel_path: string;
        mime_type: string;
        group_id: number;
      }
    | undefined;

  if (!row) {
    res.status(404).json({ error: 'Không tìm thấy phiên bản tệp.' });
    return;
  }

  if (!(await canAccessGroup(user, row.group_id))) {
    res.status(403).json({ error: 'Truy cập bị từ chối: tệp này thuộc nhóm làm việc khác.' });
    return;
  }

  try {
    const buffer = readVersionFileFromDisk(row.stored_rel_path);
    const encodedName = encodeURIComponent(row.original_filename);
    res.setHeader('Content-Type', row.mime_type || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodedName}`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(buffer);
  } catch {
    res.status(404).json({ error: 'Tệp vật lý không tồn tại trên máy chủ.' });
  }
}));

app.get('/api/versions/compare', authenticate, requireRole('lecturer', 'leader', 'member'), asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const leftId = Number(req.query.leftId);
  const rightId = Number(req.query.rightId);

  if (!Number.isFinite(leftId) || !Number.isFinite(rightId)) {
    res.status(400).json({ error: 'Cần chọn đủ 2 phiên bản để so sánh.' });
    return;
  }

  const fetchVersion = async (id: number) =>
    await queryOne(`SELECT fv.*, fa.logical_name, fa.extension, p.group_id, u.full_name as uploader_name
         FROM file_versions fv
         JOIN file_assets fa ON fa.id = fv.file_asset_id
         JOIN projects p ON p.id = fa.project_id
         JOIN users u ON u.id = fv.uploaded_by
         WHERE fv.id = $1`, [id]) as
      | {
          id: number;
          version_number: number;
          original_filename: string;
          stored_rel_path: string;
          extension: string;
          group_id: number;
          sha256_hash: string;
          created_at: string;
          uploader_name: string;
        }
      | undefined;

  const left = await fetchVersion(leftId);
  const right = await fetchVersion(rightId);

  if (!left || !right) {
    res.status(404).json({ error: 'Không tìm thấy một hoặc cả hai phiên bản.' });
    return;
  }

  if (!(await canAccessGroup(user, left.group_id)) || !(await canAccessGroup(user, right.group_id))) {
    res.status(403).json({ error: 'Không có quyền so sánh tệp của nhóm khác.' });
    return;
  }

  if (!isDiffableExtension(left.extension) || !isDiffableExtension(right.extension)) {
    res.status(400).json({
      error: `Định dạng .${left.extension} là tệp nhị phân, không hỗ trợ so sánh dòng văn bản trực tiếp (vui lòng tải về để đối chiếu).`,
    });
    return;
  }

  try {
    const leftText = readVersionFileFromDisk(left.stored_rel_path).toString('utf8');
    const rightText = readVersionFileFromDisk(right.stored_rel_path).toString('utf8');
    const diff = computeLineDiff(leftText, rightText);
    res.json({ left, right, diff });
  } catch {
    res.status(404).json({ error: 'Không đọc được nội dung tệp trên máy chủ.' });
  }
}));

app.post('/api/versions/:versionId/official', authenticate, requireRole('lecturer', 'leader', 'member'), asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const versionId = Number(req.params.versionId);

  const row = await queryOne(`SELECT fv.id, fv.file_asset_id, fv.version_number, fv.original_filename,
              fa.project_id, fa.task_id, p.group_id
       FROM file_versions fv
       JOIN file_assets fa ON fa.id = fv.file_asset_id
       JOIN projects p ON p.id = fa.project_id
       WHERE fv.id = $1`, [versionId]) as
    | {
        id: number;
        file_asset_id: number;
        version_number: number;
        original_filename: string;
        project_id: number;
        task_id: number | null;
        group_id: number;
      }
    | undefined;

  if (!row) {
    res.status(404).json({ error: 'Không tìm thấy phiên bản.' });
    return;
  }
  if (!(await canLeadGroup(user, row.group_id))) {
    res.status(403).json({ error: 'Chỉ Trưởng nhóm hoặc Quản trị viên mới được đánh dấu phiên bản chính thức.' });
    return;
  }

  await queryRun('UPDATE file_versions SET is_official = 0 WHERE file_asset_id = $1', [row.file_asset_id]);
  await queryRun('UPDATE file_versions SET is_official = 1 WHERE id = $1', [versionId]);

  await logActivity({
    userId: user.id,
    groupId: row.group_id,
    projectId: row.project_id,
    taskId: row.task_id,
    activityType: 'mark_official',
    description: `Đánh dấu phiên bản v${row.version_number} (${row.original_filename}) là phiên bản chính thức`,
    targetType: 'file_version',
    targetId: versionId,
    targetLabel: row.original_filename,
  });

  res.json({ ok: true });
}));

app.post('/api/versions/:versionId/restore', authenticate, requireRole('lecturer', 'leader', 'member'), asyncHandler(async (req: AuthedRequest, res) => {
  const user = req.user!;
  const versionId = Number(req.params.versionId);

  const source = await queryOne(`SELECT fv.*, fa.project_id, fa.task_id, fa.logical_name, p.group_id
       FROM file_versions fv
       JOIN file_assets fa ON fa.id = fv.file_asset_id
       JOIN projects p ON p.id = fa.project_id
       WHERE fv.id = $1`, [versionId]) as
    | {
        id: number;
        file_asset_id: number;
        version_number: number;
        original_filename: string;
        stored_rel_path: string;
        mime_type: string;
        file_size: number;
        sha256_hash: string;
        project_id: number;
        task_id: number | null;
        logical_name: string;
        group_id: number;
      }
    | undefined;

  if (!source) {
    res.status(404).json({ error: 'Không tìm thấy phiên bản nguồn để khôi phục.' });
    return;
  }

  if (!(await canContributeToGroup(user, source.group_id))) {
    res.status(403).json({ error: 'Bạn không có quyền khôi phục phiên bản trong nhóm này.' });
    return;
  }

  const buffer = readVersionFileFromDisk(source.stored_rel_path);
  let writtenRelPath: string | null = null;
  let nextVersionNumber = 1;
  let newVersionId = 0;

  try {
    await withTransaction(async (tx) => {
      const maxRow = (await tx.queryOne(
        'SELECT COALESCE(MAX(version_number), 0) as "maxVer" FROM file_versions WHERE file_asset_id = $1',
        [source.file_asset_id],
      )) as { maxVer: number };
      nextVersionNumber = maxRow.maxVer + 1;

      const written = writeVersionFileToDisk({
        groupId: source.group_id,
        projectId: source.project_id,
        taskId: source.task_id,
        versionNumber: nextVersionNumber,
        originalFilename: source.original_filename,
        buffer,
      });
      writtenRelPath = written.storedRelPath;

      newVersionId = Number(
        (await tx.queryRun(`INSERT INTO file_versions (
              file_asset_id, version_number, original_filename, stored_rel_path,
              mime_type, file_size, sha256_hash, work_summary, update_notes,
              task_status_snapshot, uploaded_by, is_official, restored_from_version_id
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 0, $12) RETURNING id`, [source.file_asset_id,
            nextVersionNumber,
            source.original_filename,
            writtenRelPath,
            source.mime_type,
            buffer.length,
            source.sha256_hash,
            `Khôi phục lại nội dung từ phiên bản v${source.version_number}`,
            `Tạo phiên bản v${nextVersionNumber} dựa trên v${source.version_number} (${source.original_filename})`,
            'restored',
            user.id,
            source.id])).lastInsertRowid,
      );

      await tx.queryRun(`UPDATE file_assets SET current_version_id = $1, updated_at = now() WHERE id = $2`, [
        newVersionId,
        source.file_asset_id,
      ]);
    });
  } catch (err) {
    if (writtenRelPath) {
      try { fs.unlinkSync(resolveSafeStoragePath(writtenRelPath)); } catch { /* ignore cleanup failure */ }
    }
    throw err;
  }
  const storedRelPath = writtenRelPath!;
  void storedRelPath;

  await logActivity({
    userId: user.id,
    groupId: source.group_id,
    projectId: source.project_id,
    taskId: source.task_id,
    activityType: 'restore_version',
    description: `Khôi phục phiên bản v${source.version_number} thành phiên bản mới v${nextVersionNumber} cho ${source.logical_name}`,
    targetType: 'file_version',
    targetId: newVersionId,
    targetLabel: `v${nextVersionNumber} (${source.original_filename})`,
  });

  res.status(201).json({ newVersionId, versionNumber: nextVersionNumber });
}));

app.get('/api/settings/upload-policy', authenticate, asyncHandler(async (_req, res) => {
  res.json(await getSystemSettings());
}));
}
