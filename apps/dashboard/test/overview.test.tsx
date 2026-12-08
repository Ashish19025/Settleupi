import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { makePayment, mockApi, renderApp, signIn, STATS } from './helpers';

describe('overview', () => {
  it('shows KPIs, chart and the payments needing attention', async () => {
    signIn();
    mockApi({
      'GET /stats': () => ({ body: STATS }),
      'GET /payments': (req) =>
        req.query.get('status') === 'submitted'
          ? { body: { items: [makePayment()], nextCursor: null } }
          : undefined,
      'GET /health': () => ({ body: { ok: true } }),
    });
    renderApp('/');
    expect(await screen.findByText('₹12,500')).toBeTruthy(); // approved total
    expect(screen.getByText('Awaiting verification')).toBeTruthy();
    expect(screen.getByText('₹499.50 to confirm')).toBeTruthy();
    expect(screen.getByText('₹999')).toBeTruthy(); // today
    expect(screen.getByRole('img', { name: /per day, ₹2,499 in total/ })).toBeTruthy();
    expect(await screen.findByText('Ravi Kumar')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Ravi Kumar/ }).getAttribute('href')).toBe(
      '/payments?open=pay_1',
    );
  });

  it('shows an error banner with retry when stats fail', async () => {
    signIn();
    mockApi({
      'GET /stats': () => ({
        status: 500,
        body: { error: { code: 'INTERNAL_ERROR', message: 'db down' } },
      }),
      'GET /payments': () => ({ body: { items: [], nextCursor: null } }),
    });
    renderApp('/');
    expect((await screen.findAllByRole('alert'))[0]!.textContent).toMatch(/db down/);
    expect(screen.getAllByRole('button', { name: 'Retry' }).length).toBeGreaterThan(0);
  });
});
