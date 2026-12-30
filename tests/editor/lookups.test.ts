import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createAsker, weatherPath } from "../../src/editor/lookups";

type Held = { url: string; signal: AbortSignal; reply: (res: Response) => void };
let held: Held[];

beforeEach(() => {
  held = [];
  vi.stubGlobal(
    "fetch",
    (url: string, { signal }: { signal: AbortSignal }) =>
      new Promise<Response>((resolve, reject) => {
        held.push({ url, signal, reply: resolve });
        signal.addEventListener("abort", () => reject(signal.reason));
      }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("또 물으면 앞의 요청은 그만두고, 앞의 답은 null", async () => {
  const asker = createAsker();
  const [first, second] = [asker.ask("/a"), asker.ask("/b")];
  expect(held[0]!.signal.aborted).toBe(true);
  held[1]!.reply(Response.json({ name: "나중" }));
  expect(await first).toBeNull();
  expect(await second).toEqual({ found: { name: "나중" } });
});

test("그만두면 이미 온 답도 버린다", async () => {
  const asker = createAsker();
  const asked = asker.ask("/a");
  held[0]!.reply(Response.json({}));
  asker.stop();
  expect(await asked).toBeNull();
});

test("서버가 준 까닭을 전하고, 까닭이 없으면 비워 둔다", async () => {
  const asker = createAsker();
  const answer = async (reply: Response) => {
    const asked = asker.ask("/a");
    held.at(-1)!.reply(reply);
    return asked;
  };
  expect(await answer(Response.json({ error: "장소 검색이 잠시 안 돼요." }, { status: 502 }))).toEqual({ problem: "장소 검색이 잠시 안 돼요." });
  expect(await answer(new Response("<html>", { status: 502 }))).toEqual({ problem: "" });
});

test("로그인이 풀렸으면 못 찾은 것과 다르게 알린다", async () => {
  const asked = createAsker().ask("/a");
  held[0]!.reply(Response.json({ error: "로그인해 주세요." }, { status: 401 }));
  expect(await asked).toEqual({ problem: "", login: true });
});

test("답이 없으면 기다리다 그만둔다", async () => {
  vi.useFakeTimers();
  const asked = createAsker().ask("/a");
  await vi.advanceTimersByTimeAsync(12_000);
  expect(await asked).toEqual({ problem: "" });
});

test("날씨를 묻는 주소", () => {
  // 날씨에는 정확한 곳이 필요 없다.
  expect(weatherPath({ lat: 37.5038, lng: -127.2511 }, "2026-12-01", "night")).toBe("/api/weather?lat=37.5&lng=-127.25&date=2026-12-01&time=night");
});
