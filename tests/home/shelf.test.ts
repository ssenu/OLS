import { describe, expect, test } from "vitest";
import type { View } from "../../src/home/address";
import { byYear, change, daysOf, settle, shownPosts, start, yearsOf, type HomeState, type Stock } from "../../src/home/shelf";
import type { Board, ShelfPost } from "../../src/lib/types";

const boards: Board[] = [
  { id: "B1", slug: "date", name: "데이트", position: 0, showPins: true },
  { id: "B2", slug: "daily", name: "일상", position: 1, showPins: false },
];
const post = (id: string, date: string, boardId = "B1"): ShelfPost => ({ id, date, boardId, title: id, weather: null, temp: null, place: null, cover: null });

// 목록의 순서: 최신 날짜부터, 같은 날은 나중에 쓴 글 먼저. a와 b는 같은 날이고 b를 나중에 썼다.
const posts = [post("b", "2026-12-24"), post("a", "2026-12-24"), post("c", "2026-03-01", "B2"), post("d", "2025-07-07")];
// c는 핀을 끈 게시판의 글이라서 어느 나라인지 모른다.
const stock: Stock = { posts, boards, thisYear: 2027, countryOf: (id) => (id === "c" ? null : "kr") };

const view = (over: Partial<View> = {}): View => ({ mode: "cal", board: null, year: null, country: "kr", ...over });
const ids = (list: ShelfPost[]) => list.map(({ id }) => id);
const shown = (state: HomeState, from = stock) => ids(shownPosts(from, state));

describe("해", () => {
  test("새로운 것부터, 고른 게시판에 글이 있는 해만", () => {
    expect(yearsOf(stock, null)).toEqual([2026, 2025]);
    expect(yearsOf(stock, "daily")).toEqual([2026]);
  });

  test("글이 없으면 올해", () => {
    expect(yearsOf({ ...stock, posts: [] }, null)).toEqual([2027]);
    expect(start({ ...stock, posts: [] }, view())).toMatchObject({ year: 2027, picked: null });
  });

  test("2027년 글을 하나 쓰면 2027 2026 2025이고 2027이 펼쳐진다", () => {
    const more = { ...stock, posts: [post("e", "2027-01-01"), ...posts] };
    expect(yearsOf(more, null)).toEqual([2027, 2026, 2025]);
    expect(start(more, view())).toMatchObject({ year: 2027, picked: "e" });
  });
});

describe("처음", () => {
  test("가장 최근 해의 가장 최근 글", () => expect(start(stock, view())).toEqual({ mode: "cal", board: null, year: 2026, country: "kr", picked: "b" }));

  test("없는 해나 없는 게시판은 처음 값으로", () => {
    expect(start(stock, view({ year: 1999 })).year).toBe(2026);
    expect(start(stock, view({ board: "nope" })).board).toBeNull();
  });
});

describe("보이는 글", () => {
  test("달력은 고른 해, 지도는 모든 해", () => {
    expect(shown(start(stock, view({ year: 2025 })))).toEqual(["d"]);
    expect(shown(start(stock, view({ mode: "map" })))).toEqual(["b", "a", "c", "d"]);
  });

  test("장소가 없는 글과 지도가 없는 나라의 글은 한국 목록에 나온다", () => expect(shown(start(stock, view({ mode: "map", board: "daily" })))).toEqual(["c"]));

  test("하루에 여럿이면 나중에 쓴 글. 고치는 글은 뺀다", () => {
    expect(daysOf(posts).get("2026-12-24")!.id).toBe("b");
    expect(daysOf(posts, "b").get("2026-12-24")!.id).toBe("a");
    expect(daysOf(posts, "c").has("2026-03-01")).toBe(false);
  });

  test("해와 달로 묶는다", () =>
    expect(byYear(posts).map(({ year, months }) => [year, months.map(({ month, posts }) => [month, ids(posts)])])).toEqual([
      [2026, [[12, ["b", "a"]], [3, ["c"]]]],
      [2025, [[7, ["d"]]]],
    ]));
});

