/**
 * Formats a Date into YYYY-MM-DD in the configured budget timezone (default: Asia/Kolkata).
 */
export function getBudgetDateKey(
  now: Date = new Date(),
  timeZone = 'Asia/Kolkata',
): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(now);
}

/**
 * Computes the next midnight ISO timestamp for Asia/Kolkata (UTC+05:30 fixed offset, no DST).
 */
export function getNextAsiaKolkataMidnightIso(now: Date = new Date()): string {
  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
  const shifted = new Date(now.getTime() + IST_OFFSET_MS);
  const nextMidnightUtcMs =
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate() + 1) -
    IST_OFFSET_MS;
  return new Date(nextMidnightUtcMs).toISOString();
}
