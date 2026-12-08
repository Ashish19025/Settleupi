import { STATUS_LABELS, type PaymentStatus } from '@settleupi/core';

export interface PaymentStatusBadgeProps {
  status: PaymentStatus;
  className?: string;
}

/** Colour-coded pill with a plain-language label ("Payment to verify", "Paid", ...). */
export function PaymentStatusBadge({ status, className }: PaymentStatusBadgeProps) {
  return (
    <span className={`stl-badge stl-badge--${status}${className ? ` ${className}` : ''}`}>
      <span className="stl-badge__dot" aria-hidden="true" />
      {STATUS_LABELS[status]}
    </span>
  );
}
