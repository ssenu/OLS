import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { listBoards } from "../../src/server/boards";
import { openDb, setDb } from "../../src/server/db";
import { createPost, deletePost, getPost, listPins, listPosts, listShelf, listSpots, neighbors, updatePost, usedPhotoIds } from "../../src/server/posts";
import type { Block, Board, Post, PostInput } from "../../src/lib/types";

let date: Board;
let daily: Board;

beforeEach(() => {
  setDb(openDb(":memory:"));
  [date, daily] = listBoards() as [Board, Board];
});
afterEach(() => {
  vi.useRealTimers();
});

const place = { name: "서울숲", lat: 37.5443, lng: 127.0374 };
const input = (over: Partial<PostInput> = {}): PostInput => ({
  boardId: date.id,
  title: "제목",
  date: "2026-12-01",
  time: "day",
  weather: null,
  temp: null,
  place: null,
  song: null,
  blocks: [],
  coverPhotoId: null,
  ...over,
});

const text = (...runs: string[]): Block => ({ id: "t", type: "text", runs: runs.map((t) => ({ text: t })) });
const photo = (photoId: string): Block => ({ id: `p-${photoId}`, type: "photo", photoId, caption: "" });
const pair = (a: string, b: string): Block => ({ id: `q-${a}`, type: "pair", photoIds: [a, b] });
/** 목록과 이전/다음 글에 보이는 만큼의 요약 */
const brief = ({ id, boardId, title, date, weather, temp, place }: Post, cover: string | null = null) => ({ id, boardId, title, date, weather, temp, place: place?.name ?? null, cover });
const ids = (items: { id: string }[]) => items.map((p) => p.id);

describe("저장하고 읽기", () => {
  test("적은 값이 그대로 돌아온다", () => {
    const full = input({
      weather: "snow",
      temp: -3,
      time: "night",
      place,
      song: { videoId: "abc", title: "노래", artist: "가수", start: 30, end: null },
      blocks: [
        { id: "h", type: "heading", text: "소제목" },
        { id: "t", type: "text", runs: [{ text: "굵게", bold: true }, { text: "\n보통" }] },
        photo("a"),
        pair("b", "c"),
        { id: "d", type: "divider" },
      ],
      coverPhotoId: "b",
    });
    const post = createPost(full, "one");
    expect(post).toEqual({ ...full, id: post.id, author: "one", createdAt: post.createdAt, updatedAt: post.createdAt });
    expect(post.id).toMatch(/^[A-Za-z0-9]{10}$/);
    expect(new Date(post.createdAt).toISOString()).toBe(post.createdAt);
    expect(getPost(post.id)).toEqual(post);
  });

  test("비운 값은 null로 돌아온다", () => {
    const post = createPost(input(), "a");
    expect(getPost(post.id)).toMatchObject({ weather: null, temp: null, place: null, song: null, coverPhotoId: null, blocks: [] });
  });

  test("없는 글은 null", () => expect(getPost("nope")).toBeNull());
});

describe("고치기", () => {
  test("고친 값을 저장하고 작성자와 만든 시각은 그대로", () => {
    const p = createPost(input(), "a");
    const next = updatePost(p.id, input({ boardId: daily.id, title: "새 제목", place }), p.updatedAt) as Post;
    expect(next).toMatchObject({ boardId: daily.id, title: "새 제목", place, author: "a", createdAt: p.createdAt });
    expect(getPost(p.id)).toEqual(next);
  });

  test("시계가 멈춰 있어도 고친 시각은 항상 커진다", () => {
    vi.useFakeTimers({ now: new Date("2026-12-01T00:00:00.000Z") });
    const p = createPost(input(), "a");
    const first = updatePost(p.id, input(), p.updatedAt) as Post;
    const second = updatePost(p.id, input(), first.updatedAt) as Post;
    expect(first.updatedAt > p.updatedAt).toBe(true);
    expect(second.updatedAt > first.updatedAt).toBe(true);
  });

  test("그 사이 고쳐진 글은 덮지 않는다", () => {
    const p = createPost(input(), "a");
    updatePost(p.id, input({ title: "먼저" }), p.updatedAt);
    expect(updatePost(p.id, input({ title: "나중" }), p.updatedAt)).toBe("conflict");
    expect(getPost(p.id)!.title).toBe("먼저");
  });

  test("없는 글은 고칠 수 없다", () => expect(updatePost("nope", input(), "2026-12-01T00:00:00.000Z")).toBe("not-found"));
});

