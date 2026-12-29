import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, test } from "vitest";
import { fetchOutside } from "../../src/server/http";
import { setEnv } from "./outside-helpers";

const asked: string[] = [];
const server = createServer((req, res) => {
  asked.push(req.url!);
  if (req.url!.startsWith("/moved")) res.writeHead(302, { Location: "/elsewhere" });
  res.end();
});

beforeAll(async () => {
  setEnv();
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
});
afterAll(() => void server.close());

test("바깥 서비스가 다른 곳으로 보내도 따라가지 않는다", async () => {
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/moved`;
  await expect(fetchOutside(url, { q: "a" })).rejects.toThrow(TypeError);
  expect(asked).toEqual(["/moved?q=a"]);
});
