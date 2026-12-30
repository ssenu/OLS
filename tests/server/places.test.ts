import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { apiRequest, cleanUp, fakeTimeoutSignal, hang, setEnv, SITE, stubFetch } from "./outside-helpers";

const onion = {
  name: "카페 어니언",
  display_name: "카페 어니언, 8, 아차산로9길, 성수2가3동, 성동구, 서울특별시, 04797, 대한민국",
  lat: "37.5447135",
  lon: "127.0582322",
  category: "amenity",
  type: "cafe",
};
const onionPlace = { name: onion.name, address: onion.display_name, lat: 37.5447135, lng: 127.0582322 };
const HOUR = 60 * 60 * 1000;

let searchPlaces: typeof import("../../src/server/places").searchPlaces;
let GET: typeof import("../../src/app/api/places/route").GET;

beforeAll(setEnv);
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
  // 대기 줄과 캐시는 모듈 메모리에 있으므로 시험마다 새로 읽는다.
  vi.resetModules();
  ({ searchPlaces } = await import("../../src/server/places"));
  ({ GET } = await import("../../src/app/api/places/route"));
});
afterEach(cleanUp);

/** 대기 줄의 타이머를 모두 돌리고 결과를 받는다. */
async function run<T>(promise: Promise<T>): Promise<T> {
  promise.catch(() => {});
  await vi.runAllTimersAsync();
  return promise;
}
const found = () => Response.json([onion]);
const sent = (fetch: ReturnType<typeof stubFetch>) => fetch.mock.calls.map(([url]) => new URL(String(url)).searchParams.get("q"));

