// In-memory Bearer token store (never written to localStorage or sessionStorage)
let memoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export async function apiRequest<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers);
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }
  if (
    options.body &&
    typeof options.body === 'string' &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...options, headers });
  const contentType = res.headers.get('content-type') || '';

  if (!res.ok) {
    let errorMsg = `Permintaan gagal (${res.status})`;
    if (contentType.includes('application/json')) {
      try {
        const data = (await res.json()) as { error?: string };
        if (data.error) errorMsg = data.error;
      } catch {
        // ignore JSON parse failure
      }
    }
    throw new Error(errorMsg);
  }

  if (contentType.includes('application/json')) {
    return (await res.json()) as T;
  }
  return (await res.text()) as unknown as T;
}

export async function fetchDocumentBlob(
  letterType: 'incoming' | 'outgoing',
  id: number,
  download = false
): Promise<{ blob: Blob; contentType: string; fileName: string }> {
  const headers = new Headers();
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }
  const url = `/api/files/documents/${letterType}/${id}${download ? '?download=1' : ''}`;
  const res = await fetch(url, { headers });
  if (!res.ok) {
    let msg = 'Gagal mengambil dokumen.';
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) msg = data.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  const blob = await res.blob();
  const contentType = res.headers.get('content-type') || blob.type || 'application/octet-stream';
  const disp = res.headers.get('content-disposition') || '';
  const match = disp.match(/filename="([^"]+)"/i);
  const fileName = match?.[1] || `dokumen-${letterType}-${id}`;
  return { blob, contentType, fileName };
}

export async function triggerDocumentDownload(
  letterType: 'incoming' | 'outgoing',
  id: number,
  fallbackName?: string | null
): Promise<void> {
  const { blob, fileName } = await fetchDocumentBlob(letterType, id, true);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fallbackName || fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
