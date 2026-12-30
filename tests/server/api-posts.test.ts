import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { DELETE, PUT } from "../../src/app/api/posts/[id]/route";
import { GET, POST } from "../../src/app/api/posts/route";
import { latestAllowedDate } from "../../src/lib/dates";
import type { Board } from "../../src/lib/types";
import { listBoards, updateBoard } from "../../src/server/boards";
import { db, openDb, setDb } from "../../src/server/db";
import { photosExist, savePhoto } from "../../src/server/photos";
import * as photoFiles from "../../src/server/photo-files";
import { getPost, listPosts } from "../../src/server/posts";
import { answer, cookie, padded, send, SITE, testEnv } from "./api-helpers";

// Windows에서는 libvips가 읽은 파일을 붙들고 있으면 시험 폴더를 지울 수 없다.
sharp.cache(false);

const dataDir = mkdtempSync(join(tmpdir(), "ols-api-posts-"));
const MB = 1024 * 1024;

let date: Board;
let daily: Board;

beforeAll(() => {
  Object.assign(process.env, testEnv, { OLS_DATA_DIR: dataDir });
});
beforeEach(() => {
  setDb(openDb(":memory:"));
  [date, daily] = listBoards() as [Board, Board];
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

const place = { name: "서울숲", lat: 37.5443, lng: 127.0374 };
const song = { videoId: "abcdefghijk", title: "노래", artist: "가수", start: null, end: null };
const missing = "A".repeat(22);

type Over = Record<string, unknown>;
const input = (over: Over = {}) => ({
  boardId: daily.id,
  title: "제목",
  date: "2026-12-01",
  time: "day",
  weather: null,
  temp: null,
  place: null,
  song: null,
  blocks: [] as unknown[],
  coverPhotoId: null,
  ...over,
});

const create = async (over: Over = {}) => answer(await send(POST, "POST", input(over))) as Promise<{ status: number; error?: string; id: string }>;
const made = async (over: Over = {}) => {
  const res = await create(over);
  expect(res).toMatchObject({ status: 201 });
  return res.id;
};
const put = async (id: string, over: Over = {}) =>
  answer(await send(PUT, "PUT", { ...input(), expectedUpdatedAt: getPost(id)?.updatedAt, ...over }, { id })) as Promise<{
    status: number;
    error?: string;
    id: string;
    updatedAt: string;
  }>;
const remove = (id: string) => send(DELETE, "DELETE", undefined, { id });

const allowed = async (over: Over) => expect(await create(over), JSON.stringify(over).slice(0, 200)).toMatchObject({ status: 201 });
const refused = async (over: Over, error: string | RegExp = /[가-힣]/) => {
  const res = await create(over);
  const label = JSON.stringify(over).slice(0, 200);
  expect(res.status, label).toBe(400);
  if (typeof error === "string") expect(res.error, label).toBe(error);
  else expect(res.error, label).toMatch(error);
  expect(listPosts({}).items, label).toEqual([]);
};

const newPhoto = async () => {
  const bytes = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#c84" } }).jpeg().toBuffer();
  const saved = await savePhoto(bytes);
  if (typeof saved === "string") throw new Error(saved);
  return saved.id;
};
const filesOf = (id: string) => ["view", "thumb"].map((size) => existsSync(join(dataDir, "photos", `${id}-${size}.webp`)));

const text = (runs: unknown[], id = "t") => ({ id, type: "text", runs });
const heading = (value: string, id = "h") => ({ id, type: "heading", text: value });
const photo = (photoId: string, caption = "", id = "p") => ({ id, type: "photo", photoId, caption });
const pair = (a: string, b: string, id = "q") => ({ id, type: "pair", photoIds: [a, b] });
const dividers = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `d${i}`, type: "divider" }));