describe("장소 검색", () => {
  test("정해진 조건으로 부르고 결과를 우리 모양으로 바꾼다", async () => {
    const fetch = stubFetch(found);
    expect(await run(searchPlaces("카페 어니언"))).toEqual([onionPlace]);
    const url = new URL(String(fetch.mock.calls[0]![0]));
    expect(url.origin + url.pathname).toBe("http://places.test/search");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      q: "카페 어니언",
      format: "jsonv2",
      limit: "5",
      "accept-language": "ko",
      addressdetails: "1",
    });
  });

  test("장소 검색은 1.1초 간격으로만 나간다", async () => {
    const starts: number[] = [];
    const t0 = performance.now();
    stubFetch(() => {
      starts.push(performance.now() - t0);
      return found();
    });
    await run(Promise.all([searchPlaces("하나"), searchPlaces("둘"), searchPlaces("셋")]));
    expect(starts).toEqual([0, 1100, 2200]);
  });

  test("앞 호출이 끝난 뒤에 와도 시작 간격을 지킨다", async () => {
    const fetch = stubFetch(found);
    await run(searchPlaces("하나"));
    await vi.advanceTimersByTimeAsync(500);
    const second = searchPlaces("둘");
    await vi.advanceTimersByTimeAsync(599);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    await second;
  });

  test("같은 검색은 24시간 동안 다시 부르지 않는다", async () => {
    const fetch = stubFetch(found);
    await run(searchPlaces("서울숲"));
    vi.advanceTimersByTime(24 * HOUR - 2000);
    expect(await run(searchPlaces("서울숲"))).toEqual([onionPlace]);
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2000);
    await run(searchPlaces("서울숲"));
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test("최근 200개까지만 기억하고, 다시 찾은 것은 남긴다", async () => {
    const fetch = stubFetch(found);
    for (let i = 0; i < 200; i++) await run(searchPlaces(`곳 ${i}`));
    await run(searchPlaces("곳 0")); // 가장 최근이 된다
    await run(searchPlaces("새 곳")); // "곳 1"이 밀려난다
    expect(fetch).toHaveBeenCalledTimes(201);
    await run(searchPlaces("곳 0"));
    expect(fetch).toHaveBeenCalledTimes(201);
    await run(searchPlaces("곳 1"));
    expect(fetch).toHaveBeenCalledTimes(202);
  });

  test("앞뒤 빈칸과 겹친 빈칸을 정리해서 같은 검색으로 본다", async () => {
    const fetch = stubFetch(found);
    await run(searchPlaces("  카페   어니언 "));
    await run(searchPlaces("카페 어니언"));
    expect(sent(fetch)).toEqual(["카페 어니언"]);
  });

  test("동시에 같은 검색을 하면 한 번만 부른다", async () => {
    const fetch = stubFetch(found);
    const [a, b] = await run(Promise.all([searchPlaces("서울숲"), searchPlaces(" 서울숲")]));
    expect(a).toEqual([onionPlace]);
    expect(b).toEqual([onionPlace]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  test("실패는 기억하지 않고, 대기 줄은 계속 간다", async () => {
    let calls = 0;
    const fetch = stubFetch(() => (++calls === 1 ? new Response("busy", { status: 503 }) : found()));
    const first = searchPlaces("서울숲");
    const next = searchPlaces("성수");
    const failed = expect(first).rejects.toThrow();
    expect(await run(next)).toEqual([onionPlace]);
    await failed;
    expect(await run(searchPlaces("서울숲"))).toEqual([onionPlace]);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  test("8초 동안 답이 없으면 포기하고 다음 검색을 한다", async () => {
    fakeTimeoutSignal();
    let calls = 0;
    stubFetch((url, init) => (++calls === 1 ? hang(url, init) : found()));
    let gaveUp = false;
    const first = searchPlaces("서울숲").catch(() => (gaveUp = true));
    const next = searchPlaces("성수");
    await vi.advanceTimersByTimeAsync(7999);
    expect(gaveUp).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(gaveUp).toBe(true);
    await first;
    expect(await run(next)).toEqual([onionPlace]);
  });

  test.each([
    ["JSON이 아닌 답", () => new Response("<html>")],
    ["배열이 아닌 답", () => Response.json({ error: "x" })],
    ["좌표가 없는 결과", () => Response.json([{ name: "a", display_name: "a" }])],
    ["좌표가 빈 결과", () => Response.json([{ ...onion, lat: "" }])],
    ["주소가 없는 결과", () => Response.json([{ name: "a", lat: "1", lon: "2" }])],
    ["빈 항목", () => Response.json([null])],
  ])("실패로 본다: %s", async (_, reply) => {
    stubFetch(reply);
    await expect(run(searchPlaces("서울숲"))).rejects.toThrow();
  });

  test("사이트를 알리는 User-Agent를 보내고, 로그인 정보는 보내지 않는다", async () => {
    const fetch = stubFetch(found);
    await run(GET(apiRequest("/api/places?q=a")));
    expect(fetch.mock.calls[0]![1]!.headers).toEqual({ "User-Agent": `OLS/1.0 (+${SITE})` });
  });

  test("이름이 없는 결과는 주소 첫 부분을 이름으로", async () => {
    stubFetch(() => Response.json([{ ...onion, name: "" }]));
    expect((await run(searchPlaces("서울숲")))[0]!.name).toBe("카페 어니언");
  });
});

describe("GET /api/places", () => {
  const get = (query: string, options?: { login: boolean }) => run(GET(apiRequest(`/api/places${query}`, options)));

  test("찾은 곳을 돌려주고 저장하지 않게 한다", async () => {
    stubFetch(found);
    const res = await get("?q=%20서울숲%20");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ places: [onionPlace] });
  });

  test("로그인하지 않으면 401이고 바깥을 부르지 않는다", async () => {
    const fetch = stubFetch(found);
    const res = await get("?q=a", { login: false });
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(fetch).not.toHaveBeenCalled();
  });

  test("검색어는 빈칸을 뗀 1~100자", async () => {
    const fetch = stubFetch(found);
    for (const query of ["", "?q=", "?q=%20%20", `?q=${"가".repeat(101)}`]) {
      const res = await get(query);
      expect(res.status, query).toBe(400);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(await res.json()).toEqual({ error: "검색어를 1자에서 100자 사이로 적어 주세요." });
    }
    expect(fetch).not.toHaveBeenCalled();
    expect((await get(`?q=%20${"가".repeat(100)}%20`)).status).toBe(200);
  });

  test.each([
    ["상태", () => new Response("busy", { status: 503 }), "장소 검색 실패: HTTP 503"],
    ["모양", () => Response.json({ error: "x" }), "장소 검색 실패: 답이 예상한 모양이 아니에요"],
    ["JSON", () => new Response("<html>서울숲"), "장소 검색 실패: 답이 JSON이 아니에요"],
    [
      "접속",
      () => Promise.reject(new TypeError("fetch failed: ?q=서울숲", { cause: { code: "ECONNREFUSED" } })),
      "장소 검색 실패: 연결이 안 됐거나 끊겼어요 (ECONNREFUSED)",
    ],
    ["시간", () => Promise.reject(new DOMException("t", "TimeoutError")), "장소 검색 실패: 시간 안에 답이 없었어요"],
  ])("실패는 검색어 없이 한 줄만 적는다: %s", async (_, reply, line) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    stubFetch(reply);
    expect((await get("?q=서울숲")).status).toBe(502);
    expect(log.mock.calls).toEqual([[line]]);
  });

  test("검색에 실패하면 502", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    stubFetch(() => new Response("busy", { status: 503 }));
    const res = await get("?q=서울숲");
    expect(res.status).toBe(502);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: "장소 검색이 잠시 안 돼요. 지도를 눌러 직접 찍어 주세요." });
  });
});
