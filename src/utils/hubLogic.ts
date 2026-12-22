export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(2)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

// Hạn nộp lưu dạng ISO kèm múi giờ (+07:00 Asia/Bangkok). Dữ liệu cũ chỉ có
// ngày (YYYY-MM-DD) được hiểu là cuối ngày 23:59:59 giờ Hà Nội.
export function dueDateToInstant(dueDate: string): number {
  if (!dueDate) return Number.NaN;
  const iso = dueDate.includes('T') ? dueDate : `${dueDate}T23:59:59+07:00`;
  return new Date(iso).getTime();
}

export function isTaskOverdue(status: string, dueDate: string, todayIso?: string): boolean {
  if (status === 'approved') return false;
  if (!dueDate) return false;
  const due = dueDateToInstant(dueDate);
  if (Number.isNaN(due)) return false;
  const ref = todayIso ? new Date(todayIso).getTime() : Date.now();
  return due < ref;
}

// Hiển thị hạn nộp kèm giờ theo Asia/Bangkok; dữ liệu cũ chỉ có ngày thì hiện ngày.
export function formatDueDate(dueDate: string): string {
  if (!dueDate) return '—';
  if (!dueDate.includes('T')) {
    const [y, m, day] = dueDate.slice(0, 10).split('-');
    return day && m && y ? `${day}/${m}/${y}` : dueDate;
  }
  return formatVietnamDateTime(dueDate);
}

export function getTaskStatusLabel(status: string): {
  label: string;
  tone: 'neutral' | 'blue' | 'amber' | 'green' | 'red';
} {
  switch (status) {
    case 'todo':
      return { label: 'Chờ nhận', tone: 'neutral' };
    case 'in_progress':
      return { label: 'Đang thực hiện', tone: 'blue' };
    case 'submitted':
      return { label: 'Đã nộp · Chờ duyệt', tone: 'amber' };
    case 'approved':
      return { label: 'Đã duyệt hoàn thành', tone: 'green' };
    case 'needs_revision':
      return { label: 'Cần chỉnh sửa', tone: 'red' };
    default:
      return { label: status, tone: 'neutral' };
  }
}

export function getRoleLabel(role: string): string {
  switch (role) {
    case 'admin':
      return 'Quản trị viên';
    case 'leader':
      return 'Trưởng nhóm';
    case 'member':
      return 'Thành viên';
    case 'lecturer':
      return 'Giảng viên';
    default:
      return role;
  }
}

export function getActivityTypeLabel(type: string): string {
  switch (type) {
    case 'login':
      return 'Đăng nhập';
    case 'create_group':
      return 'Tạo nhóm';
    case 'invite_member':
      return 'Mời thành viên';
    case 'create_project':
      return 'Tạo dự án';
    case 'create_task':
      return 'Tạo nhiệm vụ';
    case 'claim_task':
      return 'Nhận nhiệm vụ';
    case 'upload_file':
      return 'Tải tệp lên';
    case 'update_version':
      return 'Cập nhật phiên bản';
    case 'restore_version':
      return 'Khôi phục phiên bản';
    case 'mark_official':
      return 'Đánh dấu bản chính thức';
    case 'comment':
      return 'Bình luận';
    case 'submit_task':
      return 'Nộp bài';
    case 'complete_task':
      return 'Cập nhật tiến độ';
    case 'approve_task':
      return 'Duyệt nhiệm vụ';
    case 'update_settings':
      return 'Cấu hình hệ thống';
    default:
      return type;
  }
}

export function validateClientFileSelection(
  file: { name: string; size: number },
  allowedExtensions: string[],
  maxFileSizeMb: number,
): { valid: boolean; error?: string } {
  const parts = file.name.split('.');
  const ext = parts.length > 1 ? parts[parts.length - 1].toLowerCase() : '';
  if (!ext) {
    return { valid: false, error: `${file.name}: Tệp không có phần mở rộng hợp lệ.` };
  }
  const allowedSet = new Set(allowedExtensions.map((e) => e.toLowerCase()));
  if (!allowedSet.has(ext)) {
    return { valid: false, error: `${file.name}: Định dạng .${ext} không nằm trong danh sách cho phép.` };
  }
  if (file.size <= 0) {
    return { valid: false, error: `${file.name}: Tệp rỗng (0 B).` };
  }
  if (file.size > maxFileSizeMb * 1024 * 1024) {
    return { valid: false, error: `${file.name}: Vượt quá giới hạn ${maxFileSizeMb} MB.` };
  }
  return { valid: true };
}

export function formatVietnamDateTime(isoString: string): string {
  if (!isoString) return '—';
  const normalized = isoString.includes('T') ? isoString : `${isoString.replace(' ', 'T')}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return isoString;
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Bangkok',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}
