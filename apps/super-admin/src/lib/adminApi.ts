/// <reference types="vite/client" />

export const API_BASE = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:4000/api/v1';

function readCookie(name: string): string | null {
  const match = new RegExp(`(?:^|; )${name}=([^;]*)`).exec(document.cookie);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

export async function adminFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase();
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && typeof init.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    const csrf = readCookie('nexora_csrf');
    if (csrf) headers.set('X-CSRF-Token', csrf);
  }
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    method,
    headers,
    credentials: 'include',
  });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as {
        message?: string;
        issues?: Array<{ path: string; message: string }>;
      };
      if (body.issues && body.issues.length > 0) {
        msg = body.issues
          .map((i) => (i.path ? `${i.path}: ${i.message}` : i.message))
          .join(' • ');
      } else if (body.message) {
        msg = body.message;
      }
    } catch {
      // ignore non-JSON error bodies
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}