describe("글 쓰기", () => {
  test("201과 ID, 적은 값과 글쓴이가 저장된다", async () => {
    const a = await newPhoto();
    const full = input({
      boardId: date.id,
      weather: "rain",
      temp: 3.5,
      time: "sunset",
      place,
      song: { ...song, start: 30, end: 50 },
      blocks: [heading("소제목"), text([{ text: "굵게", bold: true }, { text: "\n보통" }]), photo(a, "설명"), { id: "d", type: "divider" }],
      coverPhotoId: a,
    });
    const res = await send(POST, "POST", full);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toEqual({ id: expect.any(String) });
    expect(getPost(body.id)).toMatchObject({ ...full, author: "one" });
  });
  test("핀 켜진 게시판은 장소가 필수, 꺼진 게시판은 선택", async () => {
    expect(await create({ boardId: date.id })).toMatchObject({ status: 400, error: "이 게시판은 장소가 필요해요" });
    await allowed({ boardId: daily.id });
    await allowed({ boardId: date.id, place });
  });
  test("없는 게시판은 거절", () => refused({ boardId: "nope" }, "게시판을 골라 주세요"));
  test("HTML은 글자 그대로 저장된다", async () => {
    const id = await made({ title: "<b>안녕</b>", blocks: [text([{ text: "<script>x</script>" }])] });
    expect(getPost(id)!.title).toBe("<b>안녕</b>");
    expect(getPost(id)!.blocks).toEqual([text([{ text: "<script>x</script>" }])]);
  });
  test("모르는 조각은 거절", async () => {
    await refused({ blocks: [{ id: "x", type: "html", html: "<b>x</b>" }] }, "본문에 알 수 없는 조각이 있어요");
    await refused({ blocks: [{ id: "x" }] });
    await refused({ blocks: ["<b>x</b>"] });
  });
  test("정해진 모양에 없는 칸은 어느 깊이에서도 저장하지 않는다", async () => {
    const a = await newPhoto();
    const extra = { href: "javascript:alert(1)", html: "<b>x</b>" };
    const id = await made({
      ...extra,
      author: "mallory",
      boardId: date.id,
      place: { ...place, ...extra },
      song: { ...song, ...extra },
      blocks: [
        { ...text([{ text: "가", ...extra }]), ...extra },
        { ...heading("나"), ...extra },
        { ...photo(a), ...extra },
        { id: "d", type: "divider", ...extra },
      ],
    });
    const row = db().prepare("SELECT * FROM posts").get() as { id: string };
    expect(row.id).toBe(id);
    expect(JSON.stringify(row)).not.toMatch(/href|html|mallory|javascript/);
  });
  test("빈 글자 조각은 버리고 bold는 true만 남긴다", async () => {
    const id = await made({ blocks: [text([{ text: "" }, { text: "가", bold: false }, { text: "", bold: true }, { text: "나", bold: true }])] });
    expect(getPost(id)!.blocks).toStrictEqual([text([{ text: "가" }, { text: "나", bold: true }])]);
  });
  test("앞뒤 공백은 뺀다", async () => {
    const id = await made({
      boardId: date.id,
      title: "  제목  ",
      place: { ...place, name: " 서울숲 " },
      song: { ...song, title: " 노래 ", artist: " 가수 " },
    });
    expect(getPost(id)).toMatchObject({ title: "제목", place: { name: "서울숲" }, song: { title: "노래", artist: "가수" } });
  });
  test("날씨가 없으면 기온도 저장하지 않는다", async () => {
    const id = await made({ weather: null, temp: 20 });
    expect(getPost(id)!.temp).toBeNull();
    const other = await made({ weather: "clear", temp: null });
    expect(getPost(other)).toMatchObject({ weather: "clear", temp: null });
  });
});

