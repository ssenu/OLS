import { isIPv4, isIPv6 } from "node:net";

/** 누구인지 가릴 수 없을 때, 모두를 한 곳으로 세는 키 */
export const EVERYONE = "everyone";

/** 로그인 시도를 세는 키. IPv6는 한 사람이 /64를 통째로 쓰므로 그만큼을 하나로 센다. 주소가 아니면 모두를 한 곳으로. */
export function limiterKey(address: string | null): string {
  if (!address) return EVERYONE;
  if (isIPv4(address)) return address;
  if (!isIPv6(address)) return EVERYONE;
  // URL은 같은 주소의 여러 표기를 하나로 바꾼다 (소문자, 앞의 0 없음, 긴 0 묶음은 ::).
  const canonical = new URL(`http://[${address.split("%")[0]}]`).hostname.slice(1, -1);
  const [left = [], right] = canonical.split("::").map((part) => (part ? part.split(":") : []));
  const groups = right ? [...left, ...Array<string>(8 - left.length - right.length).fill("0"), ...right] : left;
  // IPv4를 IPv6로 적은 주소(::ffff:1.2.3.4)는 IPv4로 센다.
  if (groups.slice(0, 6).join(":") === "0:0:0:0:0:ffff") {
    return groups.slice(6).flatMap((group) => [parseInt(group, 16) >> 8, parseInt(group, 16) & 255]).join(".");
  }
  return `${groups.slice(0, 4).join(":")}::/64`;
}

/** 키마다 첫 시도부터 windowMs 동안 max번까지만 허용한다. 서버 메모리에만 남는다. */
export function createLimiter({ max, windowMs }: { max: number; windowMs: number }) {
  // 넣은 순서가 곧 끝나는 순서라서, 앞에서부터 지난 것만 지우면 된다.
  const windows = new Map<string, { count: number; until: number }>();

  return {
    /** 시도를 하나 적고, 해도 되면 null. 막았으면 풀리는 때와, 막기 시작한 첫 시도인지. */
    hit(key: string, now: number): { until: number; first: boolean } | null {
      for (const [oldKey, { until }] of windows) {
        if (until > now) break;
        windows.delete(oldKey);
      }
      const current = windows.get(key);
      if (!current) {
        windows.set(key, { count: 1, until: now + windowMs });
        return null;
      }
      current.count += 1;
      return current.count > max ? { until: current.until, first: current.count === max + 1 } : null;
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
