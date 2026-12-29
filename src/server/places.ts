import { env } from "./env";
import { fetchOutside } from "./http";

type Place = { name: string; address: string; lat: number; lng: number };

// Nominatim은 초당 1회까지만 허용한다. 조금 여유를 두고 서버 전체가 한 줄로 선다.
const GAP_MS = 1100;
const KEEP_MS = 24 * 60 * 60 * 1000;
const KEEP_COUNT = 200;

const cache = new Map<string, { at: number; places: Place[] }>();
const pending = new Map<string, Promise<Place[]>>();
let queue: Promise<unknown> = Promise.resolve();
let lastStart = -Infinity;

function toPlace(item: unknown): Place {
  const { name, display_name, lat, lon } = (item ?? {}) as Record<string, unknown>;
  const coordinate = (value: unknown) => (typeof value === "string" && value.trim() ? Number(value) : NaN);
  const place = { lat: coordinate(lat), lng: coordinate(lon) };
  if (typeof display_name !== "string" || !Number.isFinite(place.lat) || !Number.isFinite(place.lng)) {
    throw new Error("장소 검색의 답이 예상한 모양이 아니에요.");
  }
  const short = typeof name === "string" && name ? name : display_name.split(",")[0]!.trim();
  return { name: short, address: display_name, ...place };
}

async function request(q: string): Promise<Place[]> {
  // 시계를 맞춰도 간격이 흔들리지 않게 performance.now()로 잰다.
  const wait = lastStart + GAP_MS - performance.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastStart = performance.now();

  const res = await fetchOutside(env().urls.nominatim, {
    q,
    format: "jsonv2",
    limit: "5",
    "accept-language": "ko",
    addressdetails: "1",
  });
  if (!res.ok) throw new Error(`장소 검색이 ${res.status}로 답했어요.`);
  const body: unknown = await res.json();
  if (!Array.isArray(body)) throw new Error("장소 검색의 답이 예상한 모양이 아니에요.");
  return body.map(toPlace);
}

function remember(q: string, entry: { at: number; places: Place[] }) {
  // Map은 넣은 순서를 지키므로, 다시 넣으면 맨 뒤(가장 최근)가 된다.
  cache.delete(q);
  cache.set(q, entry);
  if (cache.size > KEEP_COUNT) cache.delete(cache.keys().next().value!);
}

/** 장소 이름으로 검색한다. 서비스가 답하지 않거나 이상하게 답하면 던진다. */
export function searchPlaces(q: string): Promise<Place[]> {
  const query = q.trim().replace(/\s+/g, " ");
  const hit = cache.get(query);
  if (hit && Date.now() - hit.at < KEEP_MS) {
    remember(query, hit);
    return Promise.resolve(hit.places);
  }
  let result = pending.get(query);
  if (!result) {
    result = queue
      .then(() => request(query))
      .then((places) => {
        remember(query, { at: Date.now(), places });
        return places;
      })
      .finally(() => pending.delete(query));
    pending.set(query, result);
    // 실패해도 줄은 계속 간다.
    queue = result.catch(() => {});
  }
  return result;
}
