import { Linking } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { PAYMENT_STATUSES, STATUS_LABELS } from '@settleupi/core';
import {
  PaymentStatusBadge,
  UpiAppPicker,
  UpiPayButton,
  UpiQrCode,
  UtrForm,
  NO_UPI_APP_MESSAGE,
} from '../src';
import { URI, utrUsed } from './helpers';

beforeEach(() => jest.clearAllMocks());
afterEach(() => jest.restoreAllMocks());

describe('UpiQrCode', () => {
  it('renders an accessible svg', async () => {
    await render(<UpiQrCode value={URI} size={150} accessibilityLabel="Scan me" />);
    expect(screen.getByLabelText('Scan me')).toBeTruthy();
  });
});

describe('PaymentStatusBadge', () => {
  it.each(PAYMENT_STATUSES)('shows the label for %s', async (status) => {
    await render(<PaymentStatusBadge status={status} />);
    expect(screen.getByText(STATUS_LABELS[status])).toBeTruthy();
  });
});

describe('UpiPayButton', () => {
  it('opens the generic upi link', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(true);
    await render(<UpiPayButton uri={URI} />);
    await fireEvent.press(screen.getByRole('button'));
    expect(open).toHaveBeenCalledWith(URI);
  });

  it.each([
    ['gpay', 'tez://upi/pay?'],
    ['phonepe', 'phonepe://pay?'],
    ['paytm', 'paytmmp://pay?'],
  ] as const)('opens %s with its own scheme', async (app, prefix) => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(true);
    await render(<UpiPayButton uri={URI} app={app} />);
    await fireEvent.press(screen.getByRole('button'));
    expect(open.mock.lastCall?.[0]).toBe(`${prefix}${URI.split('?')[1]}`);
  });

  it('still tries openURL when canOpenURL lies (Android 11+)', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(false);
    await render(<UpiPayButton uri={URI} />);
    await fireEvent.press(screen.getByRole('button'));
    expect(open).toHaveBeenCalled();
  });

  it('reports a friendly error when nothing can open', async () => {
    jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(false);
    jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('none'));
    const onError = jest.fn();
    await render(<UpiPayButton uri={URI} onError={onError} />);
    await fireEvent.press(screen.getByRole('button'));
    expect(onError).toHaveBeenCalledWith(NO_UPI_APP_MESSAGE);
    expect(screen.getByText(NO_UPI_APP_MESSAGE)).toBeTruthy();
  });
});

describe('UpiAppPicker', () => {
  it('shows the four default buttons', async () => {
    await render(<UpiAppPicker uri={URI} />);
    for (const name of ['Google Pay', 'PhonePe', 'Paytm', 'Other UPI app']) {
      expect(screen.getByText(name)).toBeTruthy();
    }
  });

  it('honours the apps prop', async () => {
    await render(<UpiAppPicker uri={URI} apps={['phonepe']} />);
    expect(screen.queryByText('Paytm')).toBeNull();
    expect(screen.getByText('PhonePe')).toBeTruthy();
  });
});

describe('UtrForm', () => {
  const type = async (text: string) =>
    fireEvent.changeText(screen.getByLabelText('UTR, 12 digits'), text);

  it('rejects an invalid UTR without calling onSubmit', async () => {
    const onSubmit = jest.fn();
    await render(<UtrForm onSubmit={onSubmit} />);
    await type('1234');
    await fireEvent.press(screen.getByLabelText('Submit UTR'));
    expect(screen.getByText(/Enter the 12-digit UTR/)).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('normalizes spaces and dashes and passes the payer name', async () => {
    const onSubmit = jest.fn().mockResolvedValue(undefined);
    await render(<UtrForm onSubmit={onSubmit} />);
    await type('4123-4567 8901');
    await fireEvent.changeText(screen.getByLabelText('Your name (optional)'), ' Asha ');
    await fireEvent.press(screen.getByLabelText('Submit UTR'));
    expect(onSubmit).toHaveBeenCalledWith('412345678901', 'Asha');
  });

  it('shows a friendly message for UTR_ALREADY_USED', async () => {
    const onSubmit = jest.fn().mockRejectedValue(utrUsed());
    await render(<UtrForm onSubmit={onSubmit} />);
    await type('412345678901');
    await fireEvent.press(screen.getByLabelText('Submit UTR'));
    expect(await screen.findByText(/already been used/)).toBeTruthy();
  });

  it('shows a submitting state and blocks double submit', async () => {
    let resolve!: () => void;
    const onSubmit = jest.fn(() => new Promise<void>((r) => (resolve = r)));
    await render(<UtrForm onSubmit={onSubmit} />);
    await type('412345678901');
    // Not awaited: the press only settles once onSubmit does.
    const pressing = fireEvent.press(screen.getByLabelText('Submit UTR'));
    expect(await screen.findByText('Submitting...')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Submit UTR'));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    resolve();
    await pressing;
    expect(await screen.findByText('Submit UTR')).toBeTruthy();
  });

  it('is inert when disabled', async () => {
    const onSubmit = jest.fn();
    await render(<UtrForm onSubmit={onSubmit} disabled />);
    await fireEvent.press(screen.getByLabelText('Submit UTR'));
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
