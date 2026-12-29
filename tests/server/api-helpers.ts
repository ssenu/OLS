import { createSession, sessionCookie } from "../../src/server/session";

/** API 시험이 함께 쓰는 설정과 요청 만들기. */
export const SITE = "http://localhost:3000";

export const testEnv = {
  OLS_USER1_ID: "one",
  OLS_USER1_PASSWORD: "password-one",
  OLS_USER2_ID: "two",
  OLS_USER2_PASSWORD: "password-two",
  SESSION_SECRET: "made-up-session-secret-0123456789abcdef",
  SITE_URL: SITE,
  TRUST_CLOUDFLARE_IP: "false",
};

export const cookie = () =>
  sessionCookie(createSession({ id: "one", password: "password-one" }, new Date())).split(";")[0]!;

type Route = (req: Request, route: { params: Promise<Record<string, string>> }) => Promise<Response>;

/** 로그인한 사람이 우리 화면에서 보낸 요청. body가 글자면 그대로, 아니면 JSON으로 보낸다. */
export function send(
  route: Route,
  method: string,
  body?: unknown,
  { id = "", headers = {} }: { id?: string; headers?: Record<string, string> } = {},
): Promise<Response> {
  const req = new Request(`${SITE}/api/x`, {
    method,
    headers: { origin: SITE, cookie: cookie(), "content-type": "application/json", ...headers },
    body: body === undefined || typeof body === "string" ? body : JSON.stringify(body),
  });
  return route(req, { params: Promise.resolve({ id }) });
}

/** 상태와, 거절했다면 그 문장. */
export async function answer(res: Response): Promise<{ status: number; error?: string }> {
  const body = res.status === 204 ? {} : await res.json();
  return { status: res.status, ...body };
}

/** JSON으로 보냈을 때 정확히 bytes 바이트가 되게, 저장되지 않는 칸을 채운다. */
export function padded(value: object, bytes: number): string {
  const empty = Buffer.byteLength(JSON.stringify({ ...value, pad: "" }));
  return JSON.stringify({ ...value, pad: "x".repeat(bytes - empty) });
}
