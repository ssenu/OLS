import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const vars = {
  OLS_USER1_ID: "a",
  OLS_USER1_PASSWORD: "correct-horse",
  OLS_USER2_ID: "둘.이@집",
  OLS_USER2_PASSWORD: "battery-staple",
  SESSION_SECRET: "x".repeat(32),
  SITE_URL: "http://localhost:3000",
};
const a = { id: "a", password: "correct-horse" };
const b = { id: "둘.이@집", password: "battery-staple" };
const day = (n: number) => new Date(Date.UTC(2026, 0, 1) + n * 86_400_000);

/** env()는 한 번 읽은 값을 기억하므로, 설정을 바꿀 때마다 모듈을 새로 읽는다. */
async function load(change: Record<string, string> = {}) {
  vi.resetModules();
  for (const [name, value] of Object.entries({ ...vars, ...change })) vi.stubEnv(name, value);
  return import("../../src/server/session");
}

let session: Awaited<ReturnType<typeof load>>;
beforeEach(async () => {
  session = await load();
});
afterEach(() => vi.unstubAllEnvs());

describe("로그인 토큰", () => {
  test("30일 동안 유지된다", () => {
    const t = session.createSession(a, day(0));
    expect(session.readSession(t, day(29))).toEqual({ id: "a" });
    expect(session.readSession(t, day(31))).toBeNull();
  });
  test("점과 한글이 든 아이디", () =>
    expect(session.readSession(session.createSession(b, day(0)), day(1))).toEqual({ id: b.id }));
  test("고친 쿠키는 거절", () =>
    expect(session.readSession(session.createSession(a, day(0)).replace(/^a/, "b"), day(1))).toBeNull());
  test("만료를 늘려도 거절", () => {
    const [id, expires, signature] = session.createSession(a, day(0)).split(".");
    expect(session.readSession(`${id}.${Number(expires) + 1}.${signature}`, day(1))).toBeNull();
  });
  test("모르는 아이디, 빠진 조각, 빈 값은 던지지 않고 거절", () => {
    const [id, expires, signature] = session.createSession(a, day(0)).split(".");
    const unknown = session.createSession({ id: "nobody", password: a.password }, day(0));
    const bad = [unknown, `${id}.${expires}`, `${expires}.${signature}`, `${id}..${signature}`, `${id}.${expires}.`,
      `%.${expires}.${signature}`, `${id}.abc.${signature}`, "...", "a", "", undefined];
    for (const token of bad) expect(session.readSession(token, day(1)), String(token)).toBeNull();
  });
  test("비밀번호를 바꾸면 기존 로그인은 풀린다", async () => {
    const old = session.createSession(a, day(0));
    const changed = await load({ OLS_USER1_PASSWORD: "another-password" });
    expect(changed.readSession(old, day(1))).toBeNull();
  });
  test("SESSION_SECRET을 바꿔도 풀린다", async () => {
    const old = session.createSession(a, day(0));
    const changed = await load({ SESSION_SECRET: "y".repeat(32) });
    expect(changed.readSession(old, day(1))).toBeNull();
  });
});

describe("계정 확인", () => {
  test("아이디와 비밀번호가 모두 맞아야 한다", () => {
    expect(session.findUser("a", "correct-horse")).toEqual(a);
    expect(session.findUser(b.id, b.password)).toEqual(b);
    expect(session.findUser("a", "battery-staple")).toBeNull();
    expect(session.findUser("nobody", "correct-horse")).toBeNull();
    expect(session.findUser("", "")).toBeNull();
  });
});

describe("쿠키", () => {
  test("만든 쿠키를 요청에서 다시 읽는다", () => {
    const cookie = session.sessionCookie(session.createSession(b, day(0))).split(";")[0];
    const req = new Request("http://localhost:3000/", { headers: { cookie: `other=1; ${cookie}` } });
    expect(session.requestSession(req, day(1))).toEqual({ id: b.id });
  });
  test("깨진 쿠키는 던지지 않고 거절", () => {
    for (const cookie of ["ols=%E0%A4%A", "ols=", "ols", "xols=1"]) {
      const req = new Request("http://localhost:3000/", { headers: { cookie } });
      expect(session.requestSession(req, day(1))).toBeNull();
    }
  });
  test("Secure는 SITE_URL이 https일 때만", async () => {
    expect(session.sessionCookie("t")).not.toContain("Secure");
    const https = await load({ SITE_URL: "https://ols.example" });
    expect(https.sessionCookie("t")).toContain("; Secure");
    expect(https.sessionCookie(null)).toContain("; Secure");
  });
  test("지울 때는 Max-Age=0", () => expect(session.sessionCookie(null)).toMatch(/^ols=;.*Max-Age=0/));
});
