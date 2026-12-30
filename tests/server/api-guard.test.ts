import { readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { beforeAll, expect, test } from "vitest";
import { openDb, setDb } from "../../src/server/db";
import { SITE, testEnv } from "./api-helpers";

const API = fileURLToPath(new URL("../../src/app/api", import.meta.url));
const WRITES = ["POST", "PUT", "PATCH", "DELETE"];
/** 로그인 없이 부를 수 있어야 하는 것. 여기에 없으면 새 라우트도 로그인을 요구해야 한다. */
const NO_LOGIN = ["login POST", "logout POST", "health GET", "posts GET"];

type Route = (req: Request, route: { params: Promise<{ id: string }> }) => Promise<Response>;
type Handler = { name: string; method: string; call: (origin: string) => Promise<Response> };

let handlers: Handler[];

beforeAll(async () => {
  Object.assign(process.env, testEnv);
  setDb(openDb(":memory:"));
  handlers = [];
  const files = readdirSync(API, { recursive: true, encoding: "utf8" }).filter((file) => /(^|[\\/])route\.[jt]sx?$/.test(file));
  for (const file of files) {
    const path = relative(API, join(API, file)).split(sep).slice(0, -1).join("/");
    const module = (await import(pathToFileURL(join(API, file)).href)) as Record<string, Route>;
    for (const method of [...WRITES, "GET"]) {
      const route = module[method];
      if (!route) continue;
      const call = (origin: string) =>
        route(
          new Request(`${SITE}/api/${path}`, { method, headers: { origin }, body: method === "GET" ? undefined : "{}" }),
          { params: Promise.resolve({ id: "x" }) },
        );
      handlers.push({ name: `${path} ${method}`, method, call });
    }
  }
});

test("src/app/api의 라우트를 모두 찾는다", () => {
  expect(handlers.map((h) => h.name)).toEqual(
    expect.arrayContaining([
      ...NO_LOGIN,
      "posts POST",
      "posts/[id] PUT",
      "posts/[id] DELETE",
      "photos POST",
      "boards POST",
      "boards PUT",
      "boards/[id] PUT",
      "boards/[id] DELETE",
      "settings PUT",
      "places GET",
      "weather GET",
      "song GET",
    ]),
  );
});

test("모든 쓰기 API는 로그인 없이 401", async () => {
  for (const { name, call } of handlers.filter((h) => !NO_LOGIN.includes(h.name))) {
    expect((await call(SITE)).status, name).toBe(401);
  }
});

test("모든 쓰기 API는 다른 출처에 403", async () => {
  for (const { name, call } of handlers.filter((h) => WRITES.includes(h.method))) {
    expect((await call("https://evil.example")).status, name).toBe(403);
  }
});
