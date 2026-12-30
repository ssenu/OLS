import { describe, expect, test } from "vitest";
import { loadEnv } from "../../src/server/env";

const ok = {
  OLS_USER1_ID: "a",
  OLS_USER1_PASSWORD: "correct-horse",
  OLS_USER2_ID: "b",
  OLS_USER2_PASSWORD: "battery-staple",
  SESSION_SECRET: "x".repeat(32),
  SITE_URL: "http://localhost:3000",
};

describe("필수 값", () => {
  test("두 계정을 읽는다", () => expect(loadEnv(ok).users.map((u) => u.id)).toEqual(["a", "b"]));
  test("빠진 값의 이름을 알려준다", () => expect(() => loadEnv({ ...ok, OLS_USER2_PASSWORD: "" })).toThrow("OLS_USER2_PASSWORD"));
  test("비밀번호는 8자 이상", () => expect(() => loadEnv({ ...ok, OLS_USER1_PASSWORD: "short" })).toThrow("8자"));
  test("SESSION_SECRET은 32자 이상", () => expect(() => loadEnv({ ...ok, SESSION_SECRET: "abc" })).toThrow("32자"));
  test("두 아이디가 같으면 안 된다", () => expect(() => loadEnv({ ...ok, OLS_USER2_ID: "a" })).toThrow("같아요"));
  test("오류는 한꺼번에 알려준다", () => expect(() => loadEnv({})).toThrow(/OLS_USER1_ID[\s\S]*SITE_URL/));
  test("SITE_URL은 http나 https 주소", () => {
    expect(() => loadEnv({ ...ok, SITE_URL: "localhost:3000" })).toThrow("SITE_URL");
    expect(() => loadEnv({ ...ok, SITE_URL: "우리집" })).toThrow("SITE_URL");
    expect(loadEnv(ok).siteUrl.origin).toBe("http://localhost:3000");
  });
  test("오류에 비밀번호나 비밀 값이 들어가지 않는다", () => {
    let message = "";
    try {
      loadEnv({ ...ok, OLS_USER1_PASSWORD: "hunter2", SESSION_SECRET: "topsecret" });
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain("OLS_USER1_PASSWORD");
    expect(message).not.toMatch(/hunter2|topsecret/);
  });
});

describe("선택 값", () => {
  test("안 적으면 기본값", () => {
    const env = loadEnv(ok);
    expect(env.dataDir).toBe("./data");
    expect(env.trustCloudflareIp).toBe(false);
    expect(env.urls).toEqual({
      nominatim: "https://nominatim.openstreetmap.org/search",
      forecast: "https://api.open-meteo.com/v1/forecast",
      archive: "https://archive-api.open-meteo.com/v1/archive",
      oembed: "https://www.youtube.com/oembed",
    });
  });
  test("적으면 그 값을 쓴다", () => {
    const env = loadEnv({
      ...ok,
      OLS_DATA_DIR: "/srv/ols",
      TRUST_CLOUDFLARE_IP: "true",
      NOMINATIM_URL: "http://127.0.0.1:1/n",
      OPEN_METEO_FORECAST_URL: "http://127.0.0.1:1/f",
      OPEN_METEO_ARCHIVE_URL: "http://127.0.0.1:1/a",
      YOUTUBE_OEMBED_URL: "http://127.0.0.1:1/o",
    });
    expect(env.dataDir).toBe("/srv/ols");
    expect(env.trustCloudflareIp).toBe(true);
    expect(env.urls).toEqual({
      nominatim: "http://127.0.0.1:1/n",
      forecast: "http://127.0.0.1:1/f",
      archive: "http://127.0.0.1:1/a",
      oembed: "http://127.0.0.1:1/o",
    });
  });
  test.each([["1", true], ["true", true], ["0", false], ["false", false], ["", false]])("TRUST_CLOUDFLARE_IP=%j → %s", (value, on) =>
    expect(loadEnv({ ...ok, TRUST_CLOUDFLARE_IP: value }).trustCloudflareIp).toBe(on),
  );
  test.each([["1", true], ["true", true], ["0", false], ["false", false], ["", false], [undefined, false]])("MUSIC=%j → %s", (value, on) =>
    expect(loadEnv({ ...ok, MUSIC: value }).music).toBe(on),
  );
  test("알 수 없는 MUSIC 값은 알려준다", () => expect(() => loadEnv({ ...ok, MUSIC: "yes" })).toThrow("MUSIC"));
  test("알 수 없는 TRUST_CLOUDFLARE_IP 값은 알려준다", () => expect(() => loadEnv({ ...ok, TRUST_CLOUDFLARE_IP: "yes" })).toThrow("TRUST_CLOUDFLARE_IP"));
});
