import { beforeEach, describe, expect, test } from "vitest";
import { createBoard, deleteBoard, listBoards, reorderBoards, updateBoard } from "../../src/server/boards";
import { openDb, setDb } from "../../src/server/db";
import { createPost } from "../../src/server/posts";
import { getIntro, setIntro } from "../../src/server/settings";
import type { Board, PostInput } from "../../src/lib/types";

let date: Board;
let daily: Board;

beforeEach(() => {
  setDb(openDb(":memory:"));
  [date, daily] = listBoards() as [Board, Board];
});

const input = (boardId: string): PostInput => ({
  boardId,
  title: "제목",
  date: "2026-12-01",
  time: "day",
  weather: null,
  temp: null,
  place: null,
  song: null,
  blocks: [],
  coverPhotoId: null,
});

const created = (name: string, showPins = false) => createBoard({ name, showPins }) as Board;
const names = () => listBoards().map((b) => b.name);

describe("게시판", () => {
  test("처음에는 데이트(핀 켬)와 일상(핀 끔)", () =>
    expect(listBoards().map((b) => [b.slug, b.name, b.showPins])).toEqual([
      ["date", "데이트", true],
      ["daily", "일상", false],
    ]));

  test("새 게시판은 맨 뒤에 붙고 주소용 이름은 영숫자 8자", () => {
    const trip = created("  여행 ", true);
    expect(trip).toMatchObject({ name: "여행", showPins: true });
    expect(trip.id).toMatch(/^[A-Za-z0-9]{10}$/);
    expect(trip.slug).toMatch(/^[A-Za-z0-9]{8}$/);
    expect(listBoards().at(-1)).toEqual(trip);
    expect(trip.position).toBeGreaterThan(daily.position);
  });

  test("앞뒤 공백을 뺀 이름이 같으면 만들 수 없다", () => {
    expect(createBoard({ name: " 데이트 ", showPins: false })).toBe("duplicate");
    expect(names()).toEqual(["데이트", "일상"]);
  });

  test("이름을 바꿔도 주소용 이름은 그대로", () =>
    expect(updateBoard(date.id, { name: "둘이서" })).toMatchObject({ slug: "date", name: "둘이서", showPins: true }));

  test("핀 표시만 바꿀 수 있다", () => {
    expect(updateBoard(daily.id, { showPins: true })).toMatchObject({ name: "일상", showPins: true });
    expect(listBoards()[1]!.showPins).toBe(true);
  });

  test("다른 게시판의 이름으로는 못 바꾸고, 자기 이름은 그대로 둘 수 있다", () => {
    expect(updateBoard(daily.id, { name: " 데이트", showPins: true })).toBe("duplicate");
    expect(listBoards()[1]).toEqual(daily);
    expect(updateBoard(daily.id, { name: "일상 " })).toEqual(daily);
  });

  test("없는 게시판은 고칠 수도 지울 수도 없다", () => {
    expect(updateBoard("nope", { name: "x" })).toBe("not-found");
    expect(deleteBoard("nope")).toBe("not-found");
  });

  test("빈 게시판은 지운다", () => {
    expect(deleteBoard(daily.id)).toBe("ok");
    expect(names()).toEqual(["데이트"]);
  });

  test("글이 있는 게시판은 지울 수 없다", () => {
    createPost(input(date.id), "a");
    expect(deleteBoard(date.id)).toBe("has-posts");
    expect(names()).toEqual(["데이트", "일상"]);
  });

  test("순서를 바꾼다", () => {
    const trip = created("여행");
    reorderBoards([trip.id, daily.id, date.id]);
    expect(names()).toEqual(["여행", "일상", "데이트"]);
  });

  test("모르는 ID는 무시하고, 빠진 게시판은 원래 순서대로 뒤에 온다", () => {
    created("여행");
    const food = created("맛집");
    reorderBoards(["nope", food.id, food.id]);
    expect(names()).toEqual(["맛집", "데이트", "일상", "여행"]);
    expect(listBoards().map((b) => b.position)).toEqual([0, 1, 2, 3]);
  });
});

describe("소개 글", () => {
  test("처음에는 기본 소개 글", () => expect(getIntro()).toBe("함께 걸은 날들을\n지도 위에 하나씩 남겨요."));

  test("고치면 그 글을, 비우면 빈 글을 돌려준다", () => {
    setIntro("처음");
    setIntro("다시");
    expect(getIntro()).toBe("다시");
    setIntro("");
    expect(getIntro()).toBe("");
  });
});
