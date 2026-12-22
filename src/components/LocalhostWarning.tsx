// Cảnh báo khi mở qua localhost: QR/link mời không dùng được trên điện thoại.
export function LocalhostWarning({ action }: { action: 'nhập' | 'dùng' }) {
  if (!['localhost', '127.0.0.1'].includes(window.location.hostname)) return null;
  return (
    <p className="text-xs text-red-700">
      Đang mở qua localhost - điện thoại cần truy cập bằng địa chỉ IP mạng LAN hoặc {action} mã mời bên trên.
    </p>
  );
}
