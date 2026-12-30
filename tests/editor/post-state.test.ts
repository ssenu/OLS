import { describe, expect, test } from "vitest";
import type { Draft } from "../../src/editor/draft";
import { hasWeather, isStaleWeather } from "../../src/editor/post-info";
import {
  attachPhotos,
  blockProblem,
  coverOf,
  insertBlocks,
  isBlank,
  isEmptyBlock,
  moveBlock,
  newBlock,
  publishProblems,
  startPost,
  toDraft,
  toPostInput,
  type EditorBlock,
  type PhotoSlot,
  type PostState,
} from "../../src/editor/post-state";
import { UploadError, type Upload } from "../../src/editor/upload";
import { postInputSchema } from "../../src/lib/post-schema";
import type { Board, Post } from "../../src/lib/types";

const id = (letter: string) => letter.repeat(22);
const saved = (letter: string): PhotoSlot => ({ id: id(letter), upload: null });
const uploading = (key: string): PhotoSlot => ({ id: null, upload: key });
const none: PhotoSlot = { id: null, upload: null };

const text = (blockId: string, value: string): EditorBlock => ({ id: blockId, type: "text", runs: value === "" ? [] : [{ text: value }] });
const heading = (blockId: string, value: string): EditorBlock => ({ id: blockId, type: "heading", text: value });
const photo = (blockId: string, slot: PhotoSlot, caption = ""): EditorBlock => ({ id: blockId, type: "photo", photos: [slot], caption });
const pair = (blockId: string, left: PhotoSlot, right: PhotoSlot): EditorBlock => ({ id: blockId, type: "pair", photos: [left, right] });

const boards: Board[] = [
  { id: "b1", slug: "date", name: "데이트", position: 0, showPins: true },
  { id: "b2", slug: "daily", name: "일상", position: 1, showPins: false },
];
const fresh = (): PostState => startPost({ initial: null, draft: null, boards, today: "2026-12-29" });
const withBlocks = (...blocks: EditorBlock[]): PostState => ({ ...fresh(), title: "제목", blocks });

const upload = (status: Upload["status"], letter?: string): Upload => ({
  file: new File([], "a.jpg"),
  status,
  progress: 0,
  photo: letter ? { id: id(letter), width: 4, height: 3 } : null,
  error: status === "failed" ? new UploadError("retry", "문제가 생겼어요") : null,
});

const post: Post = {
  id: "post1",
  author: "someone",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-02T00:00:00.000Z",
  boardId: "b2",
  title: "첫눈",
  date: "2026-12-01",
  time: "night",
  weather: "snow",
  temp: -1,
  place: { name: "경의선숲길", lat: 37.5, lng: 126.9 },
  song: { videoId: "abcdefghijk", title: "눈사람", artist: "정승환", start: 5, end: 65 },
  blocks: [
    { id: "t", type: "text", runs: [{ text: "가\n" }, { text: "나", bold: true }] },
    { id: "p", type: "photo", photoId: id("a"), caption: "창가" },
    { id: "d", type: "divider" },
    { id: "w", type: "pair", photoIds: [id("b"), id("c")] },
    { id: "h", type: "heading", text: "돌아오는 길" },
  ],
  coverPhotoId: id("b"),
};

describe("시작", () => {
  test("새 글은 오늘의 맑은 낮이고, 빈 글 조각 하나가 있다", () => {
    const state = fresh();
    expect(state).toMatchObject({ title: "", boardId: "b1", date: "2026-12-29", time: "day", weather: null, weatherMode: "auto", baseUpdatedAt: null });
    expect(state.blocks).toEqual([{ id: expect.stringMatching(/^[A-Za-z0-9_-]{1,40}$/), type: "text", runs: [] }]);
    expect(isBlank(state)).toBe(true);
    // 게시판이 하나도 없어도 열린다.
    expect(startPost({ initial: null, draft: null, boards: [], today: "2026-12-29" }).boardId).toBe("");
  });

  test("있는 글을 고칠 때는 그 글에서 시작하고, 손대지 않으면 그대로 저장된다", () => {
    const state = startPost({ initial: post, draft: null, boards, today: "2026-12-29" });
    expect(state.baseUpdatedAt).toBe(post.updatedAt);
    const { id: _id, author: _author, createdAt: _createdAt, updatedAt: _updatedAt, ...input } = post;
    expect(toPostInput(state)).toEqual(input);
  });

  test("보관본이 있으면 그것이 먼저다", () => {
    const edited = { ...startPost({ initial: post, draft: null, boards, today: "2026-12-29" }), title: "고친 제목", weatherMode: "auto" as const };
    const draft = toDraft(edited, "2026-12-29T00:00:00.000Z");
    // 그 사이 다른 사람이 글을 고쳤어도, 내가 고치기 시작한 글을 기억한다.
    const newer = { ...post, title: "다른 사람이 고친 제목", updatedAt: "2026-12-20T00:00:00.000Z" };
    expect(startPost({ initial: newer, draft, boards, today: "2026-12-29" })).toEqual(edited);
  });
});

