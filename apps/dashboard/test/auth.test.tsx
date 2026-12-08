import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { getStoredToken } from '../src/api';
import { mockApi, renderApp, signIn, STATS } from './helpers';

describe('auth', () => {
  it('redirects unauthenticated visitors to /login', async () => {
    mockApi({});
    renderApp('/payments');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeTruthy();
  });

  it('shows the SettleUPI brand name on the sign-in page', async () => {
    mockApi({});
    const { container } = renderApp('/login');
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(container.querySelector('.brand__name')?.textContent).toBe('SettleUPI');
  });

  it('logs in with the password, stores the token in sessionStorage and lands on the page you wanted', async () => {
    const api = mockApi({
      'POST /auth/login': (req) =>
        (req.body as { password: string }).password === 'hunter2'
          ? { body: { token: 'tok123', expiresAt: new Date(Date.now() + 3_600_000).toISOString() } }
          : { status: 401, body: { error: { code: 'UNAUTHORIZED', message: 'Wrong password' } } },
      'GET /stats': () => ({ body: STATS }),
      'GET /payments': () => ({ body: { items: [], nextCursor: null } }),
      'GET /health': () => ({ body: { ok: true } }),
    });
    renderApp('/payments');
    fireEvent.change(await screen.findByLabelText('Password'), { target: { value: 'hunter2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { name: 'Payments' })).toBeTruthy();
    expect(getStoredToken()).toBe('tok123');
    expect(sessionStorage.getItem('settleupi.token')).toBe('tok123');
    // Subsequent API calls carry the bearer token.
    // Use the last /payments call: on slow runs the page can start one request before
    // the redirect to /login, and that one correctly has no token.
    const list = api.calls.filter((c) => c.path === '/payments').at(-1);
    expect(list?.headers.Authorization).toBe('Bearer tok123');
  });

  it('shows an error and stays on /login when the password is wrong', async () => {
    mockApi({
      'POST /auth/login': () => ({
        status: 401,
        body: { error: { code: 'UNAUTHORIZED', message: 'Wrong password' } },
      }),
    });
    renderApp('/login');
    fireEvent.change(await screen.findByLabelText('Password'), { target: { value: 'nope' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/not correct/);
    expect(getStoredToken()).toBeNull();
  });

  it('asks for a password before calling the server', async () => {
    const api = mockApi({});
    renderApp('/login');
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Enter your dashboard password/);
    expect(api.calls).toHaveLength(0);
  });

  it('logs out and returns to /login when the API answers 401', async () => {
    signIn();
    mockApi({
      'GET /stats': () => ({
        status: 401,
        body: { error: { code: 'UNAUTHORIZED', message: 'expired' } },
      }),
      'GET /payments': () => ({
        status: 401,
        body: { error: { code: 'UNAUTHORIZED', message: 'expired' } },
      }),
    });
    renderApp('/');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeTruthy();
    expect(getStoredToken()).toBeNull();
  });

  it('signs out from the sidebar', async () => {
    signIn();
    mockApi({
      'GET /stats': () => ({ body: STATS }),
      'GET /payments': () => ({ body: { items: [], nextCursor: null } }),
      'GET /health': () => ({ body: { ok: true } }),
    });
    renderApp('/');
    await screen.findByRole('heading', { name: 'Overview' });
    fireEvent.click(screen.getAllByRole('button', { name: /Sign out/ })[0]!);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Sign in' })).toBeTruthy());
    expect(getStoredToken()).toBeNull();
  });
});
