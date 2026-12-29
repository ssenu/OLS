import type { ZodType } from "zod";
import { shapeProblem } from "../lib/post-schema";
import { env } from "./env";
import { requestSession } from "./session";

export function fail(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

/** 우리 사이트의 화면에서 보낸 요청인지. Origin이 없으면 아니라고 본다. */
export function sameOrigin(req: Request): boolean {
  return req.headers.get("origin") === env().siteUrl.origin;
}

export const forbidden = () => fail(403, "이 사이트에서 보낸 요청만 받아요.");

/** 로그인 뒤에 갈 곳. 같은 사이트의 경로가 아니면 첫 화면. */
export function safeNext(next: unknown): string {
  if (typeof next !== "string" || !next.startsWith("/") || next.startsWith("//")) return "/";
  if (/[\\\u0000-\u001f\u007f]/.test(next)) return "/";
  // 한글 같은 글자는 Location 헤더에 그대로 넣을 수 없다.
  return next.replace(/[^\u0020-\u007e]+/g, (text) => encodeURIComponent(text));
}

/** JSON 본문을 maxBytes까지만 읽는다. 읽지 못하면 보낼 답(400, 413)을 돌려준다. */
export async function readJson(req: Request, maxBytes: number): Promise<{ body: unknown } | Response> {
  const tooLarge = () => fail(413, "보낸 내용이 너무 커요");
  if (Number(req.headers.get("content-length")) > maxBytes) return tooLarge();
  try {
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of req.body ?? []) {
      size += chunk.byteLength;
      // 여기서 나가면 남은 본문은 받지 않는다.
      if (size > maxBytes) return tooLarge();
      chunks.push(chunk);
    }
    return { body: JSON.parse(new TextDecoder().decode(Buffer.concat(chunks))) };
  } catch {
    return fail(400, "보낸 내용을 읽을 수 없어요");
  }
}

/** JSON 본문을 schema의 모양으로 읽는다. 맞지 않으면 보낼 답(400, 413)을 돌려준다. */
export async function readInput<T>(req: Request, maxBytes: number, schema: ZodType<T>): Promise<T | Response> {
  const read = await readJson(req, maxBytes);
  if (read instanceof Response) return read;
  const parsed = schema.safeParse(read.body);
  return parsed.success ? parsed.data : fail(400, shapeProblem(parsed.error));
}

/** 게시판, 소개 글처럼 작은 요청의 본문 한도 */
export const SMALL_BODY = 16 * 1024;

type Context = { user: { id: string }; params: Record<string, string> };

/** 로그인이 필요한 API의 공통 처리: 출처(GET, HEAD 제외) → 로그인 → 실행. */
export function handle(fn: (req: Request, ctx: Context) => Promise<Response>) {
  return async (req: Request, route?: { params?: Promise<Record<string, string>> }): Promise<Response> => {
    try {
      if (req.method !== "GET" && req.method !== "HEAD" && !sameOrigin(req)) return forbidden();
      const user = requestSession(req, new Date());
      if (!user) return fail(401, "로그인해 주세요.");
      return await fn(req, { user, params: (await route?.params) ?? {} });
    } catch (error) {
      // JSON 해석 오류의 설명에는 본문 일부가 들어 있어서 이름만 남긴다.
      console.error(`${req.method} ${new URL(req.url).pathname} 처리 중 오류`, error instanceof SyntaxError ? error.name : error);
      return fail(500, "문제가 생겼어요. 잠시 뒤에 다시 해 주세요.");
    }
  };
}

/** 외부 서비스 호출. 사이트를 알리고, 8초 안에 답(본문까지)이 없으면 포기한다. 로그인 정보는 보내지 않는다. */
export function fetchOutside(endpoint: string, query: Record<string, string>): Promise<Response> {
  const url = new URL(endpoint);
  url.search = new URLSearchParams(query).toString();
  const site = env().siteUrl.href.replace(/\/$/, "");
  return fetch(url, { headers: { "User-Agent": `OLS/1.0 (+${site})` }, signal: AbortSignal.timeout(8000) });
}

/** 라우트의 모든 답(401, 500 포함)을 저장하지 않게 한다. */
export function noStore<A extends unknown[]>(route: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    const res = await route(...args);
    res.headers.set("Cache-Control", "no-store");
    return res;
  };
}
