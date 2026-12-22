-- DATAHUB schema cho PostgreSQL 14.
-- Chạy tự động khi máy chủ khởi động (initDatabase trong server/db.ts).
-- is_active / is_official giữ INTEGER 0/1 để tương thích code và dữ liệu cũ.

CREATE TABLE IF NOT EXISTS users (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'leader', 'member', 'lecturer')),
  student_code TEXT DEFAULT '',
  avatar_url TEXT DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS groups (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL,
  course_code TEXT DEFAULT '',
  description TEXT DEFAULT '',
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS group_members (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  group_role TEXT NOT NULL CHECK (group_role IN ('leader', 'member', 'lecturer')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(group_id, user_id)
);

CREATE TABLE IF NOT EXISTS projects (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'archived')),
  start_date TEXT NOT NULL,
  due_date TEXT NOT NULL,
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS project_members (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_in_project TEXT NOT NULL DEFAULT 'member',
  added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(project_id, user_id)
);

CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_by INTEGER NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'submitted', 'approved', 'needs_revision')),
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
  progress_percent INTEGER NOT NULL DEFAULT 0 CHECK (progress_percent >= 0 AND progress_percent <= 100),
  due_date TEXT NOT NULL,
  approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS task_comments (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS file_assets (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
  logical_name TEXT NOT NULL,
  extension TEXT NOT NULL,
  created_by INTEGER NOT NULL REFERENCES users(id),
  current_version_id INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS file_versions (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  file_asset_id INTEGER NOT NULL REFERENCES file_assets(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  original_filename TEXT NOT NULL,
  stored_rel_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  sha256_hash TEXT NOT NULL,
  work_summary TEXT NOT NULL DEFAULT '',
  update_notes TEXT NOT NULL DEFAULT '',
  task_status_snapshot TEXT NOT NULL DEFAULT '',
  uploaded_by INTEGER NOT NULL REFERENCES users(id),
  is_official INTEGER NOT NULL DEFAULT 0,
  restored_from_version_id INTEGER REFERENCES file_versions(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(file_asset_id, version_number)
);

CREATE TABLE IF NOT EXISTS activity_logs (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  group_id INTEGER REFERENCES groups(id) ON DELETE SET NULL,
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
  activity_type TEXT NOT NULL,
  description TEXT NOT NULL,
  target_type TEXT DEFAULT '',
  target_id INTEGER,
  target_label TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS system_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Chỉ mục cho các cột khóa ngoại và đường truy vấn thường dùng
-- (PostgreSQL không tự tạo chỉ mục cho khóa ngoại).
CREATE INDEX IF NOT EXISTS idx_group_members_user ON group_members(user_id);
CREATE INDEX IF NOT EXISTS idx_projects_group ON projects(group_id);
CREATE INDEX IF NOT EXISTS idx_project_members_user ON project_members(user_id);
CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id);
CREATE INDEX IF NOT EXISTS idx_tasks_assignee ON tasks(assignee_id);
CREATE INDEX IF NOT EXISTS idx_task_comments_task ON task_comments(task_id);
CREATE INDEX IF NOT EXISTS idx_file_assets_project ON file_assets(project_id);
CREATE INDEX IF NOT EXISTS idx_file_assets_task ON file_assets(task_id);
CREATE INDEX IF NOT EXISTS idx_file_versions_asset ON file_versions(file_asset_id);
CREATE INDEX IF NOT EXISTS idx_file_versions_uploader ON file_versions(uploaded_by);
CREATE INDEX IF NOT EXISTS idx_activity_logs_group ON activity_logs(group_id);
CREATE INDEX IF NOT EXISTS idx_activity_logs_user ON activity_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens(user_id);

-- ============================================================================
-- BỔ SUNG 18/12/2026 — mô hình Admin → Khóa → Lớp → Nhóm → Dự án
-- (yêu cầu của Thắng, xem CHUC-NANG-HE-THONG.md mục 0)
-- Mọi câu lệnh dưới đây idempotent: chạy lại mỗi lần khởi động không lỗi,
-- không xóa bảng/cột/dữ liệu cũ. Phân quyền chi tiết vẫn kiểm tra ở API;
-- schema giữ các quan hệ và ràng buộc để API dựa vào.
-- ============================================================================

-- Tài khoản cấp từ trên xuống:
-- - admin tạo tài khoản giảng viên và cấp hàng loạt tài khoản sinh viên;
-- - sinh viên đăng nhập bằng mã sinh viên (student_code), không cần Gmail;
-- - must_change_password = 1 với tài khoản mật khẩu mặc định, đổi ở lần đăng nhập đầu;
-- - created_by ghi ai đã cấp tài khoản (admin), NULL với tài khoản cũ/tự tạo.
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password INTEGER NOT NULL DEFAULT 0
  CHECK (must_change_password IN (0, 1));
-- password_is_default = 1: chỉ còn dùng cho tài khoản sinh viên cũ
-- đang dùng mật khẩu mặc định là mã sinh viên, chưa đổi lần đầu.
-- Tài khoản do admin đặt mật khẩu ban đầu/đã đổi = 0.
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_is_default INTEGER NOT NULL DEFAULT 0
  CHECK (password_is_default IN (0, 1));
ALTER TABLE users ADD COLUMN IF NOT EXISTS created_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- Mã sinh viên duy nhất khi có giá trị (không phân biệt hoa/thường) để đăng nhập.
-- Tài khoản giảng viên/admin để trống mã sinh viên vẫn tạo được nhiều tài khoản.
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_student_code
  ON users (lower(student_code))
  WHERE student_code IS NOT NULL AND student_code <> '';
CREATE INDEX IF NOT EXISTS idx_users_created_by ON users(created_by);
CREATE INDEX IF NOT EXISTS idx_users_role_active ON users(role, is_active);

-- Khóa học / khóa đào tạo do admin tạo (ví dụ: K11, học kỳ I 2026-2027).
CREATE TABLE IF NOT EXISTS courses (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_courses_code
  ON courses (lower(code))
  WHERE code <> '';
CREATE INDEX IF NOT EXISTS idx_courses_created_by ON courses(created_by);
CREATE INDEX IF NOT EXISTS idx_courses_active ON courses(is_active);

-- Lớp học do giảng viên tạo và quản lý. course_id cho phép NULL để lớp tạo
-- trước khi gắn khóa vẫn dùng được; course_code giữ mã môn học dạng chữ.
CREATE TABLE IF NOT EXISTS classes (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  course_id INTEGER REFERENCES courses(id) ON DELETE SET NULL,
  lecturer_id INTEGER NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  course_code TEXT NOT NULL DEFAULT '',
  semester TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  invite_code TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_classes_invite_code
  ON classes (invite_code)
  WHERE invite_code IS NOT NULL AND invite_code <> '';
CREATE INDEX IF NOT EXISTS idx_classes_lecturer ON classes(lecturer_id);
CREATE INDEX IF NOT EXISTS idx_classes_course ON classes(course_id);
CREATE INDEX IF NOT EXISTS idx_classes_lecturer_active ON classes(lecturer_id, is_active);

-- Sinh viên trong lớp. Giảng viên thêm trưởng nhóm vào lớp (member_role='leader'),
-- trưởng nhóm thêm thành viên vào nhóm dự án qua group_members như hiện tại.
-- added_by ghi ai thêm (giảng viên hoặc trưởng nhóm) để truy vết phân quyền.
CREATE TABLE IF NOT EXISTS class_members (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  member_role TEXT NOT NULL DEFAULT 'student'
    CHECK (member_role IN ('student', 'leader')),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'pending', 'removed')),
  added_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(class_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_class_members_user ON class_members(user_id);
CREATE INDEX IF NOT EXISTS idx_class_members_class_status ON class_members(class_id, status);
CREATE INDEX IF NOT EXISTS idx_class_members_added_by ON class_members(added_by);

-- Nhóm thuộc một lớp. NULL cho nhóm cũ chưa gán lớp, dữ liệu cũ không vỡ.
ALTER TABLE groups ADD COLUMN IF NOT EXISTS class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL;
ALTER TABLE groups ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE groups ADD COLUMN IF NOT EXISTS invite_code TEXT;
CREATE INDEX IF NOT EXISTS idx_groups_class ON groups(class_id);
CREATE INDEX IF NOT EXISTS idx_group_members_group_role ON group_members(group_id, group_role);

-- Nhắn tin theo dự án, real-time Socket.IO, mô hình 1-N và N-1:
-- - giảng viên/admin gửi: audience='group', toàn bộ thành viên nhóm nhận;
-- - sinh viên (leader/member) gửi: audience='lecturer', chỉ giảng viên nhận.
-- sender_role lưu vai trò tại thời điểm gửi để quy tắc hiển thị không đổi
-- khi vai trò tài khoản thay đổi sau này.
-- Truy vấn hiển thị (API bắt buộc áp dụng, kèm kiểm tra thành viên nhóm/lớp):
-- - giảng viên/admin của lớp/dự án: mọi tin của dự án;
-- - thành viên: chỉ tin audience='group' và tin do chính mình gửi.
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('admin', 'leader', 'member', 'lecturer')),
  audience TEXT NOT NULL CHECK (audience IN ('group', 'lecturer')),
  body TEXT NOT NULL CHECK (length(btrim(body)) > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (
    (sender_role IN ('admin', 'lecturer') AND audience = 'group')
    OR (sender_role IN ('leader', 'member') AND audience = 'lecturer')
  )
);
CREATE INDEX IF NOT EXISTS idx_messages_project_created ON messages(project_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_messages_sender ON messages(sender_id);
CREATE INDEX IF NOT EXISTS idx_messages_project_audience ON messages(project_id, audience, created_at DESC);

-- Đã đọc theo từng người nhận, phục vụ huy hiệu tin chưa đọc khi real-time.
CREATE TABLE IF NOT EXISTS message_reads (
  message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_message_reads_user ON message_reads(user_id, read_at DESC);
-- Hội thoại theo nhóm (không bắt buộc có dự án): giảng viên gửi cả nhóm,
-- sinh viên trả lời chỉ giảng viên. project_id giữ cho dữ liệu cũ.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE;
ALTER TABLE messages ALTER COLUMN project_id DROP NOT NULL;
CREATE INDEX IF NOT EXISTS idx_messages_group_created ON messages(group_id, created_at DESC, id DESC);

-- Tiến độ phần trăm theo nhóm cho giảng viên xem (không cần bảng điểm).
-- progress_percent: trung bình tiến độ công việc; approved_percent: tỉ lệ
-- công việc đã duyệt; overdue_count: việc quá hạn chưa duyệt.
CREATE OR REPLACE VIEW group_progress AS
SELECT
  g.id AS group_id,
  g.class_id,
  COUNT(t.id) AS task_count,
  COALESCE(ROUND(AVG(t.progress_percent))::INTEGER, 0) AS progress_percent,
  COALESCE(
    ROUND(100.0 * COUNT(t.id) FILTER (WHERE t.status = 'approved')
      / NULLIF(COUNT(t.id), 0))::INTEGER,
    0
  ) AS approved_percent,
  COUNT(t.id) FILTER (
    WHERE t.status <> 'approved' AND (CASE WHEN length(t.due_date) = 10 THEN t.due_date || 'T23:59:59+07:00' ELSE t.due_date END)::timestamptz < now()
  ) AS overdue_count
FROM groups g
LEFT JOIN projects p ON p.group_id = g.id
LEFT JOIN tasks t ON t.project_id = p.id
GROUP BY g.id, g.class_id;

COMMENT ON TABLE courses IS 'Khoa hoc/khoa dao tao do admin tao';
COMMENT ON TABLE classes IS 'Lop hoc do giang vien tao va quan ly';
COMMENT ON TABLE class_members IS 'Sinh vien trong lop; giang vien them truong nhom vao lop';
COMMENT ON TABLE messages IS 'Nhan tin theo du an 1-N va N-1, real-time Socket.IO';
COMMENT ON COLUMN users.student_code IS 'Ma sinh vien dung dang nhap, duy nhat khi co gia tri';
COMMENT ON COLUMN users.must_change_password IS '1 = phai doi mat khau mac dinh o lan dang nhap dau';
COMMENT ON COLUMN users.created_by IS 'Ai da cap tai khoan (thuong la admin)';
COMMENT ON COLUMN groups.class_id IS 'Lop cua nhom, NULL voi nhom cu chua gan lop';

-- ============================================================================
-- BỔ SUNG 18/12/2026 (đính chính của Thắng) — cây Khoa -> Khóa -> Lớp học phần
-- Học theo tín chỉ: KHÔNG có lớp hành chính cố định. "Lớp" là lớp học phần
-- theo môn học thuộc một khóa (ví dụ: khóa K11, lớp học phần Quản lý toán
-- rời rạc). Quyền giảng viên gắn theo PHÂN CÔNG từng khóa/lớp: năm này dạy
-- khóa/lớp này, năm sau dạy khóa/lớp khác.
-- Mọi câu lệnh idempotent, không xóa dữ liệu cũ.
-- ============================================================================

-- Khoa do admin tạo (cấp tổ chức cao nhất).
CREATE TABLE IF NOT EXISTS faculties (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_faculties_code
  ON faculties (lower(code))
  WHERE code <> '';
CREATE INDEX IF NOT EXISTS idx_faculties_active ON faculties(is_active);

-- Khóa (K11, K12...) thuộc một khoa. NULL cho khóa tạo trước khi có khoa.
ALTER TABLE courses ADD COLUMN IF NOT EXISTS faculty_id INTEGER REFERENCES faculties(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_courses_faculty ON courses(faculty_id);

-- Phân công giảng viên phụ trách theo từng khóa. Giảng viên chỉ tạo được lớp
-- học phần trong khóa mình được phân công; quyền trên một lớp cụ thể vẫn xét
-- theo classes.lecturer_id của lớp đó.
CREATE TABLE IF NOT EXISTS course_lecturers (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  lecturer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assigned_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(course_id, lecturer_id)
);
CREATE INDEX IF NOT EXISTS idx_course_lecturers_lecturer ON course_lecturers(lecturer_id);
CREATE INDEX IF NOT EXISTS idx_course_lecturers_course ON course_lecturers(course_id);

-- Mã xác thực đổi mật khẩu lần đầu: chỉ lưu bản băm SHA-256 (kèm user_id khi
-- băm ở phía máy chủ), hết hạn 10 phút, đếm số lần nhập sai, dùng một lần.
CREATE TABLE IF NOT EXISTS password_change_codes (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_password_change_codes_user_created
  ON password_change_codes(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_password_change_codes_user_unused
  ON password_change_codes(user_id, used_at, expires_at);

COMMENT ON TABLE faculties IS 'Khoa do admin tao, cap to chuc cao nhat';
COMMENT ON COLUMN courses.faculty_id IS 'Khoa cua khoa hoc/khoa dao tao, NULL voi khoa cu';
COMMENT ON TABLE course_lecturers IS 'Phan cong giang vien phu trach theo tung khoa';
COMMENT ON TABLE password_change_codes IS 'Ma xac thuc doi mat khau lan dau, luu dang bam';

-- ============================================================================
-- BỔ SUNG 18/12/2026 — điểm thang 10, thông báo, tìm kiếm, Google Sheets,
-- biểu đồ tiến độ, nhật ký quản trị (Thắng: làm nốt các phần còn lại).
-- Idempotent, không xóa dữ liệu cũ.
-- ============================================================================
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS task_code TEXT NOT NULL DEFAULT '';
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS weight_percent NUMERIC(5,2) NOT NULL DEFAULT 0
  CHECK (weight_percent >= 0 AND weight_percent <= 100);
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS evaluated_percent INTEGER
  CHECK (evaluated_percent IS NULL OR (evaluated_percent >= 0 AND evaluated_percent <= 100));
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS evaluated_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS evaluated_at TIMESTAMPTZ;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS evaluation_note TEXT NOT NULL DEFAULT '';
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS late_minutes INTEGER NOT NULL DEFAULT 0 CHECK (late_minutes >= 0);
CREATE UNIQUE INDEX IF NOT EXISTS uq_tasks_project_code
  ON tasks (project_id, lower(task_code)) WHERE task_code <> '';

CREATE TABLE IF NOT EXISTS task_evaluations (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  evaluator_id INTEGER NOT NULL REFERENCES users(id),
  old_percent INTEGER,
  new_percent INTEGER,
  old_weight NUMERIC(5,2),
  new_weight NUMERIC(5,2),
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_task_evaluations_task ON task_evaluations(task_id, created_at DESC);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL DEFAULT 'info',
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  link_view TEXT NOT NULL DEFAULT '',
  is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0,1)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read, created_at DESC);

CREATE TABLE IF NOT EXISTS group_progress_snapshots (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  progress_percent INTEGER NOT NULL DEFAULT 0,
  approved_percent INTEGER NOT NULL DEFAULT 0,
  overdue_count INTEGER NOT NULL DEFAULT 0,
  recorded_date DATE NOT NULL DEFAULT CURRENT_DATE,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(group_id, recorded_date)
);
CREATE INDEX IF NOT EXISTS idx_snapshots_group ON group_progress_snapshots(group_id, recorded_date);

CREATE TABLE IF NOT EXISTS google_connections (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  google_email TEXT NOT NULL DEFAULT '',
  refresh_token_encrypted TEXT NOT NULL DEFAULT '',
  access_token_encrypted TEXT NOT NULL DEFAULT '',
  token_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sheets_syncs (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scope_type TEXT NOT NULL CHECK (scope_type IN ('group','class')),
  scope_id INTEGER NOT NULL,
  spreadsheet_id TEXT NOT NULL DEFAULT '',
  spreadsheet_url TEXT NOT NULL DEFAULT '',
  last_status TEXT NOT NULL DEFAULT '',
  last_error TEXT NOT NULL DEFAULT '',
  last_synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(user_id, scope_type, scope_id)
);

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit_logs(created_at DESC);

-- Cài đặt mặc định: nộp trễ vẫn nộp được + đánh dấu trễ; can thiệp giảng viên tắt.
INSERT INTO system_settings (key, value) VALUES ('late_submission_policy', 'allow_mark_late')
  ON CONFLICT (key) DO NOTHING;
INSERT INTO system_settings (key, value) VALUES ('lecturer_intervention', 'off')
  ON CONFLICT (key) DO NOTHING;

-- Chấm điểm công bằng theo độ đóng góp (WebPA mềm 50/50 mặc định, tùy chọn WebPA chặt 100%)
-- và cho phép giảng viên nhập điểm gốc sản phẩm nhóm (NULL = tự lấy theo % hoàn thành dự án).
ALTER TABLE projects ADD COLUMN IF NOT EXISTS lecturer_score NUMERIC(4,2)
  CHECK (lecturer_score IS NULL OR (lecturer_score >= 0 AND lecturer_score <= 10));
ALTER TABLE projects ADD COLUMN IF NOT EXISTS scoring_mode TEXT NOT NULL DEFAULT 'webpa_soft'
  CHECK (scoring_mode IN ('webpa_soft', 'webpa_strict'));
