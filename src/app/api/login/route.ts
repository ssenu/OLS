import { env } from "../../../server/env";
import { fail, forbidden, readJson, sameOrigin } from "../../../server/http";
import { createLimiter, EVERYONE, limiterKey } from "../../../server/rate-limit";
import { createSession, findUser, sessionCookie } from "../../../server/session";

const limiter = createLimiter({ max: 5, windowMs: 15 * 60 * 1000 });

/** Cloudflare를 거칠 때만 방문자 IP를 믿는다. 아니면 모두를 한 곳으로 센다. */
function clientKey(req: Request): string {
  return limiterKey(env().trustCloudflareIp ? req.headers.get("cf-connecting-ip") : null);
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return forbidden();

  const read = await readJson(req, 4 * 1024);
  if (read instanceof Response && read.status === 413) return read;
  // 읽을 수 없는 본문은 아이디가 없는 것과 같은 답을 한다.
  const { id, password } = ((read instanceof Response ? null : read.body) ?? {}) as Record<string, unknown>;
  if (typeof id !== "string" || typeof password !== "string") return fail(400, "아이디와 비밀번호를 적어 주세요.");

  const key = clientKey(req);
  const now = new Date();
  const blocked = limiter.hit(key, now.getTime());
  if (blocked) {
    const seconds = Math.ceil((blocked.until - now.getTime()) / 1000);
    // 막는 동안의 시도마다 적지는 않는다. 주소도 적지 않는다.
    if (blocked.first) console.warn(`로그인을 너무 많이 틀려서 ${Math.ceil(seconds / 60)}분 동안 막아요 (${key === EVERYONE ? "모든 사람" : "한 주소"})`);
    const res = fail(429, "로그인을 너무 많이 틀렸어요. 15분 뒤에 다시 해 주세요.");
    res.headers.set("Retry-After", String(seconds));
    return res;
  }

  const user = findUser(id, password);
  if (!user) return fail(401, "아이디나 비밀번호가 맞지 않아요");

  limiter.clear(key);
  return Response.json({ ok: true }, { headers: { "Set-Cookie": sessionCookie(createSession(user, now)) } });
}
