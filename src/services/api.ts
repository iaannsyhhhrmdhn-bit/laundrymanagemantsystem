const TRANSIENT_STATUS_CODES = new Set([502, 503, 504]);

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface ApiFetchOptions extends RequestInit {
  silentAuthError?: boolean;
}

export async function apiFetch<T>(
  url: string,
  token: string | null,
  options: ApiFetchOptions = {}
): Promise<T> {
  const { silentAuthError = false, ...fetchOptions } = options;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(fetchOptions.headers as Record<string, string> | undefined),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const method = (options.method || 'GET').toUpperCase();
  const maxAttempts = method === 'GET' ? 2 : 1;

  let res: Response | null = null;
  let lastNetworkError: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      res = await fetch(url, {
        ...fetchOptions,
        headers,
      });
      if (attempt < maxAttempts && TRANSIENT_STATUS_CODES.has(res.status)) {
        await wait(700);
        continue;
      }
      break;
    } catch (err) {
      lastNetworkError = err;
      if (attempt < maxAttempts) {
        await wait(700);
        continue;
      }
    }
  }

  if (!res) {
    if (lastNetworkError instanceof Error && lastNetworkError.name === 'AbortError') {
      throw new Error('Permintaan dibatalkan atau waktu tunggu habis. Silakan coba lagi.');
    }
    throw new Error('Tidak dapat terhubung ke server. Periksa koneksi internet Anda lalu coba lagi.');
  }

  const contentType = res.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const data = isJson ? ((await res.json().catch(() => ({}))) as { error?: string }) : {};

  if (!res.ok) {
    const serverMsg = typeof data.error === 'string' && data.error.trim() ? data.error : '';
    if (res.status === 401 && token && !silentAuthError && typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('laundry:unauthorized', {
          detail: serverMsg || 'Sesi perlu diperbarui. Silakan masuk kembali.',
        })
      );
    }
    if (serverMsg) {
      throw new Error(serverMsg);
    }
    if (res.status === 404) {
      throw new Error(
        'Server API tidak ditemukan (HTTP 404). Pastikan backend /api sudah ikut ter-deploy dan lakukan Redeploy.'
      );
    }
    if (TRANSIENT_STATUS_CODES.has(res.status)) {
      throw new Error(
        `Server sedang memulai ulang (HTTP ${res.status}). Silakan tunggu sebentar lalu coba lagi.`
      );
    }
    throw new Error(
      `Terjadi kesalahan pada server (HTTP ${res.status}). Silakan coba lagi atau periksa log server.`
    );
  }

  if (!isJson) {
    throw new Error(
      'Server mengembalikan respons tidak valid (bukan data API). Pastikan file vercel.json dan folder api/ sudah ter-deploy.'
    );
  }

  return data as T;
}
