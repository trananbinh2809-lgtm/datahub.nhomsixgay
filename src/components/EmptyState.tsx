import { Users } from 'lucide-react';
import type { UserRole } from '../types.ts';

// Trạng thái rỗng khi sinh viên chưa thuộc nhóm nào: nói rõ tình trạng và
// bước tiếp theo, thay vì hiện form/danh sách như thể đã có nhóm.
export function NoGroupState({ role }: { role: UserRole }) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
      <Users className="mx-auto h-10 w-10 text-slate-300" />
      <p className="font-display text-base font-semibold text-slate-900">Bạn chưa có nhóm</p>
      <p className="mx-auto max-w-md text-sm leading-relaxed text-slate-500">
        {role === 'leader'
          ? 'Quét mã QR vào lớp do giảng viên cấp, hoặc chờ giảng viên thêm bạn làm trưởng nhóm, rồi tạo nhóm của mình trong mục Lớp & nhóm.'
          : 'Chờ trưởng nhóm thêm bạn vào nhóm bằng mã sinh viên. Khi được thêm, dữ liệu nhóm sẽ hiện ngay tại đây.'}
      </p>
    </div>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
      <p className="font-display text-base font-semibold text-slate-900">{title}</p>
      {hint && <p className="mx-auto max-w-md text-sm leading-relaxed text-slate-500">{hint}</p>}
    </div>
  );
}
