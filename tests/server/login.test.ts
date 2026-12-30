import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const SITE = "http://localhost:3000";
const vars = {
  OLS_USER1_ID: "a",
  OLS_USER1_PASSWORD: "correct-horse",
  OLS_USER2_ID: "b",
  OLS_USER2_PASSWORD: "battery-staple",
  SESSION_SECRET: "x".repeat(32),
  SITE_URL: SITE,
  TRUST_CLOUDFLARE_IP: "false",
};
const MINUTE = 60_000;

/** 시도 횟수는 로그인 모듈 메모리에 있으므로 시험마다 새로 읽는다. */
async function load(change: Record<string, string> = {}) {
  vi.resetModules();
  for (const [name, value] of Object.entries({ ...vars, ...change })) vi.stubEnv(name, value);
  return {
    ...(await import("../../src/server/http")),
    ...(await import("../../src/server/rate-limit")),
    loginRoute: await import("../../src/app/api/login/route"),
    logoutRoute: await import("../../src/app/api/logout/route"),
  };
}

let app: Awaited<ReturnType<typeof load>>;
beforeEach(async () => {
  app = await load();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const post = (path: string, headers: Record<string, string> = {}, body?: string) =>
  new Request(`${SITE}${path}`, { method: "POST", headers: { origin: SITE, ...headers }, body });
const login = (id: string, password: string, headers: Record<string, string> = {}) =>
  app.loginRoute.POST(post("/api/login", { "content-type": "application/json", ...headers }, JSON.stringify({ id, password })));
const wrong = async (times: number, headers: Record<string, string> = {}) => {
  for (let i = 0; i < times; i++) expect((await login("a", "wrong", headers)).status).toBe(401);
};

describe("로그인", () => {
  test("맞으면 쿠키, 틀리면 401", async () => {
    const ok = await login("a", "correct-horse");
    expect(ok.status).toBe(200);
    expect(ok.headers.get("set-cookie")).toMatch(/^ols=a\..*HttpOnly.*SameSite=Lax/i);
    expect(ok.headers.get("set-cookie")).toContain("Max-Age=2592000");
    const no = await login("a", "wrong");
    expect(no.status).toBe(401);
    expect(no.headers.get("set-cookie")).toBeNull();
  });
  test("없는 아이디와 틀린 비밀번호는 같은 답", async () => {
    const unknown = await login("nobody", "correct-horse");
    const wrongPassword = await login("a", "wrong");
    expect([unknown.status, wrongPassword.status]).toEqual([401, 401]);
    const expected = { error: "아이디나 비밀번호가 맞지 않아요" };
    expect(await unknown.json()).toEqual(expected);
    expect(await wrongPassword.json()).toEqual(expected);
  });
  test("모양이 잘못된 본문은 400", async () => {
    for (const body of ["", "x", "null", "[]", '{"id":"a"}', '{"id":1,"password":2}']) {
      expect((await app.loginRoute.POST(post("/api/login", {}, body))).status, body).toBe(400);
    }
  });
  test("다른 사이트에서 왔거나 Origin이 없으면 403", async () => {
    expect((await login("a", "correct-horse", { origin: "https://evil.example" })).status).toBe(403);
    const noOrigin = new Request(`${SITE}/api/login`, { method: "POST", body: '{"id":"a","password":"correct-horse"}' });
    expect((await app.loginRoute.POST(noOrigin)).status).toBe(403);
  });
});

describe("연달아 틀리기", () => {
  let log: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    log = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  test("15분에 5번 틀리면 429, 맞는 비밀번호도 막고, 15분 뒤에 풀린다", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: 0 });
    await wrong(5);
    const blocked = await login("a", "correct-horse");
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toEqual({ error: "로그인을 너무 많이 틀렸어요. 15분 뒤에 다시 해 주세요." });
    vi.setSystemTime(15 * MINUTE - 1);
    expect((await login("a", "correct-horse")).status).toBe(429);
    vi.setSystemTime(15 * MINUTE);
    expect((await login("a", "correct-horse")).status).toBe(200);
  });
  test("성공하면 횟수를 지운다", async () => {
    await wrong(4);
    expect((await login("a", "correct-horse")).status).toBe(200);
    await wrong(5);
  });
  test("믿지 않을 때는 CF-Connecting-IP를 바꿔도 막는다", async () => {
    await wrong(5, { "cf-connecting-ip": "1.1.1.1" });
    expect((await login("a", "correct-horse", { "cf-connecting-ip": "2.2.2.2" })).status).toBe(429);
  });
  test("믿을 때는 방문자 IP별로 센다", async () => {
    app = await load({ TRUST_CLOUDFLARE_IP: "true" });
    await wrong(5, { "cf-connecting-ip": "1.1.1.1" });
    expect((await login("a", "correct-horse", { "cf-connecting-ip": "1.1.1.1" })).status).toBe(429);
    expect((await login("a", "correct-horse", { "cf-connecting-ip": "2.2.2.2" })).status).toBe(200);
  });
  test("막으면 몇 초 뒤에 풀리는지 알리고, 막기 시작할 때만 주소 없이 한 줄 적는다", async () => {
    app = await load({ TRUST_CLOUDFLARE_IP: "true" });
    vi.useFakeTimers({ toFake: ["Date"], now: 0 });
    const from = { "cf-connecting-ip": "1.1.1.1" };
    await wrong(5, from);
    expect(log).not.toHaveBeenCalled();
    vi.setSystemTime(5 * MINUTE + 1);
    for (let i = 0; i < 3; i++) expect((await login("a", "wrong", from)).headers.get("retry-after")).toBe("600");
    expect(log.mock.calls).toEqual([["로그인을 너무 많이 틀려서 10분 동안 막아요 (한 주소)"]]);
    // 풀린 뒤에 또 막으면 또 적는다.
    vi.setSystemTime(15 * MINUTE);
    await wrong(5, from);
    expect((await login("a", "wrong", from)).headers.get("retry-after")).toBe("900");
    expect(log).toHaveBeenCalledTimes(2);
  });
  test("모두를 한 곳으로 셀 때는, 모든 사람을 막는다고 적는다", async () => {
    await wrong(5);
    await login("a", "wrong");
    expect(log.mock.calls).toEqual([["로그인을 너무 많이 틀려서 15분 동안 막아요 (모든 사람)"]]);
  });
  test("IPv6는 /64를 한 사람으로 센다", async () => {
    app = await load({ TRUST_CLOUDFLARE_IP: "true" });
    for (let i = 1; i <= 5; i++) await wrong(1, { "cf-connecting-ip": `2001:db8:1:2::${i}` });
    expect((await login("a", "correct-horse", { "cf-connecting-ip": "2001:DB8:0001:0002:ffff::9" })).status).toBe(429);
    expect((await login("a", "correct-horse", { "cf-connecting-ip": "2001:db8:1:3::1" })).status).toBe(200);
  });
  test.each([
    ["1.2.3.4", "1.2.3.4"],
    ["::ffff:1.2.3.4", "1.2.3.4"],
    ["0:0:0:0:0:FFFF:0102:0304", "1.2.3.4"],
    ["2001:db8:1:2::1", "2001:db8:1:2::/64"],
    ["2001:0DB8:0001:0002:0000:0000:0000:0001", "2001:db8:1:2::/64"],
    ["2001:db8:1:2:aaaa:bbbb:cccc:dddd", "2001:db8:1:2::/64"],
    ["2001:db8::5", "2001:db8:0:0::/64"],
    ["2001:db8:0:0:1::", "2001:db8:0:0::/64"],
    ["::1", "0:0:0:0::/64"],
    ["::", "0:0:0:0::/64"],
    ["1::", "1:0:0:0::/64"],
    ["64:ff9b::1.2.3.4", "64:ff9b:0:0::/64"],
    ["fe80::1%eth0", "fe80:0:0:0::/64"],
    ["", "everyone"],
    ["unknown", "everyone"],
    ["1.2.3.4, 5.6.7.8", "everyone"],
    ["1.2.3.999", "everyone"],
    ["[2001:db8::1]", "everyone"],
    [null, "everyone"],
  ])("제한의 키: %s → %s", (address, key) => {
    expect(app.limiterKey(address)).toBe(key);
  });
  test("지난 키는 지워서 메모리가 쌓이지 않는다", () => {
    const limiter = app.createLimiter({ max: 1, windowMs: 100 });
    for (let i = 0; i < 50; i++) limiter.hit(`k${i}`, i);
    expect(limiter.size).toBe(50);
    expect(limiter.hit("k49", 120)).toEqual({ until: 149, first: true });
    expect(limiter.size).toBe(29);
    limiter.hit("new", 1000);
    expect(limiter.size).toBe(1);
  });
});