// 답을 못 받은 화면은 같은 글을 같은 id로 다시 보낸다.
describe("브라우저가 정한 id", () => {
  const id = "0aB1cD2eF3";

  test("그 id로 저장한다. 없으면 서버가 만든다", async () => {
    expect(await create({ id })).toEqual({ status: 201, id });
    expect(getPost(id)).toMatchObject({ title: "제목", author: "one" });
    expect(await made()).toMatch(/^[0-9A-Za-z]{10}$/);
  });
  test.each(["", "chosen", "0aB1cD2eF3x", "0aB1cD2eF-", "../../../..", 1, null])("%j는 id의 모양이 아니다", (bad) => refused({ id: bad }));
  test("같은 글을 다시 보내면 201이고, 아무것도 쓰지 않는다", async () => {
    // 저장할 때 다듬는 것(앞뒤 공백, 날씨 없는 기온, 빈 글자 조각)은 다른 글로 보지 않는다.
    const again = { id, title: " 제목 ", temp: 3, boardId: date.id, place: { ...place, name: "서울숲 " }, song, blocks: [text([{ text: "" }, { text: "가", bold: false }])] };
    await made(again);
    const first = getPost(id);
    expect(await create(again)).toEqual({ status: 201, id });
    expect(getPost(id)).toEqual(first);
    expect(listPosts({}).items).toHaveLength(1);
  });
  test("다른 글이면 409와 지금 글의 updatedAt이고, 덮지 않는다", async () => {
    await made({ id });
    for (const over of [{ title: "다른 제목" }, { place }, { weather: "clear" }, { song }, { blocks: [text([{ text: "가" }])] }, { boardId: "지운 게시판" }]) {
      expect(await create({ id, ...over })).toEqual({ status: 409, error: "이 글은 이미 올라가 있어요", updatedAt: getPost(id)!.updatedAt });
    }
    expect(getPost(id)).toMatchObject({ title: "제목", place: null });
    expect(await put(id, { title: "다른 제목" })).toMatchObject({ status: 200 });
    expect(getPost(id)!.title).toBe("다른 제목");
  });
});

