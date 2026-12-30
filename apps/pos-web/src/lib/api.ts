/// <reference types="vite/client" />

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:4000/api/v1';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

function readCookie(name: string): string | null {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|; )${escaped}=([^;]*)`).exec(document.cookie);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

function resolveDevWorkspaceHeaders(): {
  demoEdition: string | null;
  clientSubdomain: string | null;
  workspaceProfile: string | null;
} {
  if (typeof window === 'undefined') {
    return { demoEdition: null, clientSubdomain: null, workspaceProfile: null };
  }
  const host = window.location.hostname;
  if (host !== 'localhost' && host !== '127.0.0.1') {
    return { demoEdition: null, clientSubdomain: null, workspaceProfile: null };
  }
  const params = new URLSearchParams(window.location.search);
  const urlClient = params.get('client')?.toLowerCase().trim();
  const urlEdition = params.get('edition')?.toLowerCase().trim();
  const urlProfile = params.get('profile')?.toLowerCase().trim();

  if (urlClient && /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/.test(urlClient)) {
    window.sessionStorage.setItem('nexora_client_subdomain', urlClient);
    window.sessionStorage.removeItem('nexora_demo_edition');
    window.sessionStorage.removeItem('nexora_workspace_profile');
    return { demoEdition: null, clientSubdomain: urlClient, workspaceProfile: null };
  }
  if (urlEdition && /^[a-z-]+$/.test(urlEdition)) {
    window.sessionStorage.setItem('nexora_demo_edition', urlEdition);
    window.sessionStorage.removeItem('nexora_client_subdomain');
    if (urlProfile === 'base') {
      window.sessionStorage.setItem('nexora_workspace_profile', 'base');
    } else {
      window.sessionStorage.removeItem('nexora_workspace_profile');
    }
    return {
      demoEdition: urlEdition,
      clientSubdomain: null,
      workspaceProfile: urlProfile === 'base' ? 'base' : null,
    };
  }
  const storedClient = window.sessionStorage.getItem('nexora_client_subdomain');
  if (storedClient) {
    return { demoEdition: null, clientSubdomain: storedClient, workspaceProfile: null };
  }
  return {
    demoEdition: window.sessionStorage.getItem('nexora_demo_edition'),
    clientSubdomain: null,
    workspaceProfile: window.sessionStorage.getItem('nexora_workspace_profile'),
  };
}

let activeAdminLaunchPromise: Promise<void> | null = null;

/**
 * Exchanges a single-use ?launchToken= from Super Admin for a real tenant session cookie
 * exactly once (safe under React StrictMode double-mount in development).
 */
export function consumeAdminLaunchOnce(): Promise<void> | null {
  if (typeof window === 'undefined') return null;
  if (activeAdminLaunchPromise) return activeAdminLaunchPromise;
  const url = new URL(window.location.href);
  const token = url.searchParams.get('launchToken')?.trim() ?? null;
  if (!token) return null;
  // Save edition & profile into sessionStorage BEFORE cleaning launchToken from URL
  resolveDevWorkspaceHeaders();
  url.searchParams.delete('launchToken');
  window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`);
  activeAdminLaunchPromise = apiFetch('/auth/admin-launch', {
    method: 'POST',
    body: JSON.stringify({ launchToken: token }),
  })
    .then(() => undefined)
    .catch(() => undefined);
  return activeAdminLaunchPromise;
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase();
  const headers = new Headers(init.headers);
  const { demoEdition, clientSubdomain, workspaceProfile } = resolveDevWorkspaceHeaders();
  if (clientSubdomain) {
    headers.set('X-Nexora-Client-Subdomain', clientSubdomain);
  } else if (demoEdition) {
    headers.set('X-Nexora-Demo-Edition', demoEdition);
    if (workspaceProfile) {
      headers.set('X-Nexora-Workspace-Profile', workspaceProfile);
    }
  }
  if (!headers.has('Content-Type') && init.body && typeof init.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    const csrf = readCookie('nexora_csrf');
    if (csrf) {
      headers.set('X-CSRF-Token', csrf);
    }
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      method,
      headers,
      credentials: 'include',
    });
  } catch {
    throw new ApiError(
      0,
      'NETWORK_UNREACHABLE',
      'Unable to reach the Nexora Cloud server. Check your internet connection — no transaction has been recorded.',
    );
  }

  if (!response.ok) {
    let errCode = `HTTP_${response.status}`;
    let errMsg = `Request failed with status ${response.status}`;
    try {
      const payload = (await response.json()) as {
        code?: string;
        message?: string;
        issues?: Array<{ path: string; message: string }>;
      };
      if (payload.code) errCode = payload.code;
      if (payload.issues && payload.issues.length > 0) {
        errMsg = payload.issues
          .map((i) => (i.path ? `${i.path}: ${i.message}` : i.message))
          .join(' • ');
      } else if (payload.message) {
        errMsg = payload.message;
      }
    } catch {
      // keep default error text
    }
    throw new ApiError(response.status, errCode, errMsg);
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    return (await response.json()) as T;
  }
  return (await response.text()) as unknown as T;
}

export function generateIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}-${rand}`;
}

export function getWsBaseUrl(): string {
  return import.meta.env.VITE_WS_BASE_URL ?? 'http://localhost:4000';
}