describe("시간대", () => {
  test("새 글의 시간대는 낮", () => expect(toPostInput(fresh()).time).toBe("day"));

  test("밤으로 저장된 글을 고쳐도 시간대는 밤 그대로 저장된다", () => {
    const state = startPost({ initial: post, draft: null, boards, today: "2026-12-29" });
    expect(toPostInput({ ...state, date: "2026-12-03", weather: "clear" }).time).toBe("night");
  });

  test("시간대가 밤인 옛 보관본을 열어도 날씨를 다시 묻지 않고 그대로다", () => {
    const path = "/api/weather?lat=37.5&lng=126.9&date=2026-12-01&time=night";
    const old: Draft = { ...toDraft({ ...fresh(), date: "2026-12-01", time: "night", place: post.place, weather: "snow", temp: -4 }, "x"), weatherFrom: path };
    const state = startPost({ initial: null, draft: old, boards, today: "2026-12-29" });
    expect(isStaleWeather(state)).toBe(false);
    expect(hasWeather(state)).toBe(true);
    expect(toPostInput(state)).toMatchObject({ time: "night", weather: "snow", temp: -4 });
  });
});

test("날짜를 지운 채 두었던 옛 보관본은 원래 날짜나 오늘에서 다시 시작한다", () => {
  const old = toDraft({ ...fresh(), date: "" }, "x");
  expect(startPost({ initial: null, draft: old, boards, today: "2026-12-29" }).date).toBe("2026-12-29");
  expect(startPost({ initial: post, draft: old, boards, today: "2026-12-29" }).date).toBe(post.date);
});

describe("글의 id", () => {
  test("새 글은 시작할 때 서버와 같은 모양의 id를 얻고, 보관본에서 이어 써도 그대로다", () => {
    const state = { ...fresh(), title: "제목" };
    expect(state.postId).toMatch(/^[0-9A-Za-z]{10}$/);
    expect(fresh().postId).not.toBe(state.postId);
    const draft = toDraft(state, "2026-12-29T00:00:00.000Z");
    expect(startPost({ initial: null, draft, boards, today: "2027-01-01" }).postId).toBe(state.postId);
    // id가 없는 보관본이면 새로 만든다.
    expect(startPost({ initial: null, draft: { ...draft, postId: undefined }, boards, today: "2027-01-01" }).postId).toMatch(/^[0-9A-Za-z]{10}$/);
  });

  test("고치는 글은 그 글의 id", () => {
    const state = startPost({ initial: post, draft: null, boards, today: "2026-12-29" });
    expect(state.postId).toBe("post1");
    expect(startPost({ initial: post, draft: { ...toDraft(state, "x"), postId: undefined }, boards, today: "2026-12-29" }).postId).toBe("post1");
  });
});

describe("보관", () => {
  test("올라간 사진만 남고, 설명과 빈 자리는 그대로 돌아온다", () => {
    const state = withBlocks(photo("1", saved("a"), "창가"), photo("2", uploading("u1"), "아직"), pair("3", uploading("u2"), saved("b")), heading("4", ""), text("5", "끝\n"));
    const draft: Draft = JSON.parse(JSON.stringify(toDraft(state, "2026-12-29T00:00:00.000Z")));
    expect(startPost({ initial: null, draft, boards, today: "2027-01-01" })).toEqual({
      ...state,
      blocks: [photo("1", saved("a"), "창가"), photo("2", none, "아직"), pair("3", none, saved("b")), heading("4", ""), text("5", "끝\n")],
    });
  });

  test("아무것도 안 쓴 글은 빈 글이다", () => {
    expect(isBlank({ ...withBlocks(text("1", " \n"), heading("2", " "), pair("3", none, none), { id: "4", type: "divider" }), title: "  " })).toBe(true);
    // 아직 올라가지 않은 사진은 보관할 수 없다.
    expect(isBlank({ ...withBlocks(photo("1", uploading("u1"))), title: "" })).toBe(true);
    expect(isBlank({ ...fresh(), title: "제" })).toBe(false);
    expect(isBlank({ ...fresh(), weather: "rain" })).toBe(false);
    expect(isBlank({ ...fresh(), place: post.place })).toBe(false);
    expect(isBlank({ ...fresh(), song: post.song })).toBe(false);
    for (const block of [text("1", "가"), heading("1", "가"), photo("1", saved("a")), photo("1", none, "설명"), pair("1", none, saved("a"))])
      expect(isBlank({ ...withBlocks(block), title: "" })).toBe(false);
  });
});

