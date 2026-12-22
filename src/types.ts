export type UserRole = 'admin' | 'leader' | 'member' | 'lecturer';

export type PageView =
  | 'dashboard'
  | 'projects'
  | 'tasks'
  | 'upload'
  | 'repository'
  | 'versions'
  | 'members'
  | 'scores'
  | 'hierarchy'
  | 'messages'
  | 'admin';

export interface User {
  id: number;
  email: string;
  fullName: string;
  role: UserRole;
  studentCode: string;
  avatarUrl: string;
  mustChangePassword?: boolean;
}

// Phân cấp: Khoa -> Khóa (K11, K12) -> Lớp học phần -> Nhóm.
export interface Faculty {
  id: number;
  name: string;
  code?: string;
  description?: string;
}

export interface CourseLecturer {
  id: number;
  fullName: string;
  email: string;
}

export interface Course {
  id: number;
  name: string;
  code?: string;
  description?: string;
  facultyId?: number | null;
  facultyName?: string;
  lecturers?: CourseLecturer[];
}

export interface ClassItem {
  id: number;
  name: string;
  courseId?: number | null;
  courseName?: string;
  courseCode?: string;
  semester?: string;
  description?: string;
  lecturerName?: string;
  memberCount?: number;
  groupCount?: number;
  inviteCode?: string;
}

export interface DirectoryUser {
  id: number;
  full_name: string;
  email: string;
  role: UserRole;
  student_code: string;
  avatar_url: string;
  is_active: number;
  created_at?: string;
}

export interface GroupMember {
  id: number;
  full_name: string;
  email: string;
  role: UserRole;
  group_role: 'leader' | 'member' | 'lecturer';
  student_code: string;
  avatar_url: string;
  joined_at: string;
}

export interface Group {
  id: number;
  class_id?: number | null;
  name: string;
  course_code: string;
  description: string;
  created_by: number;
  creator_name: string;
  project_count: number;
  created_at: string;
  invite_code?: string | null;
  members: GroupMember[];
}

export interface ProjectMember {
  id: number;
  full_name: string;
  email: string;
  student_code?: string;
  role: UserRole;
  role_in_project: string;
  avatar_url: string;
}

export interface Project {
  id: number;
  group_id: number;
  group_name: string;
  course_code: string;
  name: string;
  description: string;
  status: string;
  start_date: string;
  due_date: string;
  creator_name: string;
  task_count: number;
  completed_task_count: number;
  file_count: number;
  members: ProjectMember[];
}

export interface Task {
  id: number;
  project_id: number;
  project_name: string;
  group_id: number;
  group_name: string;
  title: string;
  description: string;
  assignee_id: number | null;
  assignee_name: string | null;
  assignee_avatar: string | null;
  created_by: number;
  creator_name: string;
  approver_name: string | null;
  status: 'todo' | 'in_progress' | 'submitted' | 'approved' | 'needs_revision';
  priority: 'low' | 'medium' | 'high';
  progress_percent: number;
  due_date: string;
  approved_at: string | null;
  file_count: number;
  comment_count: number;
  task_code?: string;
  weight_percent?: number;
  evaluated_percent?: number | null;
  submitted_at?: string | null;
  late_minutes?: number;
  created_at: string;
  updated_at: string;
}

export interface TaskComment {
  id: number;
  task_id: number;
  user_id: number;
  user_name: string;
  user_role: UserRole;
  user_avatar: string;
  content: string;
  created_at: string;
}

export interface FileAsset {
  id: number;
  project_id: number;
  project_name: string;
  group_id: number;
  group_name: string;
  task_id: number | null;
  task_title: string | null;
  logical_name: string;
  extension: string;
  current_version_id: number;
  latest_version_number: number;
  latest_filename: string;
  latest_file_size: number;
  latest_sha256: string;
  latest_work_summary: string;
  latest_uploaded_at: string;
  latest_is_official: number;
  uploader_id: number;
  uploader_name: string;
  uploader_avatar: string;
  version_count: number;
  has_official_version: number;
  created_by?: number;
  can_delete?: boolean;
}

export interface FileVersion {
  id: number;
  file_asset_id: number;
  logical_name?: string;
  extension?: string;
  project_id?: number;
  project_name?: string;
  group_id?: number;
  group_name?: string;
  task_id?: number | null;
  task_title?: string | null;
  version_number: number;
  original_filename: string;
  stored_rel_path?: string;
  mime_type: string;
  file_size: number;
  sha256_hash: string;
  work_summary: string;
  update_notes: string;
  task_status_snapshot: string;
  uploaded_by: number;
  uploader_name: string;
  uploader_avatar: string;
  is_official: number;
  restored_from_version_id: number | null;
  restored_from_version_number: number | null;
  created_at: string;
  onDisk?: boolean;
  isDiffable?: boolean;
}

export interface ActivityLog {
  id: number;
  user_id: number;
  user_name: string;
  user_role: UserRole;
  user_avatar: string;
  group_id: number | null;
  group_name: string | null;
  project_id: number | null;
  project_name: string | null;
  task_id: number | null;
  task_title: string | null;
  activity_type: string;
  description: string;
  target_type: string;
  target_id: number | null;
  target_label: string;
  created_at: string;
}

export interface MemberContribution {
  id: number;
  full_name: string;
  email: string;
  role: UserRole;
  student_code: string;
  avatar_url: string;
  assignedTasks: number;
  completedTasks: number;
  overdueTasks: number;
  uploadedFiles: number;
  createdVersions: number;
  totalBytes: number;
  completionRate: number;
}

export interface UploadPolicy {
  maxFileSizeMb: number;
  allowedExtensions: string[];
}

export interface AdminOverviewPayload {
  stats: {
    totalFaculties: number;
    totalCourses: number;
    lecturerAccounts: number;
    studentAccounts: number;
    pendingFirstChange: number;
    lecturerAssignments: number;
    coursesWithoutLecturer: number;
  };
}

export interface DashboardPayload {
  stats: {
    totalGroups: number;
    totalProjects: number;
    totalMembers: number;
    totalTasks: number;
    totalFiles: number;
    totalVersions: number;
    inProgressTasks: number;
    completedTasks: number;
    overdueTasks: number;
    totalStorageBytes: number;
  };
  recentActivities: ActivityLog[];
  upcomingDeadlines: Array<{
    id: number;
    title: string;
    status: string;
    priority: string;
    progress_percent: number;
    due_date: string;
    project_id: number;
    project_name: string;
    assignee_name: string | null;
  }>;
}
