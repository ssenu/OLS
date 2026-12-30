import { isDate } from "../../../lib/dates";
import { TIMES } from "../../../lib/types";
import { fail, handle, noStore } from "../../../server/http";
import { lookupWeather } from "../../../server/weather";

export const GET = noStore(
  handle(async (req) => {
    const query = new URL(req.url).searchParams;
    // 빈 값은 Number()가 0으로 읽으므로 따로 거른다.
    const coordinate = (name: string, max: number) => {
      const value = Number(query.get(name) || NaN);
      return Math.abs(value) <= max ? value : null;
    };
    const lat = coordinate("lat", 90);
    const lng = coordinate("lng", 180);
    const date = query.get("date") ?? "";
    const time = TIMES.find((t) => t === query.get("time"));
    if (lat === null || lng === null || !isDate(date) || !time) return fail(400, "위치, 날짜, 시간을 확인해 주세요.");

    const found = await lookupWeather({ lat, lng, date, time });
    return Response.json(found ?? { weather: null, temp: null });
  }),
);
