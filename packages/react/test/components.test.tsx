import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SettleUpiError, qrMatrix } from '@settleupi/core';
import { PaymentStatusBadge, UpiPayButton, UpiQrCode, UtrForm } from '../src';

const URI = 'upi://pay?pa=asha%40okaxis&pn=Asha&am=10.00&cu=INR';

describe('PaymentStatusBadge', () => {
  it.each([
    ['created', 'Awaiting payment'],
    ['submitted', 'Payment to verify'],
    ['approved', 'Paid'],
    ['rejected', 'Rejected'],
    ['cancelled', 'Cancelled'],
    ['expired', 'Expired'],
  ] as const)('labels %s as "%s"', (status, label) => {
    render(<PaymentStatusBadge status={status} />);
    expect(screen.getByText(label).className).toContain(`stl-badge--${status}`);
  });
});

describe('UpiQrCode', () => {
  it('renders an accessible svg with a path sized to the QR', () => {
    const { container } = render(<UpiQrCode value={URI} size={180} title="Pay Asha" />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('width')).toBe('180');
    expect(screen.getByRole('img', { name: 'Pay Asha' })).toBe(svg);
    const box = qrMatrix(URI).size + 8;
    expect(svg.getAttribute('viewBox')).toBe(`0 0 ${box} ${box}`);
    expect(svg.querySelector('path')!.getAttribute('d')!.length).toBeGreaterThan(100);
  });

  it('applies colours and className', () => {
    const { container } = render(
      <UpiQrCode value={URI} foreground="#111" background="#eee" className="mine" />,
    );
    expect(container.querySelector('path')!.getAttribute('fill')).toBe('#111');
    expect(container.querySelector('rect')!.getAttribute('fill')).toBe('#eee');
    expect(container.querySelector('svg')!.getAttribute('class')).toContain('mine');
  });
});

describe('UpiPayButton', () => {
  it('links to the plain upi:// uri by default', () => {
    render(<UpiPayButton uri={URI} />);
    const link = screen.getByRole('link', { name: 'Pay with UPI app' });
    expect(link.getAttribute('href')).toBe(URI);
  });

  it.each([
    ['gpay', 'tez://upi/pay?', 'Pay with Google Pay'],
    ['phonepe', 'phonepe://pay?', 'Pay with PhonePe'],
    ['paytm', 'paytmmp://pay?', 'Pay with Paytm'],
  ] as const)('opens %s directly', (app, prefix, name) => {
    render(<UpiPayButton uri={URI} app={app} />);
    expect(screen.getByRole('link', { name }).getAttribute('href')).toBe(
      `${prefix}${URI.split('?')[1]}`,
    );
  });

  it('accepts custom children', () => {
    render(<UpiPayButton uri={URI}>Pay now</UpiPayButton>);
    expect(screen.getByRole('link', { name: 'Pay now' })).toBeTruthy();
  });
});

describe('UtrForm', () => {
  const utrInput = () => screen.getByLabelText(/UTR \/ UPI Ref No/i) as HTMLInputElement;

  it('shows the hint where to find the UTR', () => {
    render(<UtrForm onSubmit={async () => {}} />);
    expect(
      screen.getByText(
        "Find the 12-digit UTR / UPI Ref No. in your UPI app's transaction details.",
      ),
    ).toBeTruthy();
  });

  it('strips spaces and dashes from pasted values and submits the clean UTR', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<UtrForm onSubmit={onSubmit} />);
    fireEvent.change(utrInput(), { target: { value: '4123-4567 8901' } });
    expect(utrInput().value).toBe('412345678901');
    fireEvent.change(screen.getByLabelText(/Your name/), { target: { value: '  Ravi ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit UTR' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('412345678901', 'Ravi'));
  });

  it('omits the payer name when blank', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<UtrForm onSubmit={onSubmit} />);
    fireEvent.change(utrInput(), { target: { value: '412345678901' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit UTR' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('412345678901', undefined));
  });

  it.each([
    ['', /Enter the 12-digit UTR/],
    ['1234', /exactly 12 digits \(you entered 4\)/],
    ['41234567890a', /digits only/],
    ['111111111111', /does not look like a real UTR/],
  ])('rejects "%s" inline without calling onSubmit', (value, message) => {
    const onSubmit = vi.fn();
    render(<UtrForm onSubmit={onSubmit} />);
    fireEvent.change(utrInput(), { target: { value } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit UTR' }));
    expect(screen.getByRole('alert').textContent).toMatch(message);
    expect(utrInput().getAttribute('aria-invalid')).toBe('true');
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('shows a submitting state and blocks double submits', async () => {
    let resolve!: () => void;
    const onSubmit = vi.fn(() => new Promise<void>((r) => (resolve = r)));
    render(<UtrForm onSubmit={onSubmit} />);
    fireEvent.change(utrInput(), { target: { value: '412345678901' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit UTR' }));
    const busy = await screen.findByRole('button', { name: 'Submitting…' });
    expect((busy as HTMLButtonElement).disabled).toBe(true);
    resolve();
    await screen.findByRole('button', { name: 'Submit UTR' });
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('turns UTR_ALREADY_USED into friendly text', async () => {
    const onSubmit = vi.fn().mockRejectedValue(new SettleUpiError('UTR_ALREADY_USED', 'dup'));
    render(<UtrForm onSubmit={onSubmit} />);
    fireEvent.change(utrInput(), { target: { value: '412345678901' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit UTR' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/already been used/);
  });

  it('shows other server messages and unknown errors', async () => {
    const onSubmit = vi
      .fn()
      .mockRejectedValueOnce(new SettleUpiError('PAYMENT_EXPIRED', 'x'))
      .mockRejectedValueOnce(new Error('boom'));
    render(<UtrForm onSubmit={onSubmit} />);
    fireEvent.change(utrInput(), { target: { value: '412345678901' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit UTR' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/expired/);
    fireEvent.click(screen.getByRole('button', { name: 'Submit UTR' }));
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toMatch(/Something went wrong/),
    );
  });

  it('disables everything when disabled', () => {
    render(<UtrForm onSubmit={async () => {}} disabled />);
    expect(utrInput().disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Submit UTR' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });
});
