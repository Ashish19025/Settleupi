import { describe, expect, it, vi } from 'vitest';
import { SettleUpiError, createUpiClient, qrMatrix, qrPath, qrSvg } from '../src';

describe('QR', () => {
  const uri = 'upi://pay?pa=shop%40okaxis&pn=Asha&am=499.00&cu=INR';

  it('builds a square matrix', () => {
    const m = qrMatrix(uri);
    expect(m.size).toBeGreaterThanOrEqual(21);
    expect(m.cells).toHaveLength(m.size);
    for (const row of m.cells) expect(row).toHaveLength(m.size);
    // Finder pattern: top-left 7x7 has a dark border.
    expect(m.cells[0]?.slice(0, 7).every(Boolean)).toBe(true);
  });

  it('is deterministic', () => {
    expect(qrSvg(uri)).toBe(qrSvg(uri));
  });

  it('renders an accessible, escaped SVG', () => {
    const svg = qrSvg(uri, { size: 200, title: 'Pay <Asha> & co', foreground: '#111' });
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"')).toBe(
      true,
    );
    expect(svg).toContain('aria-label="Pay &lt;Asha&gt; &amp; co"');
    expect(svg).toContain('fill="#111"');
    expect(svg).not.toContain('<Asha>');
  });

  it('merges runs of dark modules into one rectangle', () => {
    expect(
      qrPath(
        {
          size: 3,
          cells: [
            [true, true, false],
            [false, false, false],
            [true, false, true],
          ],
        },
        0,
      ),
    ).toBe('M0 0h2v1h-2zM0 2h1v1h-1zM2 2h1v1h-1z');
  });

  it('refuses empty input', () => {
    expect(() => qrMatrix('')).toThrow(SettleUpiError);
  });
});

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('createUpiClient', () => {
  it('sends the bearer token only on merchant routes', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, { items: [], nextCursor: null }));
    const client = createUpiClient({
      baseUrl: 'https://x.test/api/',
      fetch: fetchMock,
      getToken: () => 'tok',
    });

    await client.listPayments({ status: 'submitted', q: 'asha', limit: 10 });
    await client.getPublicPayment('abc');

    const [merchantUrl, merchantInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(merchantUrl).toBe('https://x.test/api/payments?status=submitted&q=asha&limit=10');
    expect((merchantInit.headers as Record<string, string>).Authorization).toBe('Bearer tok');

    const [publicUrl, publicInit] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect(publicUrl).toBe('https://x.test/api/public/payments/abc');
    expect((publicInit.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it('turns error JSON back into a SettleUpiError with the same code', async () => {
    const client = createUpiClient({
      baseUrl: 'https://x.test',
      fetch: async () =>
        jsonResponse(409, { error: { code: 'UTR_ALREADY_USED', message: 'Used.' } }),
    });
    await expect(client.submitUtr('abc', { utr: '412345678901' })).rejects.toMatchObject({
      code: 'UTR_ALREADY_USED',
      status: 409,
      message: 'Used.',
    });
  });

  it('maps non-JSON failures by status and network errors to NETWORK_ERROR', async () => {
    const html = createUpiClient({
      baseUrl: 'https://x.test',
      fetch: async () => new Response('<html>', { status: 401 }),
    });
    await expect(html.getStats()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

    const down = createUpiClient({
      baseUrl: 'https://x.test',
      fetch: async () => {
        throw new TypeError('fetch failed');
      },
    });
    await expect(down.getStats()).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
  });

  it('times out slow requests', async () => {
    const client = createUpiClient({
      baseUrl: 'https://x.test',
      timeoutMs: 10,
      fetch: (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' })),
          );
        }),
    });
    await expect(client.getStats()).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      message: /too long/,
    });
  });

  it('encodes path segments and builds the QR URL', () => {
    const client = createUpiClient({ baseUrl: 'https://x.test/upi', fetch: vi.fn() });
    expect(client.qrSvgUrl('a/b')).toBe('https://x.test/upi/public/payments/a%2Fb/qr.svg');
  });
});
