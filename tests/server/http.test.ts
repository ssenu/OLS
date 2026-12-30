import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { fetchOutside, logOutsideFailure } from "../../src/server/http";
import { setEnv } from "./outside-helpers";

const asked: string[] = [];
const server = createServer((req, res) => {
  asked.push(req.url!);
  if (req.url!.startsWith("/cut")) return req.socket.destroy();
  if (req.url!.startsWith("/moved")) res.writeHead(302, { Location: "/elsewhere" });
  res.end();
});
const at = (path: string) => `http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`;

beforeAll(async () => {
  setEnv();
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
});
afterEach(() => vi.restoreAllMocks());
afterAll(() => void server.close());

test("바깥 서비스가 다른 곳으로 보내도 따라가지 않는다", async () => {
  await expect(fetchOutside(at("/moved"), { q: "a" })).rejects.toThrow(TypeError);
  expect(asked).toEqual(["/moved?q=a"]);
});

// 까닭은 Node의 fetch가 준 진짜 오류에서 읽는다. Node가 말을 바꾸면 이 시험이 알려 준다.
test.each([
  ["/moved", "시험 실패: 다른 주소로 보내서 따라가지 않았어요"],
  ["/cut", "시험 실패: 연결이 안 됐거나 끊겼어요 (UND_ERR_SOCKET)"],
])("실패한 까닭을 주소 없이 적는다: %s", async (path, line) => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  logOutsideFailure("시험", await fetchOutside(at(path), { q: "비밀" }).catch((error: unknown) => error));
  expect(log.mock.calls).toEqual([[line]]);
});