describe("저장할 글", () => {
  test("빈 글과 빈 소제목은 빠지고, 한 장뿐인 나란히는 사진 한 장이 된다", () => {
    const state = withBlocks(
      text("1", ""),
      text("2", " \n\n"),
      text("3", "글\n\n끝  "),
      heading("4", "  "),
      heading("5", "소제목"),
      { id: "6", type: "divider" },
      photo("7", saved("a"), "창가"),
      pair("8", saved("b"), saved("c")),
      pair("9", none, saved("d")),
      pair("10", saved("e"), none),
      pair("11", none, none),
      photo("12", none),
    );
    const input = toPostInput(state);
    expect(input.blocks).toEqual([
      { id: "3", type: "text", runs: [{ text: "글\n\n끝  " }] },
      { id: "5", type: "heading", text: "소제목" },
      { id: "6", type: "divider" },
      { id: "7", type: "photo", photoId: id("a"), caption: "창가" },
      { id: "8", type: "pair", photoIds: [id("b"), id("c")] },
      { id: "9", type: "photo", photoId: id("d"), caption: "" },
      { id: "10", type: "photo", photoId: id("e"), caption: "" },
    ]);
    for (const ours of ["weatherMode", "weatherFrom", "baseUpdatedAt", "typed", "postId"]) expect(input).not.toHaveProperty(ours);
    expect(postInputSchema.safeParse(input).data).toEqual(input);
  });

  test("지운 사진은 대표 사진으로 남지 않는다", () => {
    expect(toPostInput({ ...withBlocks(photo("1", saved("a"))), coverPhotoId: id("a") }).coverPhotoId).toBe(id("a"));
    expect(toPostInput({ ...withBlocks(photo("1", saved("a"))), coverPhotoId: id("b") }).coverPhotoId).toBeNull();
  });
});

describe("조각", () => {
  const list = [text("1", ""), text("2", ""), text("3", "")];
  const ids = (blocks: EditorBlock[]) => blocks.map((block) => block.id).join("");

  test("끼워 넣기", () => {
    expect(ids(insertBlocks(list, [text("8", ""), text("9", "")], "2"))).toBe("18923");
    expect(ids(insertBlocks(list, [text("9", "")], "1"))).toBe("9123");
    expect(ids(insertBlocks(list, [text("9", "")], null))).toBe("1239");
    // 그 사이 지워진 조각 앞이면 끝에
    expect(ids(insertBlocks(list, [text("9", "")], "없음"))).toBe("1239");
  });

  test("옮기기", () => {
    expect(ids(moveBlock(list, "1", 1))).toBe("213");
    expect(ids(moveBlock(list, "3", 0))).toBe("312");
    // 옮길 곳이 없으면 같은 목록이다.
    expect(moveBlock(list, "1", -1)).toBe(list);
    expect(moveBlock(list, "3", 3)).toBe(list);
    expect(moveBlock(list, "없음", 1)).toBe(list);
  });

  test("지울 때 묻지 않아도 되는 빈 조각", () => {
    expect((["text", "heading", "divider", "photo", "pair"] as const).map((type) => isEmptyBlock(newBlock(type)))).toEqual([true, true, true, true, true]);
    for (const block of [text("1", "가"), heading("1", "가"), photo("1", uploading("u1")), photo("1", none, "설명"), pair("1", saved("a"), none)])
      expect(isEmptyBlock(block)).toBe(false);
  });

  test("새 조각의 ID는 서버가 받는 모양이고 겹치지 않는다", () => {
    const made = Array.from({ length: 300 }, () => newBlock("text").id);
    expect(new Set(made).size).toBe(300);
    for (const blockId of made) expect(blockId).toMatch(/^[A-Za-z0-9_-]{1,40}$/);
  });

  test("다 올라간 사진이 제 조각에 들어간다", () => {
    const blocks = [photo("1", uploading("u1"), "창가"), pair("2", uploading("u2"), saved("z")), text("3", "가")];
    const uploads = new Map([
      ["u1", upload("done", "a")],
      ["u2", upload("sending")],
    ]);
    const attached = attachPhotos(blocks, uploads);
    // 서버의 사진이 보일 때까지는 미리보기를 쓰므로 upload는 남는다.
    expect(attached).toEqual([photo("1", { id: id("a"), upload: "u1" }, "창가"), blocks[1], blocks[2]]);
    expect(attached[1]).toBe(blocks[1]);
    // 더 넣을 것이 없으면 같은 목록이라서 다시 보관하지 않는다.
    expect(attachPhotos(attached, uploads)).toBe(attached);
  });
});

