import { useEffect, useState } from 'react';

interface AvatarProps {
  name: string;
  src?: string | null;
  size?: 'sm' | 'md' | 'lg';
}

export function Avatar({ name, src, size = 'md' }: AvatarProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const initials = (name || '?')
    .trim()
    .split(/\s+/)
    .slice(-2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  const sizeCls =
    size === 'sm'
      ? 'w-7 h-7 text-[11px]'
      : size === 'lg'
        ? 'w-14 h-14 text-lg'
        : 'w-9 h-9 text-xs';

  if (src && !failed) {
    return (
      <img
        src={src}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${sizeCls} rounded-full object-cover border border-slate-200 shrink-0 bg-slate-100`}
      />
    );
  }

  return (
    <div
      role="img"
      aria-label={name}
      className={`${sizeCls} rounded-full bg-red-50 text-red-700 border border-red-200 font-semibold flex items-center justify-center shrink-0 select-none`}
    >
      {initials}
    </div>
  );
}
