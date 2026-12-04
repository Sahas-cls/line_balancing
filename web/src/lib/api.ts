/** Thin fetch wrapper for the Express API. Errors arrive as { error: { code, message, fields?, details? } }. */

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code: string,
    public readonly fields: Record<string, string> = {},
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    // A Blob (an uploaded file) is sent as raw bytes; anything else as JSON.
    const isFile = body instanceof Blob;
    res = await fetch(`/api${url}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': isFile ? 'application/octet-stream' : 'application/json' },
      body: body === undefined ? undefined : isFile ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check that the API is running.', 'NETWORK');
  }

  const raw = await res.text();
  let json: unknown = null;
  try {
    json = raw ? JSON.parse(raw) : null;
  } catch {
    // Non-JSON body: usually the Vite proxy saying the API is down.
  }

  if (!res.ok) {
    const e = (json as { error?: { message?: string; code?: string; fields?: Record<string, string>; details?: unknown } })?.error;
    const message = e?.message ?? (res.status >= 500 ? 'The API is not responding. Check that it is running.' : `Request failed (${res.status})`);
    throw new ApiError(res.status, message, e?.code ?? 'ERROR', e?.fields ?? {}, e?.details);
  }
  return json as T;
}

export const api = {
  get: <T>(url: string) => request<T>('GET', url),
  post: <T>(url: string, body?: unknown) => request<T>('POST', url, body ?? {}),
  put: <T>(url: string, body: unknown) => request<T>('PUT', url, body),
  patch: <T>(url: string, body: unknown) => request<T>('PATCH', url, body),
  del: <T>(url: string) => request<T>('DELETE', url),
  /** POST a file as the raw request body. */
  upload: <T>(url: string, file: Blob) => request<T>('POST', url, file),
};

/** Query string from an object, skipping empty values. */
export function qs(params: Record<string, string | number | null | undefined>) {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') s.set(k, String(v));
  const out = s.toString();
  return out ? `?${out}` : '';
}

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