describe("올리기를 막는 까닭", () => {
  const problems = (state: PostState, uploads: Record<string, Upload> = {}, missing: string[] = []) =>
    publishProblems(state, new Map(Object.entries(uploads)), new Set(missing));

  test("사진이 다 있으면 막지 않는다. 제목이 없는 것은 따로 본다", () => {
    expect(problems(withBlocks(photo("1", saved("a")), pair("2", saved("b"), none), text("3", "")))).toEqual([]);
    expect(problems(fresh())).toEqual([]);
  });

  test("올리는 중, 실패, 없어진 사진, 안 고른 사진", () => {
    const state = withBlocks(photo("1", uploading("u1")), pair("2", uploading("u2"), uploading("u3")), photo("3", saved("a")), photo("4", none, "설명"), pair("5", none, none));
    const uploads = { u1: upload("sending"), u2: upload("waiting"), u3: upload("failed") };
    expect(problems(state, uploads, [id("a"), id("x")])).toEqual([
      "사진 2장을 올리는 중이에요",
      "올리지 못한 사진이 1장 있어요",
      "찾을 수 없는 사진이 1장 있어요",
      "사진을 고르지 않은 조각이 2개 있어요",
    ]);
  });

  test("한도를 넘으면 얼마나 넘었는지", () => {
    const long = (length: number) => "가".repeat(length);
    expect(problems({ ...withBlocks(), title: ` ${long(100)} ` })).toEqual([]);
    expect(problems({ ...withBlocks(), title: long(101) })).toEqual(["제목은 100자까지 쓸 수 있어요 (지금 101자)"]);
    expect(blockProblem(text("1", long(20_000)))).toBeNull();
    expect(blockProblem(text("1", long(20_001)))).toBe("글 조각 하나는 20,000자까지 쓸 수 있어요 (지금 20,001자)");
    expect(blockProblem(heading("1", long(100)))).toBeNull();
    expect(blockProblem(heading("1", long(101)))).toBe("소제목은 100자까지 쓸 수 있어요 (지금 101자)");
    expect(blockProblem(photo("1", saved("a"), long(201)))).toBe("사진 설명은 200자까지 쓸 수 있어요 (지금 201자)");
    const patches = Array.from({ length: 2001 }, (_, n) => (n % 2 ? { text: "가", bold: true as const } : { text: "나" }));
    expect(blockProblem({ id: "1", type: "text", runs: patches })).toBe("글 조각 하나에 꾸밈이 너무 많아요");
    expect(problems(withBlocks(heading("1", long(101)), heading("2", long(101)), text("3", "가")))).toEqual(["소제목은 100자까지 쓸 수 있어요 (지금 101자)"]);
  });
});

describe("대표 사진", () => {
  const photo = (id: string, photoId: string | null) => ({ id, type: "photo" as const, caption: "", photos: [{ id: photoId, upload: null }] as [{ id: string | null; upload: null }] });
  const blocks = [photo("1", null), photo("2", "가"), photo("3", "나")];
  const none = new Set<string>();

  test("고르기 전에는, 그리고 고른 사진이 글에서 빠지면 첫 사진", () => {
    expect(coverOf({ blocks, coverPhotoId: null }, none)).toBe("가");
    expect(coverOf({ blocks, coverPhotoId: "나" }, none)).toBe("나");
    expect(coverOf({ blocks, coverPhotoId: "지운 사진" }, none)).toBe("가");
    expect(coverOf({ blocks: [], coverPhotoId: "나" }, none)).toBeNull();
  });

  test("서버에서 찾을 수 없던 사진은 대표가 아니다", () => {
    expect(coverOf({ blocks, coverPhotoId: null }, new Set(["가"]))).toBe("나");
    expect(coverOf({ blocks, coverPhotoId: "나" }, new Set(["나"]))).toBe("가");
  });
});
