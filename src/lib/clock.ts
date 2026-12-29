/** "65", "1:05", "1:02:03" → 초. 모양이 다르면 null. */
export function parseClock(s: string): number | null {
  const match = /^(\d+(?::[0-5]\d){0,2})$/.exec(s.trim());
  if (!match) return null;
  const seconds = match[1]!.split(":").reduce((total, part) => total * 60 + Number(part), 0);
  return Number.isSafeInteger(seconds) ? seconds : null;
}

/** 초 → "1:05", 한 시간 이상이면 "1:02:03" */
export function formatClock(sec: number): string {
  const two = (n: number) => String(n).padStart(2, "0");
  const hours = Math.floor(sec / 3600);
  const minutes = Math.floor(sec / 60) % 60;
  const seconds = two(Math.floor(sec % 60));
  return hours > 0 ? `${hours}:${two(minutes)}:${seconds}` : `${minutes}:${seconds}`;
}
