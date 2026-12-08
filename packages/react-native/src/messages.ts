import { isSettleUpiError } from '@settleupi/core';

/** Turns any thrown value into a sentence a payer can act on. */
export function friendlyError(err: unknown): string {
  if (isSettleUpiError(err)) {
    switch (err.code) {
      case 'UTR_ALREADY_USED':
        return 'This UTR has already been used for another payment. Check the number in your UPI app and try again.';
      case 'PAYMENT_EXPIRED':
        return 'This payment link has expired. Please ask the merchant for a new one.';
      case 'NETWORK_ERROR':
        return 'Could not reach the server. Check your connection and try again.';
      case 'RATE_LIMITED':
        return 'Too many attempts. Please wait a moment and try again.';
      case 'NOT_FOUND':
        return 'We could not find this payment link.';
      default:
        return err.message;
    }
  }
  return 'Something went wrong. Please try again.';
}