describe("한도", () => {
  test("제목 1~100자", async () => {
    await allowed({ title: "가" });
    await allowed({ title: ` ${"가".repeat(100)} ` });
    setDb(openDb(":memory:"));
    daily = listBoards()[1]!;
    for (const title of ["", "   ", "가".repeat(101), 1, null]) await refused({ title }, "제목은 1자에서 100자까지 적어 주세요");
  });
  test("날짜는 1900년부터 실제로 있는 날만", async () => {
    for (const bad of ["1899-12-31", "2026-02-30", "2026-1-1", "", 20261201]) await refused({ date: bad }, "날짜를 확인해 주세요");
    await allowed({ date: "1900-01-01" });
  });
  test("시간대와 날씨는 정해진 값만", async () => {
    await refused({ time: "dawn" }, "시간대를 골라 주세요");
    await refused({ weather: "fog" }, "날씨를 확인해 주세요");
  });
  test("기온 -90~60", async () => {
    for (const temp of [-90.1, 60.1, "20"]) await refused({ weather: "clear", temp }, "기온은 -90도에서 60도 사이로 적어 주세요");
    await allowed({ weather: "clear", temp: -90 });
    await allowed({ weather: "clear", temp: 60 });
  });
  test("장소 이름 1~100자, 좌표의 범위", async () => {
    for (const name of ["", " ", "가".repeat(101)]) await refused({ place: { ...place, name } }, "장소 이름은 1자에서 100자까지 적어 주세요");
    for (const over of [{ lat: 90.1 }, { lat: -90.1 }, { lng: 180.1 }, { lng: -180.1 }, { lat: "1" }, { lng: null }]) {
      await refused({ place: { ...place, ...over } }, "장소를 확인해 주세요");
    }
    await allowed({ place: { name: "가".repeat(100), lat: -90, lng: -180 } });
    await allowed({ place: { name: "가", lat: 90, lng: 180 } });
  });
  test("노래의 영상 ID와 제목, 가수", async () => {
    for (const videoId of ["a".repeat(10), "a".repeat(12), "abcde fghij", "abcdefghij!"]) {
      await refused({ song: { ...song, videoId } }, "노래 링크를 확인해 주세요");
    }
    await refused({ song: { ...song, title: "가".repeat(201) } }, "노래 제목은 200자까지 적을 수 있어요");
    await refused({ song: { ...song, artist: "가".repeat(201) } }, "가수 이름은 200자까지 적을 수 있어요");
    await allowed({ song: { ...song, videoId: "A-b_c1234_Z", title: "", artist: "" } });
    await allowed({ song: { ...song, title: "가".repeat(200), artist: "가".repeat(200) } });
  });
  test("노래 구간은 0~86400 사이의 정수 초", async () => {
    for (const over of [{ start: -1 }, { start: 86401 }, { start: 1.5 }, { end: -1 }, { end: 86401 }, { end: 20.5 }]) {
      await refused({ song: { ...song, ...over } }, "노래 구간을 확인해 주세요");
    }
    await allowed({ song: { ...song, start: 0, end: 86400 } });
    await allowed({ song: { ...song, start: 86400, end: null } });
  });
  test("구간은 10초 이상", async () => {
    const short = "노래 구간은 10초 이상이어야 해요";
    await refused({ song: { ...song, start: 60, end: 69 } }, short);
    await refused({ song: { ...song, start: null, end: 9 } }, short);
    await refused({ song: { ...song, start: 60, end: 30 } }, short);
    await allowed({ song: { ...song, start: 60, end: 70 } });
    await allowed({ song: { ...song, start: null, end: 10 } });
    await allowed({ song: { ...song, start: 60, end: null } });
  });
  test("조각 300개", async () => {
    await refused({ blocks: dividers(301) }, "본문 조각은 300개까지 넣을 수 있어요");
    await allowed({ blocks: dividers(300) });
  });
  test("조각 ID는 1~40자이고 겹치지 않는다", async () => {
    for (const id of ["", "a".repeat(41), "a b", "가"]) await refused({ blocks: [{ id, type: "divider" }] });
    await refused({ blocks: [heading("a", "same"), { id: "same", type: "divider" }] }, "본문 조각의 ID가 겹쳐요");
    await allowed({ blocks: [{ id: "a".repeat(40), type: "divider" }, { id: "A_-9", type: "divider" }] });
  });
  test("소제목 1~100자", async () => {
    for (const value of ["", "가".repeat(101)]) await refused({ blocks: [heading(value)] }, "소제목은 1자에서 100자까지 적어 주세요");
    await allowed({ blocks: [heading("가", "a"), heading("가".repeat(100), "b")] });
  });
  test("글 조각 하나는 모두 합쳐 20,000자", async () => {
    const half = "가".repeat(10_000);
    await refused({ blocks: [text([{ text: half }, { text: `${half}나` }])] }, "글 조각 하나는 20,000자까지 쓸 수 있어요");
    await allowed({ blocks: [text([{ text: half }, { text: half }], "a"), text([{ text: half }, { text: half }], "b")] });
  });
  test("글 조각 하나의 글자 조각 2,000개", async () => {
    const runs = (n: number) => Array.from({ length: n }, () => ({ text: "a" }));
    await refused({ blocks: [text(runs(2001))] }, "글 조각 하나에 꾸밈이 너무 많아요");
    await allowed({ blocks: [text(runs(2000))] });
    await allowed({ blocks: [text([])] });
  });
  test("사진 설명 200자, 사진 ID의 모양", async () => {
    const a = await newPhoto();
    await refused({ blocks: [photo(a, "가".repeat(201))] }, "사진 설명은 200자까지 쓸 수 있어요");
    for (const id of ["a".repeat(21), "a".repeat(23), `${"a".repeat(21)}/`]) {
      await refused({ blocks: [photo(id)] }, "본문의 사진을 확인해 주세요");
      await refused({ blocks: [pair(a, id)] }, "본문의 사진을 확인해 주세요");
      await refused({ coverPhotoId: id }, "대표 사진을 확인해 주세요");
    }
    await refused({ blocks: [{ id: "q", type: "pair", photoIds: [a] }] }, "본문의 사진을 확인해 주세요");
    await allowed({ blocks: [photo(a, "가".repeat(200))] });
  });
});

