/** 키마다 첫 시도부터 windowMs 동안 max번까지만 허용한다. 서버 메모리에만 남는다. */
export function createLimiter({ max, windowMs }: { max: number; windowMs: number }) {
  // 넣은 순서가 곧 끝나는 순서라서, 앞에서부터 지난 것만 지우면 된다.
  const windows = new Map<string, { count: number; until: number }>();

  return {
    /** 시도를 하나 적고, 해도 되면 true. */
    hit(key: string, now: number): boolean {
      for (const [oldKey, { until }] of windows) {
        if (until > now) break;
        windows.delete(oldKey);
      }
      const current = windows.get(key);
      if (!current) {
        windows.set(key, { count: 1, until: now + windowMs });
        return true;
      }
      if (current.count >= max) return false;
      current.count += 1;
      return true;
    },
    clear(key: string): void {
      windows.delete(key);
    },
    /** 기억하고 있는 키의 수. */
    get size(): number {
      return windows.size;
    },
  };
}
