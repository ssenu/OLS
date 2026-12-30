import { daysAgo } from "../lib/dates";
import { coarse } from "../lib/geo";
import type { TimeOfDay, Weather } from "../lib/types";
import { env } from "./env";
import { badShape, badStatus, fetchOutside, logOutsideFailure } from "./http";

/** 이보다 오래된 날짜는 과거 기록 API에 묻는다. */
const FORECAST_DAYS = 60;
const DEFAULT_SUNSET_HOUR = "18";

/** WMO 날씨 코드 */
function toWeather(code: unknown): Weather | null {
  if (typeof code !== "number") return null;
  const between = (from: number, to: number) => code >= from && code <= to;
  if (code === 0 || code === 1) return "clear";
  if (code === 2) return "partly";
  if (code === 3 || code === 45 || code === 48) return "cloudy";
  if (between(51, 57) || between(61, 67) || between(80, 82) || between(95, 99)) return "rain";
  if (between(71, 77) || code === 85 || code === 86) return "snow";
  return null;
}

type Reply = {
  hourly?: { time?: unknown[]; temperature_2m?: unknown[]; weather_code?: unknown[] };
  daily?: { sunset?: unknown[] };
};

/** 그곳 그날 그 시간대의 날씨. 알 수 없으면(서비스가 멈춘 것도) null. */
export async function lookupWeather(i: {
  lat: number;
  lng: number;
  date: string;
  time: TimeOfDay;
}): Promise<{ weather: Weather; temp: number } | null> {
  const url = daysAgo(i.date, new Date()) <= FORECAST_DAYS ? env().urls.forecast : env().urls.archive;
  try {
    const res = await fetchOutside(url, {
      latitude: String(coarse(i.lat)),
      longitude: String(coarse(i.lng)),
      hourly: "temperature_2m,weather_code",
      daily: "sunset",
      timezone: "auto",
      start_date: i.date,
      end_date: i.date,
    });
    if (!res.ok) throw badStatus(res.status);
    const { hourly, daily } = ((await res.json()) ?? {}) as Reply;
    const columns = [hourly?.time, hourly?.temperature_2m, hourly?.weather_code];
    if (!columns.every(Array.isArray)) throw badShape();

    // 시각은 그곳의 현지 시간이다. 예: "2026-12-28T17:20"
    const sunset = String(daily?.sunset?.[0] ?? "");
    const hour = { day: "14", night: "21", sunset: /T(\d\d):/.exec(sunset)?.[1] ?? DEFAULT_SUNSET_HOUR }[i.time];
    const index = hourly?.time?.indexOf(`${i.date}T${hour}:00`) ?? -1;

    const weather = toWeather(hourly?.weather_code?.[index]);
    const temp = hourly?.temperature_2m?.[index];
    if (!weather || typeof temp !== "number") return null;
    return { weather, temp: Math.round(temp) || 0 }; // -0은 0으로
  } catch (error) {
    logOutsideFailure("날씨 조회", error);
    return null;
  }
}