describe("고르기", () => {
  test("보이는 글만 골라진다", () => {
    const first = start(stock, view());
    expect(change(stock, first, { type: "pick", id: "c" }).picked).toBe("c");
    expect(change(stock, first, { type: "pick", id: "d" })).toEqual(first);
  });

  test("지도에서 2025년 글을 고르고 달력으로 가면 2025년이 펼쳐지고 고른 글은 그대로", () => {
    const picked = change(stock, start(stock, view({ mode: "map" })), { type: "pick", id: "d" });
    expect(change(stock, picked, { type: "mode", mode: "cal" })).toMatchObject({ mode: "cal", year: 2025, picked: "d" });
  });

  test("달력에서 지도로 가도 고른 글은 그대로", () => {
    const picked = change(stock, start(stock, view()), { type: "pick", id: "c" });
    expect(change(stock, picked, { type: "mode", mode: "map" })).toMatchObject({ mode: "map", picked: "c" });
  });

  test("해를 바꾸면 그 해의 가장 최근 글이 골라진다. 고른 글이 그 해의 것이면 그대로", () => {
    const first = change(stock, start(stock, view()), { type: "pick", id: "a" });
    expect(change(stock, first, { type: "year", year: 2025 })).toMatchObject({ year: 2025, picked: "d" });
    expect(change(stock, first, { type: "year", year: 2026 }).picked).toBe("a");
  });

  test("게시판을 바꾸면 거기 있는 글로. 그 게시판에 없는 해였으면 가장 최근 해로", () => {
    const old = start(stock, view({ year: 2025 }));
    expect(change(stock, old, { type: "board", board: "daily" })).toMatchObject({ board: "daily", year: 2026, picked: "c" });
    expect(change(stock, old, { type: "board", board: "date" })).toMatchObject({ board: "date", year: 2025, picked: "d" });
  });

  test("고른 글이 지워졌으면 목록의 첫 글, 글이 없으면 null", () => {
    const first = start(stock, view());
    expect(settle({ ...stock, posts: posts.slice(1) }, first).picked).toBe("a");
    expect(settle({ ...stock, posts: [] }, first).picked).toBeNull();
    // 바뀔 것이 없으면 같은 객체라서 다시 그리지 않는다.
    expect(settle(stock, first)).toBe(first);
  });

  test("주소를 따라가면 주소의 값이 되고, 보이는 글이면 고른 것은 그대로", () => {
    const first = change(stock, start(stock, view()), { type: "pick", id: "a" });
    expect(change(stock, first, { type: "go", view: view({ board: "daily" }) })).toMatchObject({ board: "daily", year: 2026, picked: "c" });
    expect(change(stock, first, { type: "go", view: view({ mode: "map" }) })).toMatchObject({ mode: "map", picked: "a" });
  });
});

describe("글을 닫은 뒤", () => {
  const closed = (state: HomeState, id: string) => change(stock, state, { type: "closed", id });

  test("읽던 글이 목록에 있으면 골라지기만 한다", () => {
    const old = start(stock, view());
    expect(closed(old, "c")).toEqual({ ...old, picked: "c" });
  });

  test("다른 해의 글이면 그 해가 펼쳐진다", () => {
    expect(closed(start(stock, view({ year: 2025 })), "a")).toMatchObject({ year: 2026, picked: "a" });
    expect(closed(start(stock, view({ board: "date" })), "d")).toMatchObject({ board: "date", year: 2025, picked: "d" });
  });

  test("다른 게시판의 글이나 없는 글이면 아무것도 안 바뀐다", () => {
    const daily = start(stock, view({ board: "daily" }));
    expect(closed(daily, "a")).toBe(daily);
    expect(closed(daily, "nope")).toBe(daily);
  });
});
