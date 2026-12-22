import { useEffect, useRef, useState } from 'react';
import { apiRequest } from '../api/client.ts';

export interface LookedUpStudent {
  id: number;
  fullName: string;
  studentCode: string;
  role: string;
}

type LookupStatus = 'idle' | 'loading' | 'found' | 'notfound' | 'error';

const inputCls =
  'w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-red-600 focus:outline-none focus:ring-2 focus:ring-red-600/20 disabled:bg-slate-100 read-only:bg-slate-50';
const labelCls = 'block text-sm font-medium text-slate-700 mb-1.5';

interface StudentCodeNameFieldsProps {
  idPrefix: string;
  code: string;
  onCodeChange: (code: string) => void;
  codeLabel?: string;
  nameLabel?: string;
  placeholder?: string;
  required?: boolean;
  /** Tên nhập tay khi chưa tra được (form tạo tài khoản mới). Không truyền = ô tên luôn chỉ đọc. */
  manualName?: string;
  onManualNameChange?: (name: string) => void;
  onStudentChange?: (student: LookedUpStudent | null) => void;
  foundText?: string;
  notFoundText?: string;
  className?: string;
}

/**
 * Cặp ô Mã sinh viên + Họ và tên dùng chung toàn hệ thống:
 * nhập mã là tự tra cơ sở dữ liệu (debounce khi gõ) và điền họ tên,
 * không phải nhập tay, không chờ rời ô.
 */
export function StudentCodeNameFields({
  idPrefix,
  code,
  onCodeChange,
  codeLabel = 'Mã sinh viên',
  nameLabel = 'Họ và tên',
  placeholder = 'Nhập mã sinh viên',
  required = false,
  manualName,
  onManualNameChange,
  onStudentChange,
  foundText = 'Đã tìm thấy tài khoản, họ tên tự điền từ cơ sở dữ liệu.',
  notFoundText = 'Không tìm thấy tài khoản sinh viên với mã này.',
  className = 'grid grid-cols-1 sm:grid-cols-2 gap-4',
}: StudentCodeNameFieldsProps) {
  const [status, setStatus] = useState<LookupStatus>('idle');
  const [student, setStudent] = useState<LookedUpStudent | null>(null);
  const seqRef = useRef(0);
  const onStudentChangeRef = useRef(onStudentChange);
  onStudentChangeRef.current = onStudentChange;

  useEffect(() => {
    const trimmed = code.trim();
    const seq = ++seqRef.current;
    if (trimmed.length < 3) {
      setStatus('idle');
      setStudent(null);
      onStudentChangeRef.current?.(null);
      return;
    }
    setStatus('loading');
    const timer = window.setTimeout(() => {
      apiRequest<{ student: LookedUpStudent }>(
        `/api/students/lookup?studentCode=${encodeURIComponent(trimmed)}`,
      )
        .then((data) => {
          if (seqRef.current !== seq) return;
          setStudent(data.student);
          setStatus('found');
          onStudentChangeRef.current?.(data.student);
        })
        .catch((err: unknown) => {
          if (seqRef.current !== seq) return;
          setStudent(null);
          const message = err instanceof Error ? err.message : '';
          setStatus(message.includes('Không tìm thấy') ? 'notfound' : 'error');
          onStudentChangeRef.current?.(null);
        });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [code]);

  const nameValue = student ? student.fullName : manualName ?? '';
  const nameReadOnly = Boolean(student) || !onManualNameChange;

  return (
    <div className={className}>
      <div>
        <label htmlFor={`${idPrefix}-code`} className={labelCls}>{codeLabel}</label>
        <input
          id={`${idPrefix}-code`}
          type="text"
          required={required}
          value={code}
          onChange={(e) => onCodeChange(e.target.value)}
          placeholder={placeholder}
          autoComplete="off"
          className={inputCls}
        />
      </div>
      <div>
        <label htmlFor={`${idPrefix}-name`} className={labelCls}>{nameLabel}</label>
        <input
          id={`${idPrefix}-name`}
          type="text"
          required={required && !student}
          value={nameValue}
          readOnly={nameReadOnly}
          onChange={(e) => onManualNameChange?.(e.target.value)}
          placeholder={status === 'loading' ? 'Đang tra cứu...' : 'Họ tên tự điền theo mã sinh viên'}
          className={inputCls}
        />
      </div>
      {status !== 'idle' && (
        <p
          className={`text-xs sm:col-span-2 ${
            status === 'found' ? 'text-slate-700' : status === 'loading' ? 'text-slate-500' : 'text-red-600'
          }`}
          role="status"
        >
          {status === 'loading' && 'Đang tra cứu họ tên theo mã sinh viên...'}
          {status === 'found' && foundText}
          {status === 'notfound' && notFoundText}
          {status === 'error' && 'Không tra cứu được lúc này, thử lại sau.'}
        </p>
      )}
    </div>
  );
}