describe("검사", () => {
  test("모양이 틀린 것이 여럿이어도 문장은 하나, 영어는 새지 않는다", async () => {
    expect(await create({ title: "", time: "x", blocks: 1 })).toEqual({ status: 400, error: "제목은 1자에서 100자까지 적어 주세요" });
    for (const body of ["null", "[]", '"글"', "{}"]) {
      const res = await answer(await send(POST, "POST", body));
      expect(res.status, body).toBe(400);
      expect(res.error, body).toMatch(/^[^a-zA-Z]+$/);
    }
  });
  test("모양, 게시판, 날짜, 장소, 사진, 대표 사진 순서로 본다", async () => {
    const all = { title: "", boardId: "nope", date: "2999-01-01", blocks: [photo(missing)], coverPhotoId: "B".repeat(22) };
    const step = async (over: Over, error: string) => expect((await create({ ...all, ...over })).error).toBe(error);
    await step({}, "제목은 1자에서 100자까지 적어 주세요");
    await step({ title: "a" }, "게시판을 골라 주세요");
    await step({ title: "a", boardId: date.id }, "미래 날짜는 쓸 수 없어요");
    await step({ title: "a", boardId: date.id, date: "2026-01-01" }, "이 게시판은 장소가 필요해요");
    await step({ title: "a", boardId: date.id, date: "2026-01-01", place }, "사진을 찾을 수 없어요. 다시 올려 주세요");
  });
  test("없는 사진, 글에 없는 대표 사진은 거절", async () => {
    const [a, b] = [await newPhoto(), await newPhoto()];
    const gone = "사진을 찾을 수 없어요. 다시 올려 주세요";
    const notMine = "대표 사진은 글에 있는 사진 중에서 골라 주세요";
    await refused({ blocks: [photo(missing)] }, gone);
    await refused({ blocks: [pair(a, missing)] }, gone);
    await refused({ blocks: [photo(a)], coverPhotoId: b }, notMine);
    await refused({ coverPhotoId: a }, notMine);
    await allowed({ blocks: [pair(a, b)], coverPhotoId: b });
  });
  test("읽을 수 없는 JSON은 400", async () => {
    for (const body of ["", "{", "글"]) {
      expect(await answer(await send(POST, "POST", body)), body).toEqual({ status: 400, error: "보낸 내용을 읽을 수 없어요" });
    }
  });
  test("글은 4MB까지", async () => {
    const big = { status: 413, error: "보낸 내용이 너무 커요" };
    expect(await answer(await send(POST, "POST", padded(input(), 4 * MB + 1)))).toEqual(big);
    expect(listPosts({}).items).toEqual([]);
    const ok = await send(POST, "POST", padded(input(), 4 * MB));
    expect(ok.status).toBe(201);
    const id = (await ok.json()).id;
    expect(await answer(await send(PUT, "PUT", padded(input(), 4 * MB + 1), { id }))).toEqual(big);
  });
  test("Content-Length가 크다고 하면 읽지 않고 413", async () => {
    const res = await send(POST, "POST", input(), { headers: { "content-length": String(4 * MB + 1) } });
    expect(res.status).toBe(413);
  });
  test("길이를 속여도 넘는 순간 읽기를 멈춘다", async () => {
    let pulled = 0;
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++;
        controller.enqueue(new Uint8Array(MB));
      },
      cancel() {
        cancelled = true;
      },
    });
    const req = new Request(`${SITE}/api/posts`, {
      method: "POST",
      headers: { origin: SITE, cookie: cookie(), "content-length": "10" },
      body,
      duplex: "half",
    } as RequestInit);
    expect((await POST(req)).status).toBe(413);
    expect(cancelled).toBe(true);
    expect(pulled).toBeLessThan(10);
  });
});

