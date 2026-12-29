import { fail, handle, noStore } from "../../../server/http";
import { searchPlaces } from "../../../server/places";

const MAX_QUERY = 100;

export const GET = noStore(
  handle(async (req) => {
    const q = (new URL(req.url).searchParams.get("q") ?? "").trim();
    if (!q || q.length > MAX_QUERY) return fail(400, "검색어를 1자에서 100자 사이로 적어 주세요.");
    try {
      return Response.json({ places: await searchPlaces(q) });
    } catch (error) {
      // 검색어는 로그에 남기지 않는다.
      console.error("장소 검색 실패", error instanceof Error ? error.name : error);
      return fail(502, "장소 검색이 잠시 안 돼요. 지도를 눌러 직접 찍어 주세요.");
    }
  }),
);
