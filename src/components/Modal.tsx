import { useEffect, useRef, type ReactNode } from 'react';

interface ModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  busy?: boolean;
  size?: 'md' | 'full';
  footer?: ReactNode;
  children: ReactNode;
}

export function Modal({
  open,
  title,
  onClose,
  busy = false,
  size = 'full',
  footer,
  children,
}: ModalProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    triggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const frame = window.requestAnimationFrame(() => {
      const target = panelRef.current?.querySelector<HTMLElement>(
        'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])',
      );
      (target || panelRef.current)?.focus();
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
      triggerRef.current?.focus();
    };
  }, [open, busy, onClose]);

  if (!open) return null;

  const wrapperCls =
    size === 'md'
      ? 'fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4'
      : 'fixed inset-0 z-50 bg-slate-900/50 p-3 sm:p-6 lg:p-[50px]';
  const boxCls =
    size === 'md'
      ? 'flex w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl'
      : 'flex h-full w-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl';

  return (
    <div
      className={wrapperCls}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div ref={panelRef} tabIndex={-1} className={`${boxCls} focus:outline-none`}>
        <div className="modal-header">
          <h2 className="font-display text-base font-semibold text-slate-900 truncate">{title}</h2>
          <button type="button" disabled={busy} onClick={onClose} className="btn-neutral btn-sm">
            Đóng
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto px-5 py-5 sm:px-8 sm:py-6">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
}
