const DAY_MS = 24 * 60 * 60 * 1000;

/** 실제로 있는 YYYY-MM-DD 날짜인지. */
export function isDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const date = new Date(`${s}T00:00:00Z`);
  // 2026-02-30 같은 날짜는 다음 달로 넘어가서 글자가 달라진다.
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(s);
}

/** "2026-11-23" → "2026.11.23". 글자만 바꾸므로 서버와 브라우저의 시간대와 상관없다. */
export function formatDate(date: string): string {
  return date.replaceAll("-", ".");
}

/** "2026-12-30" → 2026, 12, 30, "수". 서버와 브라우저의 시간대와 상관없다. */
export function dateParts(date: string): { year: number; month: number; day: number; weekday: string } {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return { year, month, day, weekday: "일월화수목금토"[new Date(`${date}T00:00:00Z`).getUTCDay()]! };
}

/** 한국은 지금 몇 년인지 */
export function koreanYear(now: Date): number {
  return new Date(now.getTime() + 9 * 60 * 60 * 1000).getUTCFullYear();
}

/** date가 now의 UTC 날짜보다 며칠 전인지. 앞날이면 음수. */
export function daysAgo(date: string, now: Date): number {
  return Math.floor(now.getTime() / DAY_MS) - Date.parse(`${date}T00:00:00Z`) / DAY_MS;
}

/** 글에 쓸 수 있는 가장 늦은 날짜: 지구에서 가장 이른 시간대(UTC+14)의 오늘. */
export function latestAllowedDate(now: Date): string {
  return new Date(now.getTime() + 14 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
