import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { env, type User } from "./env";

const COOKIE = "ols";
const MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

/** 길이가 달라도 비교 시간이 드러나지 않게 해시끼리 견준다. */
function safeEqual(a: string, b: string): boolean {
  const hash = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(hash(a), hash(b));
}

/** 없는 아이디여도 두 계정을 모두 견줘서 걸리는 시간이 같다. */
export function findUser(id: string, password: string): User | null {
  let found: User | null = null;
  for (const user of env().users) {
    const sameId = safeEqual(id, user.id);
    const samePassword = safeEqual(password, user.password);
    if (sameId && samePassword) found = user;
  }
  return found;
}

/** 키에 비밀번호가 섞여 있어서, 비밀번호를 바꾸면 그 계정의 토큰은 모두 못 쓴다. */
function sign(payload: string, password: string): string {
  const key = createHmac("sha256", env().sessionSecret).update(password).digest();
  return createHmac("sha256", key).update(payload).digest("base64url");
}

/** `아이디.만료.서명`. 아이디에는 점이 있을 수 있어서 읽을 때 뒤에서부터 자른다. */
export function createSession(user: User, now: Date): string {
  const payload = `${encodeURIComponent(user.id)}.${now.getTime() + MAX_AGE_SECONDS * 1000}`;
  return `${payload}.${sign(payload, user.password)}`;
}

export function readSession(token: string | undefined, now: Date): { id: string } | null {
  const match = /^(.+)\.(\d+)\.([^.]+)$/.exec(token ?? "");
  if (!match) return null;
  const [, id, expires, signature] = match;
  const user = env().users.find((u) => encodeURIComponent(u.id) === id);
  if (!user || Number(expires) <= now.getTime()) return null;
  return safeEqual(signature, sign(`${id}.${expires}`, user.password)) ? { id: user.id } : null;
}

/** Set-Cookie 값. 토큰이 null이면 쿠키를 지운다. */
export function sessionCookie(token: string | null): string {
  // Next의 cookies()가 값을 decodeURIComponent로 읽으므로 여기서 한 번 감싼다.
  const value = token === null ? "" : encodeURIComponent(token);
  const maxAge = token === null ? 0 : MAX_AGE_SECONDS;
  const secure = env().siteUrl.protocol === "https:" ? "; Secure" : "";
  return `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure}`;
}

/** 라우트 핸들러용: 요청의 Cookie 헤더에서 로그인을 읽는다. */
export function requestSession(req: Request, now: Date): { id: string } | null {
  const prefix = `${COOKIE}=`;
  const pair = req.headers.get("cookie")?.split(";").map((part) => part.trim()).findLast((part) => part.startsWith(prefix));
  if (!pair) return null;
  try {
    return readSession(decodeURIComponent(pair.slice(prefix.length)), now);
  } catch {
    return null; // 깨진 % 표기
  }
}

/** 서버 컴포넌트용. */
export async function currentUser(): Promise<{ id: string } | null> {
  const store = await cookies();
  return readSession(store.get(COOKIE)?.value, new Date());
}
