import { FileArchive, FileSpreadsheet, FileText, Image as ImageIcon, Presentation } from 'lucide-react';

function fileKind(filename: string, extInput?: string) {
  const ext = (extInput || filename.split('.').pop() || '').toLowerCase().replace(/^\./, '');
  if (ext === 'pdf') return { label: 'PDF', className: 'bg-red-600 text-white border border-red-600' };
  if (['doc', 'docx', 'odt', 'rtf'].includes(ext)) return { label: 'Word', className: 'bg-white text-slate-800 border border-slate-300' };
  if (['ppt', 'pptx', 'odp'].includes(ext)) return { label: 'PowerPoint', className: 'bg-white text-slate-800 border border-slate-300' };
  if (['xls', 'xlsx', 'csv', 'ods'].includes(ext)) return { label: 'Excel', className: 'bg-white text-slate-800 border border-slate-300' };
  if (['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'psd', 'ai'].includes(ext)) return { label: 'Ảnh', className: 'bg-white text-slate-800 border border-slate-300' };
  if (['zip', 'rar', '7z'].includes(ext)) return { label: 'Nén', className: 'bg-white text-slate-800 border border-slate-300' };
  return { label: ext ? ext.toUpperCase() : 'Tệp', className: 'bg-white text-slate-700 border border-slate-300' };
}

export function FileTypeIcon({ filename, extension, size = 'md' }: { filename: string; extension?: string; size?: 'sm' | 'md' }) {
  const kind = fileKind(filename, extension);
  const Icon =
    kind.label === 'Excel'
      ? FileSpreadsheet
      : kind.label === 'PowerPoint'
        ? Presentation
        : kind.label === 'Ảnh'
          ? ImageIcon
          : kind.label === 'Nén'
            ? FileArchive
            : FileText;
  const pad = size === 'sm' ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]';
  return (
    <span className={`inline-flex items-center gap-1 rounded font-semibold ${pad} ${kind.className}`}>
      <Icon className={size === 'sm' ? 'h-3 w-3 shrink-0' : 'h-3.5 w-3.5 shrink-0'} />
      <span>{kind.label}</span>
    </span>
  );
}