describe("지우기", () => {
  test("글을 지우고 쓰던 사진을 돌려준다", () => {
    const p = createPost(input({ blocks: [photo("a"), pair("b", "c"), photo("a")], coverPhotoId: "d" }), "a");
    const result = deletePost(p.id) as { photoIds: string[] };
    expect(result.photoIds.sort()).toEqual(["a", "b", "c", "d"]);
    expect(getPost(p.id)).toBeNull();
  });

  test("다른 글에서도 쓰는 사진은 빼고 돌려준다", () => {
    const p = createPost(input({ blocks: [photo("a"), pair("b", "c"), photo("d")] }), "a");
    createPost(input({ blocks: [photo("a"), pair("x", "b")], coverPhotoId: "c" }), "a");
    expect(deletePost(p.id)).toEqual({ photoIds: ["d"] });
  });

  test("없는 글은 지울 수 없다", () => expect(deletePost("nope")).toBe("not-found"));

  test("쓰는 사진은 사진 조각, 두 장 조각, 대표 사진을 모두 센다", () => {
    createPost(input({ blocks: [photo("a"), pair("b", "c"), text("글")] }), "a");
    createPost(input({ coverPhotoId: "d" }), "a");
    expect(usedPhotoIds()).toEqual(new Set(["a", "b", "c", "d"]));
  });
});

describe("목록", () => {
  test("최신 날짜순, 같은 날은 나중에 쓴 글 먼저, 이어 읽기", () => {
    vi.useFakeTimers({ now: new Date("2026-12-02T00:00:00.000Z") }); // 모두 같은 순간에 써도 순서가 남아야 한다
    const newer = [1, 2, 3].map(() => createPost(input({ date: "2026-12-01" }), "a"));
    const older = Array.from({ length: 11 }, () => createPost(input({ date: "2026-11-01" }), "a"));
    const a = listPosts({});
    expect(a.items).toHaveLength(12);
    const b = listPosts({ cursor: a.next! });
    expect(b.items).toHaveLength(2);
    expect(b.next).toBeNull();
    expect(ids([...a.items, ...b.items])).toEqual(ids([...newer.reverse(), ...older.reverse()]));
  });

  test("딱 limit만큼이면 다음이 없다", () => {
    createPost(input(), "a");
    createPost(input(), "a");
    expect(listPosts({ limit: 2 }).next).toBeNull();
    expect(listPosts({ limit: 1 }).next).not.toBeNull();
  });

  test("읽을 수 없는 이어 읽기 값이면 첫 쪽", () => {
    const p = createPost(input(), "a");
    for (const cursor of ["", "!!!", Buffer.from("{}").toString("base64url"), Buffer.from("[1,2,3]").toString("base64url")]) {
      expect(ids(listPosts({ cursor }).items)).toEqual([p.id]);
    }
  });

  test("게시판으로 거르고, 없는 게시판은 빈 목록", () => {
    createPost(input(), "a");
    const d = createPost(input({ boardId: daily.id }), "a");
    expect(ids(listPosts({ boardId: daily.id }).items)).toEqual([d.id]);
    expect(listPosts({ boardId: "nope" })).toEqual({ items: [], next: null });
    expect(listPosts({ boardId: "" })).toEqual({ items: [], next: null });
  });

  test("요약에는 목록에 필요한 값만 담는다", () => {
    const p = createPost(input({ weather: "rain", temp: 12, place, blocks: [text("안녕")] }), "a");
    expect(listPosts({}).items[0]).toEqual({
      id: p.id,
      boardId: date.id,
      boardName: "데이트",
      title: "제목",
      date: "2026-12-01",
      time: "day",
      weather: "rain",
      temp: 12,
      // 좌표는 핀에만 있다. 핀을 끈 게시판의 정확한 곳을 목록에서 읽을 수 없어야 한다.
      place: { name: "서울숲" },
      song: null,
      cover: null,
      excerpt: "안녕",
    });
  });

  test("대표 사진을 안 고르면 첫 사진", () => {
    createPost(input({ blocks: [text("글"), photo("photo1"), photo("photo2")] }), "a");
    expect(listPosts({}).items[0]!.cover).toBe("photo1");
  });

  test("첫 사진이 두 장 조각이면 왼쪽 사진", () => {
    createPost(input({ blocks: [pair("left", "right"), photo("z")] }), "a");
    expect(listPosts({}).items[0]!.cover).toBe("left");
  });

  test("고른 대표 사진이 먼저", () => {
    createPost(input({ blocks: [photo("photo1"), photo("photo2")], coverPhotoId: "photo2" }), "a");
    expect(listPosts({}).items[0]!.cover).toBe("photo2");
  });
});

