import { dateParts } from "../lib/dates";
import type { Board, CountryId, ShelfPost } from "../lib/types";
import { HOME_COUNTRY, type Mode, type View } from "./address";

/** 첫 화면이 가진 자료. posts는 최신 날짜부터, 같은 날은 나중에 쓴 글부터다. */
export type Stock = {
  posts: ShelfPost[];
  boards: Board[];
  thisYear: number;
  /** 글을 쓴 곳의 나라. 장소를 모르거나 아직 지도가 없는 나라면 null */
  countryOf(id: string): CountryId | null;
};

/** 고른 것. year는 언제나 있는 해이고, picked는 보이는 글이다. 보이는 글이 없으면 null */
export type HomeState = View & { year: number; picked: string | null };

export type Change =
  | { type: "pick"; id: string }
  | { type: "mode"; mode: Mode }
  | { type: "year"; year: number }
  | { type: "country"; country: CountryId }
  | { type: "board"; board: string | null }
  /** 주소를 따라간다 */
  | { type: "go"; view: View }
  /** 글을 닫고 돌아왔다. id는 마지막으로 읽은 글 */
  | { type: "closed"; id: string };

const yearOf = (post: ShelfPost) => dateParts(post.date).year;

function inBoard({ posts, boards }: Stock, slug: string | null): ShelfPost[] {
  const board = boards.find((one) => one.slug === slug);
  return board ? posts.filter(({ boardId }) => boardId === board.id) : posts;
}

/** 그 게시판에 글이 있는 해. 새로운 해부터. 글이 없으면 올해 */
export function yearsOf(stock: Stock, board: string | null): number[] {
  const years = new Set(inBoard(stock, board).map(yearOf));
  return years.size > 0 ? [...years].sort((a, b) => b - a) : [stock.thisYear];
}

/** 달력은 고른 해의 글, 지도는 모든 해의 글. 어느 나라인지 모르는 글은 우리 나라에 넣어서, 목록에서 사라지는 글이 없게 한다. */
export function shownPosts(stock: Stock, { mode, board, year, country }: HomeState): ShelfPost[] {
  const posts = inBoard(stock, board);
  if (mode === "cal") return posts.filter((post) => yearOf(post) === year);
  return posts.filter(({ id }) => (stock.countryOf(id) ?? HOME_COUNTRY) === country);
}

/** 없는 게시판과 해, 보이지 않는 글을 고르고 있으면 있는 것으로 바꾼다. 바꿀 것이 없으면 같은 객체를 준다. */
export function settle(stock: Stock, state: HomeState): HomeState {
  const board = stock.boards.some(({ slug }) => slug === state.board) ? state.board : null;
  const years = yearsOf(stock, board);
  const year = years.includes(state.year) ? state.year : years[0]!;
  const next = { ...state, board, year };
  const shown = shownPosts(stock, next);
  next.picked = shown.some(({ id }) => id === state.picked) ? state.picked : (shown[0]?.id ?? null);
  return board === state.board && year === state.year && next.picked === state.picked ? state : next;
}

/** year가 0이면 없는 해라서 가장 최근 해가 된다. */
const follow = (stock: Stock, view: View, picked: string | null) => settle(stock, { ...view, year: view.year ?? 0, picked });

export const start = (stock: Stock, view: View): HomeState => follow(stock, view, null);

export function change(stock: Stock, state: HomeState, what: Change): HomeState {
  switch (what.type) {
    case "pick":
      return shownPosts(stock, state).some(({ id }) => id === what.id) ? { ...state, picked: what.id } : state;
    case "mode": {
      // 달력으로 돌아가면 고른 글이 있는 해를 펼친다.
      const picked = stock.posts.find(({ id }) => id === state.picked);
      return settle(stock, { ...state, mode: what.mode, year: what.mode === "cal" && picked ? yearOf(picked) : state.year });
    }
    case "year":
      return settle(stock, { ...state, year: what.year });
    case "country":
      return settle(stock, { ...state, country: what.country });
    case "board":
      return settle(stock, { ...state, board: what.board });
    case "go":
      return follow(stock, what.view, state.picked);
    case "closed": {
      const read = inBoard(stock, state.board).find(({ id }) => id === what.id);
      if (!read) return state;
      if (shownPosts(stock, state).includes(read)) return { ...state, picked: read.id };
      return { ...state, year: yearOf(read), country: stock.countryOf(read.id) ?? HOME_COUNTRY, picked: read.id };
    }
  }
}

/** 날짜마다 그날을 대신하는 글: 가장 나중에 쓴 글. except는 뺄 글의 id */
export function daysOf(posts: ShelfPost[], except?: string): Map<string, ShelfPost> {
  const days = new Map<string, ShelfPost>();
  for (const post of posts) if (post.id !== except && !days.has(post.date)) days.set(post.date, post);
  return days;
}

export type YearGroup = { year: number; months: { month: number; posts: ShelfPost[] }[] };

/** 목록의 묶음. 순서는 받은 그대로다. */
export function byYear(posts: ShelfPost[]): YearGroup[] {
  const groups: YearGroup[] = [];
  for (const post of posts) {
    const { year, month } = dateParts(post.date);
    if (groups.at(-1)?.year !== year) groups.push({ year, months: [] });
    const { months } = groups.at(-1)!;
    if (months.at(-1)?.month !== month) months.push({ month, posts: [] });
    months.at(-1)!.posts.push(post);
  }
  return groups;
}
