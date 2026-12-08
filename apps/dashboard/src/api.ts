import { createUpiClient, isSettleUpiErrorCode, SettleUpiError } from '@settleupi/core';

/** nginx (Docker) and the Vite dev server both forward /api/* to the API with the prefix removed. */
export const API_BASE = '/api';

const TOKEN_KEY = 'settleupi.token';
const EXPIRES_KEY = 'settleupi.tokenExpiresAt';

/** Shape assumed for POST /auth/login. */
export interface LoginResponse {
  token: string;
  expiresAt: string;
}

/** Shape assumed for GET/PUT /settings. */
export interface Settings {
  payeeVpa: string;
  payeeName: string;
  merchantCode?: string | null;
  defaultExpiryMinutes: number;
}

export function getStoredToken(): string | null {
  try {
    const token = sessionStorage.getItem(TOKEN_KEY);
    const expires = sessionStorage.getItem(EXPIRES_KEY);
    if (token && expires && Date.parse(expires) <= Date.now()) {
      clearSession();
      return null;
    }
    return token;
  } catch {
    return null;
  }
}

export function storeSession(login: LoginResponse): void {
  sessionStorage.setItem(TOKEN_KEY, login.token);
  sessionStorage.setItem(EXPIRES_KEY, login.expiresAt);
}

export function clearSession(): void {
  try {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(EXPIRES_KEY);
  } catch {
    // sessionStorage can be unavailable (privacy modes); nothing to clear then.
  }
}

const unauthorizedListeners = new Set<() => void>();

/** Called when the server rejects our token. AuthProvider uses it to send you to /login. */
export function onUnauthorized(listener: () => void): () => void {
  unauthorizedListeners.add(listener);
  return () => unauthorizedListeners.delete(listener);
}

/** `fetch` that turns any 401 on an authenticated request into a logout. */
async function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  // Looked up at call time so tests (and polyfills) can replace the global.
  const response = await fetch(input, init);
  if (response.status === 401 && !input.endsWith('/auth/login') && getStoredToken()) {
    clearSession();
    unauthorizedListeners.forEach((listener) => listener());
  }
  return response;
}

/** Merchant + payer routes, typed. All HTTP for payments goes through this. */
export const client = createUpiClient({
  baseUrl: API_BASE,
  getToken: getStoredToken,
  fetch: apiFetch,
});

async function requestJson<T>(
  method: string,
  path: string,
  body?: unknown,
  auth = true,
): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = auth ? getStoredToken() : null;
  if (token) headers.Authorization = `Bearer ${token}`;

  let response: Response;
  try {
    response = await apiFetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new SettleUpiError('NETWORK_ERROR', 'Could not reach the server.');
  }
  const text = await response.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!response.ok) {
    const err = (json as { error?: { code?: unknown; message?: unknown } } | null)?.error;
    if (err && isSettleUpiErrorCode(err.code)) {
      throw new SettleUpiError(err.code, String(err.message ?? 'Request failed.'));
    }
    throw new SettleUpiError(
      response.status === 401 ? 'UNAUTHORIZED' : 'INTERNAL_ERROR',
      `Request failed with status ${response.status}.`,
    );
  }
  return json as T;
}

export const api = {
  login: (password: string) =>
    requestJson<LoginResponse>('POST', '/auth/login', { password }, false),
  me: () => requestJson<unknown>('GET', '/auth/me'),
  getSettings: () => requestJson<Settings>('GET', '/settings'),
  saveSettings: (settings: Settings) => requestJson<Settings>('PUT', '/settings', settings),
  health: () => requestJson<unknown>('GET', '/health', undefined, false),
};

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Something went wrong.';
}