describe("로그아웃", () => {
  test("쿠키를 지운다", async () => {
    const res = await app.logoutRoute.POST(post("/api/logout"));
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toMatch(/^ols=;.*Max-Age=0/);
  });
  test("다른 사이트에서는 403", async () => {
    const res = await app.logoutRoute.POST(post("/api/logout", { origin: "https://evil.example" }));
    expect(res.status).toBe(403);
    expect(res.headers.get("set-cookie")).toBeNull();
  });
  test("POST만 있다", () => expect(Object.keys(app.logoutRoute)).toEqual(["POST"]));
});

describe("handle", () => {
  const cookie = async () => (await login("b", "battery-staple")).headers.get("set-cookie")!.split(";")[0];

  test("로그인한 사용자와 params를 넘긴다", async () => {
    const route = app.handle(async (_req, { user, params }) => Response.json({ user, params }));
    const res = await route(post("/api/x/7", { cookie: await cookie() }), { params: Promise.resolve({ id: "7" }) });
    expect(await res.json()).toEqual({ user: { id: "b" }, params: { id: "7" } });
  });
  test("다른 출처 403이 미로그인 401보다 먼저", async () => {
    const fn = vi.fn(async () => new Response());
    const route = app.handle(fn);
    expect((await route(post("/api/x", { origin: "https://evil.example" }))).status).toBe(403);
    const res = await route(post("/api/x"));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: expect.any(String) });
    expect((await route(post("/api/x", { cookie: "ols=a.9999999999999.fake" }))).status).toBe(401);
    expect(fn).not.toHaveBeenCalled();
  });
  test("GET과 HEAD는 Origin 없이도 되지만 로그인은 필요하다", async () => {
    const route = app.handle(async () => new Response("ok"));
    const signed = await cookie();
    for (const method of ["GET", "HEAD"]) {
      expect((await route(new Request(`${SITE}/api/x`, { method }))).status).toBe(401);
      expect((await route(new Request(`${SITE}/api/x`, { method, headers: { cookie: signed } }))).status).toBe(200);
    }
    const del = new Request(`${SITE}/api/x`, { method: "DELETE", headers: { cookie: signed } });
    expect((await route(del)).status).toBe(403);
  });
  test("예상 못 한 오류는 500, 기록에 쿠키와 본문이 없다", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const signed = await cookie();
    const route = app.handle(async (req) => {
      await req.json();
      return new Response();
    });
    const res = await route(post("/api/x?q=1", { cookie: signed }, "비밀 본문"));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toMatch(/해 주세요/);
    const boom = app.handle(async () => {
      throw new Error("디스크가 가득 찼어요");
    });
    expect((await boom(post("/api/x", { cookie: signed }))).status).toBe(500);
    const written = log.mock.calls.flat().map(String).join("\n");
    expect(written).toContain("POST /api/x");
    expect(written).toContain("디스크가 가득 찼어요");
    expect(written).not.toContain("비밀 본문");
    expect(written).not.toContain(signed);
  });
});

describe("로그인 뒤에 갈 곳", () => {
  test("같은 사이트의 경로만 따른다", () => {
    expect(app.safeNext("/")).toBe("/");
    expect(app.safeNext("/write?board=1#a")).toBe("/write?board=1#a");
    expect(app.safeNext("/blog/우리")).toBe("/blog/%EC%9A%B0%EB%A6%AC");
  });
  test("그 밖에는 첫 화면", () => {
    const bad = ["//evil.example", "/\\evil.example", "https://evil.example", "evil", "", "/\t/evil.example",
      "/a\r\nSet-Cookie: x=1", "/\u007f", undefined, ["/write", "/manage"]];
    for (const next of bad) expect(app.safeNext(next), JSON.stringify(next)).toBe("/");
  });
});
