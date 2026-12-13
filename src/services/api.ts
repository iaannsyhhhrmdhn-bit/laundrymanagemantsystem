const TRANSIENT_STATUS_CODES = new Set([502, 503, 504]);
const SYNC_STORAGE_KEY = 'laundry_db_sync_v2';

interface SyncSnapshot {
  rev: number;
  payload: string;
  sig: string;
}

let memorySnapshot: SyncSnapshot | null = null;
let inFlightRestore: Promise<boolean> | null = null;

function isValidSnapshot(val: unknown): val is SyncSnapshot {
  if (!val || typeof val !== 'object') return false;
  const s = val as Partial<SyncSnapshot>;
  return (
    typeof s.rev === 'number' &&
    Number.isInteger(s.rev) &&
    s.rev > 0 &&
    typeof s.payload === 'string' &&
    s.payload.length > 0 &&
    typeof s.sig === 'string' &&
    s.sig.length > 0
  );
}

function getSavedSyncSnapshot(): SyncSnapshot | null {
  if (memorySnapshot) return memorySnapshot;
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SYNC_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (isValidSnapshot(parsed)) {
      memorySnapshot = parsed;
      return parsed;
    }
    window.localStorage.removeItem(SYNC_STORAGE_KEY);
  } catch {
    // Ignore storage read failures
  }
  return null;
}

function saveSyncSnapshot(snapshot: SyncSnapshot): void {
  const existing = getSavedSyncSnapshot();
  if (existing && existing.rev > snapshot.rev) {
    return;
  }
  memorySnapshot = snapshot;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SYNC_STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      // Keep in memory if localStorage quota is full or blocked
    }
  }
}

function clearSavedSyncSnapshot(): void {
  memorySnapshot = null;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(SYNC_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }
}

async function restoreServerSnapshot(snapshot: SyncSnapshot): Promise<boolean> {
  if (inFlightRestore) {
    return inFlightRestore;
  }

  inFlightRestore = (async () => {
    try {
      const res = await fetch('/api/sync/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(snapshot),
      });
      if (res.ok) {
        return true;
      }
      if (res.status === 400) {
        clearSavedSyncSnapshot();
      }
      return false;
    } catch {
      return false;
    } finally {
      inFlightRestore = null;
    }
  })();

  return inFlightRestore;
}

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

  const method = (options.method || 'GET').toUpperCase();
  const maxAttempts = method === 'GET' ? 2 : 1;

  let res: Response | null = null;
  let lastNetworkError: unknown = null;
  let syncRetried = false;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(fetchOptions.headers as Record<string, string> | undefined),
    };

    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const savedSnapshot = getSavedSyncSnapshot();
    if (savedSnapshot) {
      headers['X-Db-Rev'] = String(savedSnapshot.rev);
      headers['X-Db-Tag'] = savedSnapshot.sig.slice(0, 16);
    }

    try {
      res = await fetch(url, {
        ...fetchOptions,
        headers,
      });

      if (res.status === 409 && !syncRetried && savedSnapshot) {
        const peek = (await res
          .clone()
          .json()
          .catch(() => ({}))) as { code?: string };
        if (peek.code === 'DB_SYNC_REQUIRED') {
          syncRetried = true;
          await restoreServerSnapshot(savedSnapshot);
          attempt -= 1;
          continue;
        }
      }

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
  const data = isJson
    ? ((await res.json().catch(() => ({}))) as Record<string, unknown> & { error?: string })
    : {};

  if (isJson && isValidSnapshot(data.__sync)) {
    saveSyncSnapshot(data.__sync);
    delete data.__sync;
  }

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
