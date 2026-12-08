import type { ReactNode } from 'react';
import { UPI_APPS, buildAppUri } from '@settleupi/core';

export type UpiPayApp = 'any' | 'gpay' | 'phonepe' | 'paytm';

export interface UpiPayButtonProps {
  /** The `upi://pay?...` link, e.g. `payment.upiUri`. */
  uri: string;
  /** `any` (default) lets the phone choose; the others open that app directly. */
  app?: UpiPayApp;
  /** Button text. Defaults to "Pay with UPI app" or "Pay with <app name>". */
  children?: ReactNode;
  className?: string;
}

/**
 * A plain `<a href>` deep link. UPI links only open on phones that have a UPI app
 * installed; on a desktop browser they do nothing, so show the QR code next to it.
 */
export function UpiPayButton({ uri, app = 'any', children, className }: UpiPayButtonProps) {
  const info = app === 'any' ? null : UPI_APPS.find((a) => a.id === app);
  const href = app === 'any' ? uri : buildAppUri(app, uri);
  const label = children ?? (info ? `Pay with ${info.name}` : 'Pay with UPI app');
  return (
    <a
      className={`stl-button ${app === 'any' ? 'stl-button--primary' : 'stl-button--secondary'}${className ? ` ${className}` : ''}`}
      href={href}
      data-app={app}
    >
      {label}
    </a>
  );
}
