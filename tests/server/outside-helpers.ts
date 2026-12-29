// 바깥 서비스를 부르는 시험에서 함께 쓰는 것들. 진짜 서비스는 부르지 않는다.
import { vi } from "vitest";
import { env } from "../../src/server/env";
import { createSession, sessionCookie } from "../../src/server/session";

export const SITE = "http://localhost:3000";

export function setEnv() {
  Object.assign(process.env, {
    OLS_USER1_ID: "one",
    OLS_USER1_PASSWORD: "password-one",
    OLS_USER2_ID: "two",
    OLS_USER2_PASSWORD: "password-two",
    SESSION_SECRET: "made-up-session-secret-0123456789abcdef",
    SITE_URL: SITE,
    NOMINATIM_URL: "http://places.test/search",
    OPEN_METEO_FORECAST_URL: "http://forecast.test/v1/forecast",
    OPEN_METEO_ARCHIVE_URL: "http://archive.test/v1/archive",
    YOUTUBE_OEMBED_URL: "http://youtube.test/oembed",
  });
}

export function apiRequest(path: string, { login = true } = {}) {
  const cookie = login ? sessionCookie(createSession(env().users[0], new Date())).split(";")[0]! : "";
  return new Request(`${SITE}${path}`, { headers: cookie ? { cookie } : {} });
}

export function stubFetch(reply: (url: URL, init: RequestInit) => Response | Promise<Response>) {
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => reply(new URL(String(url)), init ?? {}));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

/** 응답하지 않는 서비스. 포기 신호가 오면 진짜 fetch처럼 실패한다. */
export const hang = (_url: URL, { signal }: RequestInit) =>
  new Promise<Response>((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason)));

/** AbortSignal.timeout은 가짜 시계를 따르지 않아서 setTimeout으로 바꿔 끼운다. */
export function fakeTimeoutSignal() {
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException("timeout", "TimeoutError")), ms);
    return controller.signal;
  });
}

export function cleanUp() {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
}
