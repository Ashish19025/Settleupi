/** SettleUPI mark: a "U" cup with a rupee-style bar, drawn inline so there is no image request. */
export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="8" fill="var(--accent)" />
      <path
        d="M9 9v8a7 7 0 0 0 14 0V9"
        fill="none"
        stroke="#fff"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <rect x="13" y="5" width="6" height="3" rx="1.5" fill="#fff" opacity=".55" />
    </svg>
  );
}

export function BrandName() {
  return (
    <span className="brand">
      <BrandMark />
      <span className="brand__name">
        Settle<span>UPI</span>
      </span>
    </span>
  );
}
