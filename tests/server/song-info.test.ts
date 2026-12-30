import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { GET } from "../../src/app/api/song/route";
import { songInfo } from "../../src/server/song-info";
import { apiRequest, cleanUp, fakeTimeoutSignal, hang, setEnv, SITE, stubFetch } from "./outside-helpers";

const ID = "dQw4w9WgXcQ";
const found = () => Response.json({ title: "시험 노래", author_name: "시험 가수 - Topic", type: "video" });

beforeAll(setEnv);
afterEach(cleanUp);

describe("노래 정보", () => {
  test("영상 주소로 oEmbed를 부른다", async () => {
    const fetch = stubFetch(found);
    await songInfo(ID);
    const url = new URL(String(fetch.mock.calls[0]![0]));
    expect(url.origin + url.pathname).toBe("http://youtube.test/oembed");
    expect(Object.fromEntries(url.searchParams)).toEqual({ format: "json", url: `https://www.youtube.com/watch?v=${ID}` });
    expect(fetch.mock.calls[0]![1]!.headers).toEqual({ "User-Agent": `OLS/1.0 (+${SITE})` });
  });

  test('가수 이름의 " - Topic"은 뗀다', async () => {
    stubFetch(found);
    expect(await songInfo(ID)).toEqual({ status: "ok", title: "시험 노래", artist: "시험 가수" });
    stubFetch(() => Response.json({ title: "t", author_name: "Topic - Band" }));
    expect(await songInfo(ID)).toEqual({ status: "ok", title: "t", artist: "Topic - Band" });
  });

  test.each([
    [401, "blocked"], [403, "blocked"], [400, "not-found"], [404, "not-found"], [429, "unavailable"], [500, "unavailable"],
  ])("oEmbed %i → %s", async (status, expected) => {
    stubFetch(() => new Response("Not Found", { status }));
    expect(await songInfo(ID)).toEqual({ status: expected });
  });

  test.each([
    ["접속 실패", () => Promise.reject(new TypeError("fetch failed"))],
    ["JSON이 아닌 답", () => new Response("<html>")],
    ["null", () => Response.json(null)],
    ["제목이 없는 답", () => Response.json({ author_name: "a" })],
    ["가수가 없는 답", () => Response.json({ title: "a" })],
  ])("%s는 unavailable", async (_, respond) => {
    stubFetch(respond);
    expect(await songInfo(ID)).toEqual({ status: "unavailable" });
  });

  test("8초 동안 답이 없으면 unavailable", async () => {
    vi.useFakeTimers();
    fakeTimeoutSignal();
    stubFetch(hang);
    let result: unknown = "waiting";
    void songInfo(ID).then((value) => (result = value));
    await vi.advanceTimersByTimeAsync(7999);
    expect(result).toBe("waiting");
    await vi.advanceTimersByTimeAsync(1);
    expect(result).toEqual({ status: "unavailable" });
  });
});

describe("실패 기록", () => {
  const spy = () => vi.spyOn(console, "error").mockImplementation(() => {});

  test.each([
    ["상태", () => new Response("no", { status: 429 }), "노래 정보 조회 실패: HTTP 429"],
    ["모양", () => Response.json(null), "노래 정보 조회 실패: 답이 예상한 모양이 아니에요"],
    ["JSON", () => new Response("<html>"), "노래 정보 조회 실패: 답이 JSON이 아니에요"],
    ["접속", () => Promise.reject(new TypeError(`fetch failed: v=${ID}`)), "노래 정보 조회 실패: TypeError"],
  ])("링크 없이 한 줄만 적는다: %s", async (_, respond, line) => {
    const log = spy();
    stubFetch(respond);
    expect(await songInfo(ID)).toEqual({ status: "unavailable" });
    expect(log.mock.calls).toEqual([[line]]);
  });

  test("막혔거나 없는 영상은 고장이 아니라서 적지 않는다", async () => {
    const log = spy();
    for (const status of [401, 403, 400, 404]) {
      stubFetch(() => new Response("no", { status }));
      await songInfo(ID);
    }
    expect(log).not.toHaveBeenCalled();
  });
});

describe("GET /api/song", () => {
  const get = (url: string | null, options?: { login: boolean }) =>
    GET(apiRequest(url === null ? "/api/song" : `/api/song?url=${encodeURIComponent(url)}`, options));

  test("영상, 시작 지점, 노래 정보", async () => {
    stubFetch(found);
    const res = await get(`https://youtu.be/${ID}?t=1m5s`);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ videoId: ID, start: 65, status: "ok", title: "시험 노래", artist: "시험 가수" });
  });

  test("정보를 못 받아도 영상과 상태는 돌려준다", async () => {
    stubFetch(() => new Response("Forbidden", { status: 403 }));
    const res = await get(`https://youtu.be/${ID}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ videoId: ID, start: null, status: "blocked" });
  });

  test.each([null, "", "아무 글", `https://evil.example/watch?v=${ID}`])("해석할 수 없는 링크는 400: %s", async (url) => {
    const fetch = stubFetch(found);
    const res = await get(url);
    expect(res.status).toBe(400);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: "유튜브 링크를 넣어 주세요" });
    expect(fetch).not.toHaveBeenCalled();
  });

  test("로그인하지 않으면 401이고 바깥을 부르지 않는다", async () => {
    const fetch = stubFetch(found);
    const res = await get(`https://youtu.be/${ID}`, { login: false });
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(fetch).not.toHaveBeenCalled();
  });
});