describe("날짜의 한도", () => {
  test("지구에서 가장 이른 시간대(UTC+14)의 오늘", () => {
    expect(latestAllowedDate(new Date("2026-12-29T09:59:59Z"))).toBe("2026-12-29");
    expect(latestAllowedDate(new Date("2026-12-29T10:00:00Z"))).toBe("2026-12-30");
  });
  test("서버가 UTC여도 한국의 오늘은 된다", () => {
    expect(latestAllowedDate(new Date("2026-12-29T16:00:00Z")) >= "2026-12-30").toBe(true);
  });
  test("이틀 뒤는 안 된다. 쓸 때도 고칠 때도", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-29T00:00:00Z") });
    const future = "미래 날짜는 쓸 수 없어요";
    await refused({ date: "2026-12-31" }, future);
    await refused({ date: "2026-12-30" }, future);
    const id = await made({ date: "2026-12-29" });
    expect(await put(id, { date: "2026-12-31" })).toEqual({ status: 400, error: future });
  });
});

describe("글 고치기", () => {
  test("200과 새 updatedAt", async () => {
    const id = await made();
    const before = getPost(id)!;
    const res = await put(id, { title: "새 제목" });
    expect(res).toEqual({ status: 200, id, updatedAt: getPost(id)!.updatedAt });
    expect(res.updatedAt).not.toBe(before.updatedAt);
    expect(getPost(id)).toMatchObject({ title: "새 제목", author: "one", createdAt: before.createdAt });
  });
  test("그 사이 고쳐졌으면 409와, 지금 글의 updatedAt. 그것을 보내면 저장된다", async () => {
    const id = await made();
    const { updatedAt } = getPost(id)!;
    expect(await put(id, { expectedUpdatedAt: "예전 값", title: "덮기" })).toEqual({ status: 409, error: "그 사이 글이 바뀌었어요", updatedAt });
    expect(getPost(id)!.title).toBe("제목");
    expect((await put(id, { expectedUpdatedAt: updatedAt, title: "덮기" })).status).toBe(200);
    expect(getPost(id)!.title).toBe("덮기");
  });
  test("이미 저장된 것과 같은 글이면, 옛 updatedAt이어도 200과 지금의 updatedAt", async () => {
    const id = await made();
    const before = getPost(id)!.updatedAt;
    await put(id, { title: "고친 제목", weather: "rain", temp: 3 });
    const now = getPost(id)!;
    expect(now.updatedAt).not.toBe(before);
    expect(await put(id, { title: "고친 제목 ", weather: "rain", temp: 3, expectedUpdatedAt: before })).toEqual({ status: 200, id, updatedAt: now.updatedAt });
    expect(getPost(id)).toEqual(now);
  });
  test("expectedUpdatedAt이 없으면 400", async () => {
    const id = await made();
    for (const expectedUpdatedAt of [undefined, null, 1]) {
      const res = await put(id, { expectedUpdatedAt, title: "덮기" });
      expect(res.status).toBe(400);
      expect(res.error).toMatch(/새로고침/);
    }
    expect(getPost(id)!.title).toBe("제목");
  });
  test("없는 글은 404. 그 글의 사진이 함께 지워졌어도", async () => {
    const gone = { status: 404, error: "없는 글이에요" };
    expect(await put("nope", { expectedUpdatedAt: "x" })).toEqual(gone);
    expect(await put("nope", { expectedUpdatedAt: "x", blocks: [photo(missing)] })).toEqual(gone);
  });
  test("장소 없이 쓴 글은, 그 게시판에 핀을 켠 뒤에도 장소 없이 고칠 수 있다", async () => {
    const needed = { status: 400, error: "이 게시판은 장소가 필요해요" };
    const id = await made();
    const placed = await made({ place });
    updateBoard(daily.id, { showPins: true });
    expect(await put(id, { title: "고친 제목" })).toMatchObject({ status: 200 });
    expect(getPost(id)).toMatchObject({ title: "고친 제목", place: null });
    // 새 글, 장소가 있던 글, 다른 게시판으로 옮기는 글에는 그대로 필요하다.
    expect(await create()).toEqual(needed);
    expect(await put(placed)).toEqual(needed);
    expect(await put(id, { boardId: date.id })).toEqual(needed);
    // 한번 적은 장소는 다시 뺄 수 없다.
    expect(await put(id, { place })).toMatchObject({ status: 200 });
    expect(await put(id)).toEqual(needed);
  });
  test("쓸 때와 같은 검사를 한다", async () => {
    const id = await made();
    expect(await put(id, { title: "" })).toMatchObject({ status: 400 });
    expect(await put(id, { boardId: date.id })).toEqual({ status: 400, error: "이 게시판은 장소가 필요해요" });
    expect(await put(id, { blocks: [photo(missing)] })).toMatchObject({ status: 400 });
    expect(getPost(id)).toMatchObject({ title: "제목", boardId: daily.id, blocks: [] });
  });
});

