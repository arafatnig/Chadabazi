// Shared incident-date rules for the client form and the API route.
// "Today" is evaluated in Bangladesh time so users around midnight do not see
// tomorrow's date (UTC) or get rejected for a date that is local-today.
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function todayInDhaka(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function isValidIncidentDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;

  const [year, month, day] = value.split('-').map(Number);
  // Date.UTC maps years 0-99 to 1900-1999, so reject them explicitly.
  if (year < 1000) return false;

  const parsed = new Date(Date.UTC(year, month - 1, day));
  const isRealCalendarDate =
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day;
  if (!isRealCalendarDate) return false;

  // Zero-padded YYYY-MM-DD strings compare correctly as plain strings.
  return value <= todayInDhaka();
}
