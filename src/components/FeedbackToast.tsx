import { useEffect } from 'react';
import { X } from 'lucide-react';

export interface Feedback {
  type: 'ok' | 'err';
  text: string;
}

// Thông báo kết quả thao tác: tự tắt sau 3 giây, có nút đóng ngay.
// Dùng chung cho mọi màn hình để không còn thông báo nằm im mãi.
export function FeedbackToast({
  feedback,
  onClose,
}: {
  feedback?: Feedback | null;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(onClose, 3000);
    return () => window.clearTimeout(timer);
    // onClose thay đổi mỗi lần render; chỉ hẹn giờ lại khi nội dung đổi.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feedback?.type, feedback?.text]);

  if (!feedback) return null;
  return (
    <div
      role={feedback.type === 'err' ? 'alert' : 'status'}
      className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
        feedback.type === 'ok'
          ? 'border-slate-300 bg-white text-slate-900'
          : 'border-red-200 bg-red-50 text-red-700'
      }`}
    >
      <span>{feedback.text}</span>
      <button
        type="button"
        onClick={onClose}
        aria-label="Đóng thông báo"
        className="shrink-0 rounded p-0.5 opacity-70 transition-opacity hover:opacity-100"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
