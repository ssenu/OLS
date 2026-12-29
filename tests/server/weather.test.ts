import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { GET } from "../../src/app/api/weather/route";
import { isDate } from "../../src/lib/dates";
import { lookupWeather } from "../../src/server/weather";
import { apiRequest, cleanUp, fakeTimeoutSignal, hang, setEnv, SITE, stubFetch } from "./outside-helpers";

const at = { lat: 37.5445, lng: 127.0582, date: "2026-12-28", time: "day" as const };
const two = (n: number) => String(n).padStart(2, "0");

type Change = { temp?: (hour: number) => number | null; code?: number | null; sunset?: string | null; date?: string };

/** Open-Meteo 모양의 답. 기온은 시각과 같은 값이라 어느 시각을 골랐는지 드러난다. */
function reply({ temp = (hour) => hour, code = 73, sunset = "17:20", date = at.date }: Change = {}) {
  const hours = Array.from({ length: 24 }, (_, hour) => hour);
  return {
    hourly: {
      time: hours.map((hour) => `${date}T${two(hour)}:00`),
      temperature_2m: hours.map(temp),
      weather_code: hours.map(() => code),
    },
    daily: { time: [date], sunset: [sunset === null ? null : `${date}T${sunset}`] },
  };
}
const answer = (change?: Change) => stubFetch(() => Response.json(reply(change)));

beforeAll(setEnv);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-29T23:30:00Z") });
});
afterEach(cleanUp);

describe("날씨", () => {
  test.each([
    [0, "clear"], [1, "clear"], [2, "partly"], [3, "cloudy"], [45, "cloudy"], [48, "cloudy"],
    [51, "rain"], [57, "rain"], [61, "rain"], [66, "rain"], [67, "rain"], [80, "rain"], [82, "rain"], [95, "rain"], [99, "rain"],
    [71, "snow"], [77, "snow"], [85, "snow"], [86, "snow"],
  ])("WMO %i → %s", async (code, weather) => {
    answer({ code });
    expect(await lookupWeather(at)).toEqual({ weather, temp: 14 });
  });

  test.each([4, 50, 58, 70, 78, 83, 94, 100])("모르는 코드 %i은 null", async (code) => {
    answer({ code });
    expect(await lookupWeather(at)).toBeNull();
  });

  test("낮은 14시, 노을은 일몰이 든 시각, 밤은 21시", async () => {
    answer({ sunset: "17:21" });
    expect((await lookupWeather(at))!.temp).toBe(14);
    expect((await lookupWeather({ ...at, time: "sunset" }))!.temp).toBe(17);
    expect((await lookupWeather({ ...at, time: "night" }))!.temp).toBe(21);
  });

  test("일몰이 없으면 노을은 18시", async () => {
    answer({ sunset: null });
    expect((await lookupWeather({ ...at, time: "sunset" }))!.temp).toBe(18);
  });

  test("배열 위치가 아니라 시각 글자로 고른다", async () => {
    const body = reply();
    body.hourly.time = body.hourly.time.slice(2);
    body.hourly.temperature_2m = body.hourly.temperature_2m.slice(2);
    body.hourly.weather_code = body.hourly.weather_code.slice(2);
    stubFetch(() => Response.json(body));
    expect((await lookupWeather(at))!.temp).toBe(14);
  });

  test.each([[-1.4, -1], [2.5, 3], [-0.4, 0]])("기온은 반올림한 정수: %f → %i", async (given, temp) => {
    answer({ temp: () => given });
    expect((await lookupWeather(at))!.temp).toBe(temp);
  });

  test("정해진 조건으로 부른다. 정확한 좌표는 알리지 않는다", async () => {
    const fetch = answer();
    await lookupWeather(at);
    const url = new URL(String(fetch.mock.calls[0]![0]));
    expect(Object.fromEntries(url.searchParams)).toEqual({
      latitude: "37.54",
      longitude: "127.06",
      hourly: "temperature_2m,weather_code",
      daily: "sunset",
      timezone: "auto",
      start_date: "2026-12-28",
      end_date: "2026-12-28",
    });
    expect(fetch.mock.calls[0]![1]!.headers).toEqual({ "User-Agent": `OLS/1.0 (+${SITE})` });
  });

  // 오늘(UTC)은 2026-12-29
  test.each([
    ["2027-01-05", "forecast.test"],
    ["2026-12-29", "forecast.test"],
    ["2026-10-30", "forecast.test"], // 60일 전
    ["2026-10-29", "archive.test"], // 61일 전
    ["2020-01-01", "archive.test"],
  ])("60일 이내는 예보 주소, 더 오래되면 과거 주소: %s → %s", async (date, host) => {
    const fetch = answer({ date });
    expect(await lookupWeather({ ...at, date })).not.toBeNull();
    expect(new URL(String(fetch.mock.calls[0]![0])).host).toBe(host);
  });

  test.each([
    ["오류 응답", () => new Response("error", { status: 500 })],
    ["JSON이 아닌 답", () => new Response("<html>")],
    ["빈 객체", () => Response.json({})],
    ["null", () => Response.json(null)],
    ["다른 날의 값", () => Response.json(reply({ date: "2026-12-01" }))],
    ["기온이 null", () => Response.json(reply({ temp: () => null }))],
    ["코드가 null", () => Response.json(reply({ code: null }))],
  ])("날씨 서비스가 멈추거나 값이 null이면 null: %s", async (_, respond) => {
    stubFetch(respond);
    expect(await lookupWeather(at)).toBeNull();
  });

  test("접속에 실패해도 null", async () => {
    stubFetch(() => Promise.reject(new TypeError("fetch failed")));
    expect(await lookupWeather(at)).toBeNull();
  });

  test("8초 동안 답이 없으면 포기한다", async () => {
    vi.useFakeTimers();
    fakeTimeoutSignal();
    stubFetch(hang);
    let result: unknown = "waiting";
    void lookupWeather(at).then((value) => (result = value));
    await vi.advanceTimersByTimeAsync(7999);
    expect(result).toBe("waiting");
    await vi.advanceTimersByTimeAsync(1);
    expect(result).toBeNull();
  });
});

