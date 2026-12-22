let inMemoryToken: string | null = null;

export const AUTH_TOKEN_CHANGED_EVENT = 'datahub:auth-token-changed';

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
  window.dispatchEvent(new CustomEvent(AUTH_TOKEN_CHANGED_EVENT));
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

let refreshPromise: Promise<boolean> | null = null;

// Đổi refresh cookie (httpOnly) lấy access token mới. Token chỉ giữ trong bộ nhớ.
export function refreshSession(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch('/api/auth/refresh', { method: 'POST' });
        if (!res.ok) return false;
        const data = (await res.json()) as { token?: string };
        if (!data.token) return false;
        inMemoryToken = data.token;
        window.dispatchEvent(new CustomEvent(AUTH_TOKEN_CHANGED_EVENT));
        return true;
      } catch {
        return false;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

export async function logoutSession(): Promise<void> {
  try {
    await fetch('/api/auth/logout', { method: 'POST' });
  } catch {
    // Bỏ qua lỗi mạng khi đăng xuất; token trong bộ nhớ vẫn bị xóa.
  }
  inMemoryToken = null;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  retried = false,
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...options,
    headers,
    // Không để trình duyệt cache GET: dữ liệu vừa tạo phải thấy ngay.
    cache: 'no-store',
  });

  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    if (res.status === 401 && !retried && !path.startsWith('/api/auth/')) {
      if (await refreshSession()) {
        return apiRequest<T>(path, options, true);
      }
    }
    const message = typeof data.error === 'string' ? data.error : `Lỗi máy chủ (${res.status})`;
    throw new Error(message);
  }

  return data as T;
}

export function uploadFilesWithProgress(
  formData: FormData,
  onProgress: (percent: number) => void,
): Promise<{
  uploaded: Array<{
    assetId: number;
    versionId: number;
    versionNumber: number;
    logicalName: string;
    originalFilename: string;
    fileSize: number;
    sha256Hash: string;
  }>;
}> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/files/upload');
    if (inMemoryToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${inMemoryToken}`);
    }

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        onProgress(Math.min(99, Math.round((evt.loaded / evt.total) * 100)));
      }
    };

    xhr.onload = () => {
      onProgress(100);
      try {
        const parsed = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(parsed);
        } else {
          reject(new Error(parsed.error || `Tải lên thất bại (${xhr.status})`));
        }
      } catch {
        reject(new Error(`Phản hồi không hợp lệ từ máy chủ (${xhr.status})`));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Lỗi kết nối mạng khi tải tệp lên máy chủ.'));
    };

    xhr.send(formData);
  });
}

export async function downloadVersionFile(versionId: number, fallbackFilename: string): Promise<void> {
  const headers = new Headers();
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  const res = await fetch(`/api/versions/${versionId}/download`, { headers });
  if (!res.ok) {
    let errMsg = 'Không thể tải tệp xuống.';
    try {
      const json = (await res.json()) as { error?: string };
      if (json.error) errMsg = json.error;
    } catch {
      // ignore
    }
    throw new Error(errMsg);
  }

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fallbackFilename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadApiFile(path: string, fallbackFilename: string): Promise<void> {
  const headers = new Headers();
  if (inMemoryToken) headers.set('Authorization', `Bearer ${inMemoryToken}`);
  let res = await fetch(path, { headers });
  if (res.status === 401 && (await refreshSession())) {
    const retryHeaders = new Headers();
    if (inMemoryToken) retryHeaders.set('Authorization', `Bearer ${inMemoryToken}`);
    res = await fetch(path, { headers: retryHeaders });
  }
  if (!res.ok) {
    let message = `Không tải được tệp (${res.status})`;
    try {
      const json = (await res.json()) as { error?: string };
      if (json.error) message = json.error;
    } catch { /* giữ thông báo mặc định */ }
    throw new Error(message);
  }
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="([^"]+)"/);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = match?.[1] || fallbackFilename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
