import type { CountryId } from "../lib/types";

export type Mode = "cal" | "map";

/** 첫 화면에서 고른 것. board는 게시판의 slug이고 null이면 전체, year가 null이면 글이 있는 가장 최근 해. */
export type View = { mode: Mode; board: string | null; year: number | null; country: CountryId };

/** 이 기기에서 마지막으로 고른 쪽(달력, 지도)을 적어 두는 쿠키. 서버가 처음부터 그쪽을 그린다. */
export const MODE_COOKIE = "ols-view";

/** 지도가 있는 나라. 처음 것이 우리 나라다. */
export const COUNTRY_IDS = ["kr"] as const satisfies readonly CountryId[];
export const HOME_COUNTRY: CountryId = COUNTRY_IDS[0];

/** 주소에 나라가 있으면 지도, 해가 있으면 달력, 둘 다 없으면 remembered(쿠키). 알 수 없는 값은 없는 것으로 본다. */
export function readAddress(query: URLSearchParams, remembered: string | undefined): View {
  const country = COUNTRY_IDS.find((id) => id === query.get("country"));
  const year = /^\d{4}$/.test(query.get("year") ?? "") ? Number(query.get("year")) : null;
  const mode = country ? "map" : year !== null ? "cal" : remembered === "map" ? "map" : "cal";
  return { mode, board: query.get("board") || null, year, country: country ?? HOME_COUNTRY };
}

export function writeAddress({ mode, board, year, country }: View): string {
  const query = new URLSearchParams();
  if (board !== null) query.set("board", board);
  if (mode === "map") query.set("country", country);
  else if (year !== null) query.set("year", String(year));
  return query.size > 0 ? `/?${query}` : "/";
}