test.each([["2026-02-28", true], ["2028-02-29", true], ["2026-02-30", false], ["2026-13-01", false], ["2026-2-3", false], ["", false]])(
  "isDate(%s) → %s",
  (date, ok) => expect(isDate(date)).toBe(ok),
);

describe("GET /api/weather", () => {
  const good = "lat=37.5445&lng=127.0582&date=2026-12-28&time=day";
  const get = (query: string, options?: { login: boolean }) => GET(apiRequest(`/api/weather?${query}`, options));

  test("날씨와 기온", async () => {
    answer();
    const res = await get(good);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ weather: "snow", temp: 14 });
  });

  test("모르면 둘 다 null", async () => {
    stubFetch(() => new Response("error", { status: 500 }));
    const res = await get(good);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ weather: null, temp: null });
  });

  test("로그인하지 않으면 401이고 바깥을 부르지 않는다", async () => {
    const fetch = answer();
    const res = await get(good, { login: false });
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(fetch).not.toHaveBeenCalled();
  });

  test.each([
    "",
    good.replace("lat=37.5445", "lat="),
    good.replace("lat=37.5445", "lat=91"),
    good.replace("lat=37.5445", "lat=x"),
    good.replace("lng=127.0582", "lng=181"),
    good.replace("lng=127.0582&", ""),
    good.replace("2026-12-28", "2026-02-30"),
    good.replace("time=day", "time=noon"),
  ])("잘못된 값은 400: %s", async (query) => {
    const fetch = answer();
    const res = await get(query);
    expect(res.status).toBe(400);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: "위치, 날짜, 시간을 확인해 주세요." });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("실패 기록", () => {
  const spy = () => vi.spyOn(console, "error").mockImplementation(() => {});

  test.each([
    ["상태", () => new Response("no", { status: 500 }), "날씨 조회 실패: HTTP 500"],
    ["모양", () => Response.json({ reason: "x" }), "날씨 조회 실패: 답이 예상한 모양이 아니에요"],
    ["null", () => Response.json(null), "날씨 조회 실패: 답이 예상한 모양이 아니에요"],
    ["JSON", () => new Response("<html>"), "날씨 조회 실패: 답이 JSON이 아니에요"],
    ["접속", () => Promise.reject(new TypeError("fetch failed: latitude=37.5445")), "날씨 조회 실패: TypeError"],
  ])("좌표 없이 한 줄만 적는다: %s", async (_, respond, line) => {
    const log = spy();
    stubFetch(respond);
    expect(await lookupWeather(at)).toBeNull();
    expect(log.mock.calls).toEqual([[line]]);
  });

  test("값이 아직 없는 날은 적지 않는다", async () => {
    const log = spy();
    answer({ code: null });
    expect(await lookupWeather(at)).toBeNull();
    expect(log).not.toHaveBeenCalled();
  });
});