describe("글 지우기", () => {
  test("204이고 사진 파일도 없어진다", async () => {
    const a = await newPhoto();
    const id = await made({ blocks: [photo(a)] });
    expect(filesOf(a)).toEqual([true, true]);
    const res = await remove(id);
    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
    expect(getPost(id)).toBeNull();
    expect(filesOf(a)).toEqual([false, false]);
    expect(photosExist([a])).toBe(false);
  });
  test("다른 글도 쓰는 사진은 남는다", async () => {
    const [shared, own] = [await newPhoto(), await newPhoto()];
    const id = await made({ blocks: [pair(shared, own)] });
    await made({ blocks: [photo(shared)] });
    expect((await remove(id)).status).toBe(204);
    expect(filesOf(shared)).toEqual([true, true]);
    expect(photosExist([shared])).toBe(true);
    expect(filesOf(own)).toEqual([false, false]);
  });
  test("파일을 못 지워도 204, 기록은 남긴다", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(photoFiles, "removePhotoFiles").mockRejectedValue(new Error("잠긴 파일"));
    const id = await made({ blocks: [photo(await newPhoto())] });
    expect((await remove(id)).status).toBe(204);
    expect(getPost(id)).toBeNull();
    expect(log).toHaveBeenCalled();
  });
  test("없는 글은 404", async () => {
    expect(await answer(await remove("nope"))).toEqual({ status: 404, error: "없는 글이에요" });
  });
});

describe("글 목록", () => {
  const list = (query = "") => GET(new Request(`${SITE}/api/posts${query}`));

  test("로그인 없이 읽고, 저장하지 않게 한다", async () => {
    const id = await made();
    const res = await list();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toMatchObject({ items: [{ id, boardName: "일상" }], next: null });
  });
  test("게시판과 cursor로 고른다. limit은 받지 않는다", async () => {
    for (let i = 1; i <= 13; i++) await made({ title: `${i}`, date: `2026-01-${String(i).padStart(2, "0")}` });
    const other = await made({ boardId: date.id, place });
    const first = await (await list("?board=daily&limit=0")).json();
    expect(first.items).toHaveLength(12);
    const second = await (await list(`?board=daily&cursor=${first.next}`)).json();
    expect(second.items.map((p: { title: string }) => p.title)).toEqual(["1"]);
    expect(second.next).toBeNull();
    expect((await (await list("?board=date")).json()).items.map((p: { id: string }) => p.id)).toEqual([other]);
  });
  test("없는 게시판은 404", async () => {
    for (const query of ["?board=nope", "?board="]) {
      const res = await list(query);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(await answer(res), query).toEqual({ status: 404, error: "없는 게시판이에요" });
    }
  });
});
