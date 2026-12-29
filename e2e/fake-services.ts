// 서버가 부르는 외부 서비스(장소, 날씨, 노래 정보)를 흉내 내는 시험용 서버.
// 새 응답은 routes에 경로와 함수를 하나 더 적는다.
import { createServer } from "node:http";

type Reply = (query: URLSearchParams) => unknown;

const weather: Reply = (query) => {
  const date = query.get("start_date") ?? "2026-12-01";
  const hours = Array.from({ length: 24 }, (_, hour) => hour);
  return {
    hourly: {
      time: hours.map((hour) => `${date}T${String(hour).padStart(2, "0")}:00`),
      temperature_2m: hours.map(() => 12.4),
      weather_code: hours.map(() => 61),
    },
    daily: { time: [date], sunset: [`${date}T17:21`] },
  };
};

const routes: Partial<Record<string, Reply>> = {
  "/health": () => ({ ok: true }),
  "/nominatim": (query) =>
    query.get("q") === "없는 곳"
      ? []
      : [
          {
            name: "서울숲",
            display_name: "서울숲, 성수동1가, 성동구, 서울특별시, 대한민국",
            lat: "37.5443878",
            lon: "127.0374424",
          },
          {
            name: "서울숲역",
            display_name: "서울숲역, 왕십리로, 성수동1가, 성동구, 서울특별시, 대한민국",
            lat: "37.5436",
            lon: "127.0447",
          },
        ],
  "/forecast": weather,
  "/archive": weather,
  "/oembed": () => ({ title: "시험 노래", author_name: "시험 가수 - Topic" }),
};

const port = Number(process.env.FAKE_PORT);

createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  const reply = routes[url.pathname];
  res.writeHead(reply ? 200 : 404, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(reply ? reply(url.searchParams) : { error: "not found" }));
}).listen(port, "127.0.0.1");