describe("미리보기", () => {
  const excerpt = (...blocks: Block[]) => {
    createPost(input({ blocks }), "a");
    return listPosts({}).items[0]!.excerpt;
  };

  test("첫 글 조각에서 120자까지", () => {
    const result = excerpt({ id: "h", type: "heading", text: "소제목" }, text("가".repeat(100), "나".repeat(100)), text("다"));
    expect(result).toBe("가".repeat(100) + "나".repeat(20));
    expect(result).toHaveLength(120);
  });

  test("줄바꿈은 빈칸으로", () => expect(excerpt(text("하나\n둘", "\r\n셋"))).toBe("하나 둘 셋"));

  test("이모지는 중간에서 자르지 않는다", () => {
    const family = "👨‍👩‍👧";
    expect(excerpt(text("a".repeat(119) + family + "뒤"))).toBe("a".repeat(119) + family);
  });

  test("글 조각이 없으면 빈 글", () => expect(excerpt(photo("a"))).toBe(""));
});

describe("이전 글과 다음 글", () => {
  test("이전 글은 더 오래된 글, 다음 글은 더 최근 글 (게시판과 상관없이)", () => {
    const mid = createPost(input({ date: "2026-11-02", title: "가운데" }), "a");
    const recent = createPost(input({ date: "2026-11-03", title: "최근", boardId: daily.id }), "a");
    const old = createPost(input({ date: "2026-11-01", title: "옛날" }), "a");
    expect(neighbors(mid.id)).toEqual({ prev: brief(old), next: brief(recent) });
    expect(neighbors(recent.id)).toEqual({ prev: brief(mid), next: null });
    expect(neighbors(old.id)).toEqual({ prev: null, next: brief(mid) });
  });

  test("같은 날은 쓴 순서를 따른다", () => {
    vi.useFakeTimers({ now: new Date("2026-12-02T00:00:00.000Z") });
    const [first, second, third] = ["1", "2", "3"].map((title) => createPost(input({ title }), "a"));
    expect(neighbors(second!.id)).toEqual({ prev: brief(first!), next: brief(third!) });
  });

  test("사진, 장소, 날씨까지 준다", () => {
    const old = createPost(input({ date: "2026-11-01", place, weather: "snow", temp: -3, blocks: [photo("a"), photo("b")] }), "a");
    const recent = createPost(input({ date: "2026-11-02" }), "a");
    expect(neighbors(recent.id).prev).toEqual(brief(old, "a"));
    expect(neighbors(recent.id).prev).toMatchObject({ place: "서울숲", weather: "snow", temp: -3 });
  });

  test("없는 글은 둘 다 없음", () => expect(neighbors("nope")).toEqual({ prev: null, next: null }));
});

describe("지도 핀", () => {
  test("핀은 켜진 게시판의 장소 있는 글만", () => {
    const withPlace = createPost(input({ place }), "a");
    createPost(input(), "a");
    createPost(input({ boardId: daily.id, place }), "a");
    expect(ids(listPins())).toEqual([withPlace.id]);
    expect(listPins()[0]).toMatchObject({ place, boardName: "데이트" });
  });

  test("목록과 같은 순서이고 개수 제한이 없다", () => {
    const old = createPost(input({ place, date: "2026-11-01" }), "a");
    for (let i = 0; i < 13; i++) createPost(input({ place }), "a");
    expect(listPins()).toHaveLength(14);
    expect(listPins().at(-1)!.id).toBe(old.id);
  });
});

describe("첫 화면의 목록", () => {
  test("모든 글을 최신 날짜순, 같은 날은 나중에 쓴 글 먼저", () => {
    const old = createPost(input({ date: "2025-11-01", boardId: daily.id }), "a");
    const many = Array.from({ length: 13 }, () => createPost(input(), "a"));
    expect(ids(listShelf())).toEqual([...ids(many).reverse(), old.id]);
  });

  test("사진, 제목, 날짜, 장소 이름, 날씨만 준다. 좌표, 쓴 사람, 본문은 없다", () => {
    const post = createPost(input({ place, weather: "rain", temp: 12, blocks: [text("본문 글"), photo("a"), photo("b")], coverPhotoId: "b" }), "writer-id");
    expect(listShelf()).toEqual([brief(post, "b")]);
    expect(JSON.stringify(listShelf())).not.toMatch(/writer-id|본문 글|37\.5443|lat|lng|author/);
  });

  test("좌표는 핀을 켠 게시판의, 장소가 있는 글만", () => {
    const pinned = createPost(input({ place }), "a");
    createPost(input(), "a");
    createPost(input({ boardId: daily.id, place }), "a");
    expect(listSpots()).toEqual([{ id: pinned.id, lat: place.lat, lng: place.lng }]);
  });
});
