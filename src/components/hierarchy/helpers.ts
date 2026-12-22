import type { ClassItem, Course, Faculty } from '../../types.ts';

export type Feedback = { type: 'ok' | 'err'; text: string };

export interface AccountItem {
  id: number;
  fullName: string;
  email: string;
  studentCode: string;
  role: string;
}

export interface ImportRow {
  row: number;
  fullName?: string;
  email?: string;
  studentCode?: string;
  status: string;
  errors?: string[];
}

export interface ImportPreview {
  role: string;
  rows: ImportRow[];
}

export interface ImportResult {
  created: number;
  skipped: number;
  errors: unknown;
}

export interface ClassMemberItem {
  id: number;
  fullName: string;
  studentCode: string;
  role: string;
}

export interface ClassGroupItem {
  id: number;
  name: string;
  description: string;
  members: ClassMemberItem[];
  memberCount: number;
  progressPercent: number;
  approvedPercent: number;
  overdueCount: number;
}

export interface ClassDetail {
  members: ClassMemberItem[];
  groups: ClassGroupItem[];
}

export function errText(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

export function asList<T>(data: unknown, keys: string[]): T[] {
  if (Array.isArray(data)) return data as T[];
  if (data && typeof data === 'object') {
    for (const key of keys) {
      const value = (data as Record<string, unknown>)[key];
      if (Array.isArray(value)) return value as T[];
    }
  }
  return [];
}

export function str(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value;
    if (typeof value === 'number') return String(value);
  }
  return '';
}

export type Raw = Record<string, unknown>;

export function normalizeFaculty(raw: Raw): Faculty {
  return {
    id: Number(raw.id),
    name: str(raw.name),
    code: str(raw.code) || undefined,
    description: str(raw.description) || undefined,
  };
}

export function normalizeCourse(raw: Raw): Course {
  const facultyRaw = raw.faculty as Raw | undefined;
  const lecturersRaw = asList<Raw>(raw.lecturers, ['lecturers']);
  return {
    id: Number(raw.id),
    name: str(raw.name),
    code: str(raw.code) || undefined,
    description: str(raw.description) || undefined,
    facultyId:
      raw.facultyId != null
        ? Number(raw.facultyId)
        : raw.faculty_id != null
          ? Number(raw.faculty_id)
          : facultyRaw?.id != null
            ? Number(facultyRaw.id)
            : null,
    facultyName: str(raw.facultyName, raw.faculty_name, facultyRaw?.name) || undefined,
    lecturers: lecturersRaw.map((l) => ({
      id: Number(l.id),
      fullName: str(l.fullName, l.full_name, l.name),
      email: str(l.email),
    })),
  };
}

export function normalizeClass(raw: Raw): ClassItem {
  const courseRaw = raw.course as Raw | undefined;
  return {
    id: Number(raw.id),
    name: str(raw.name, raw.title),
    courseId:
      raw.courseId != null
        ? Number(raw.courseId)
        : raw.course_id != null
          ? Number(raw.course_id)
          : courseRaw?.id != null
            ? Number(courseRaw.id)
            : null,
    courseName: str(raw.courseName, raw.course_name, courseRaw?.name) || undefined,
    courseCode: str(raw.courseCode, raw.course_code, raw.code) || undefined,
    semester: str(raw.semester) || undefined,
    description: str(raw.description) || undefined,
    lecturerName: str(raw.lecturerName, raw.lecturer_name) || undefined,
    memberCount:
      raw.memberCount != null
        ? Number(raw.memberCount)
        : raw.member_count != null
          ? Number(raw.member_count)
          : undefined,
    groupCount:
      raw.groupCount != null
        ? Number(raw.groupCount)
        : raw.group_count != null
          ? Number(raw.group_count)
          : undefined,
    inviteCode: str(raw.inviteCode, raw.invite_code) || undefined,
  };
}

export function normalizeMember(raw: Raw): ClassMemberItem {
  return {
    id: Number(raw.id ?? raw.userId ?? raw.user_id),
    fullName: str(raw.fullName, raw.full_name, raw.name),
    studentCode: str(raw.studentCode, raw.student_code),
    role: str(raw.role, raw.group_role, raw.roleInClass, raw.role_in_class),
  };
}

export function normalizeDetail(data: unknown): ClassDetail {
  const root = (data && typeof data === 'object' ? data : {}) as Raw;
  const inner = (root.class && typeof root.class === 'object' ? root.class : root) as Raw;
  const members = asList<Raw>(root.members ?? inner.members, ['members']).map(normalizeMember);
  const groups = asList<Raw>(root.groups ?? inner.groups, ['groups']).map((g) => ({
    id: Number(g.id),
    name: str(g.name),
    description: str(g.description),
    members: asList<Raw>(g.members, ['members']).map(normalizeMember),
    memberCount: Number(g.memberCount ?? g.member_count) || asList<Raw>(g.members, ['members']).length,
    progressPercent: Math.round(Number(g.progressPercent ?? g.progress_percent) || 0),
    approvedPercent: Math.round(Number(g.approvedPercent ?? g.approved_percent) || 0),
    overdueCount: Number(g.overdueCount ?? g.overdue_count) || 0,
  }));
  return { members, groups };
}

export function normalizeAccount(raw: Raw): AccountItem {
  return {
    id: Number(raw.id),
    fullName: str(raw.fullName, raw.full_name, raw.name),
    email: str(raw.email),
    studentCode: str(raw.studentCode, raw.student_code),
    role: str(raw.role),
  };
}
