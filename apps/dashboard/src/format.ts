const dateTime = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
const dateOnly = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' });

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : dateTime.format(d);
}

/** "2026-12-08" -> "8 Dec". Parsed as a calendar date, not a moment in time. */
export function formatDay(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return ymd;
  return dateOnly.format(new Date(y, m - 1, d));
}

export function payerLink(slug: string): string {
  return `${window.location.origin}/pay/${slug}`;
}
