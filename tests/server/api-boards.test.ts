import { beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DELETE, PUT } from "../../src/app/api/boards/[id]/route";
import { POST, PUT as ORDER } from "../../src/app/api/boards/route";
import { POST as LOGIN } from "../../src/app/api/login/route";
import { PUT as SETTINGS } from "../../src/app/api/settings/route";
import type { Board } from "../../src/lib/types";
import { listBoards } from "../../src/server/boards";
import { openDb, setDb } from "../../src/server/db";
import { createPost } from "../../src/server/posts";
import { getIntro } from "../../src/server/settings";
import { answer, padded, send, testEnv } from "./api-helpers";

const KB = 1024;
const TOO_LARGE = { status: 413, error: "보낸 내용이 너무 커요" };
const NO_BOARD = { status: 404, error: "없는 게시판이에요" };
const DUPLICATE = { status: 409, error: "같은 이름의 게시판이 있어요" };

let date: Board;
let daily: Board;

beforeAll(() => {
  Object.assign(process.env, testEnv);
});
beforeEach(() => {
  setDb(openDb(":memory:"));
  [date, daily] = listBoards() as [Board, Board];
});

const create = async (body: unknown) => answer(await send(POST, "POST", body));
const update = async (id: string, body: unknown) => answer(await send(PUT, "PUT", body, { id }));
const order = async (body: unknown) => answer(await send(ORDER, "PUT", body));
const remove = async (id: string) => answer(await send(DELETE, "DELETE", undefined, { id }));
const names = () => listBoards().map((board) => board.name);
const writePost = (boardId: string) =>
  createPost(
    { boardId, title: "a", date: "2026-01-01", time: "day", weather: null, temp: null, place: null, song: null, blocks: [], coverPhotoId: null },
    "one",
  );

describe("게시판", () => {
  test("만들면 201과 게시판", async () => {
    const res = await create({ name: " 여행 ", showPins: true, slug: "mine" });
    const made = listBoards()[2]!;
    expect(res).toEqual({ status: 201, ...made });
    expect(made).toMatchObject({ name: "여행", showPins: true });
    expect(made.slug).not.toBe("mine");
  });
  test("이름 중복 409", async () => {
    expect(await create({ name: " 일상 ", showPins: false })).toEqual(DUPLICATE);
    expect(await update(date.id, { name: "일상" })).toEqual(DUPLICATE);
    expect(names()).toEqual(["데이트", "일상"]);
  });
  test("이름은 1~20자", async () => {
    const error = "게시판 이름은 1자에서 20자까지 적어 주세요";
    for (const name of ["", "  ", "가".repeat(21), 1]) {
      expect(await create({ name, showPins: false })).toEqual({ status: 400, error });
      expect(await update(date.id, { name })).toEqual({ status: 400, error });
    }
    expect((await create({ name: "가", showPins: false })).status).toBe(201);
    expect((await create({ name: ` ${"나".repeat(20)} `, showPins: false })).status).toBe(201);
    expect((await update(date.id, { name: "다".repeat(20) })).status).toBe(200);
  });
  test("만들 때는 이름과 핀 여부가 모두 필요하다", async () => {
    expect(await create({ name: "여행" })).toEqual({ status: 400, error: "지도에 핀을 보일지 골라 주세요" });
    expect((await create({ showPins: true })).status).toBe(400);
    expect((await create("null")).status).toBe(400);
    expect((await update(date.id, { showPins: "false" })).status).toBe(400);
  });
  test("이름과 핀 여부를 따로 또는 함께 바꾼다", async () => {
    expect(await update(date.id, { name: " 나들이 " })).toEqual({ status: 200, ...date, name: "나들이" });
    expect(await update(date.id, { showPins: false })).toEqual({ status: 200, ...date, name: "나들이", showPins: false });
    expect(await update(date.id, { name: "데이트", showPins: true })).toEqual({ status: 200, ...date });
  });
  test("순서 바꾸기", async () => {
    const res = await order({ order: [daily.id, date.id] });
    expect(res).toEqual({ status: 200, boards: listBoards() });
    expect(names()).toEqual(["일상", "데이트"]);
    for (const body of [{}, { order: "x" }, { order: [1] }]) {
      expect(await order(body)).toEqual({ status: 400, error: "게시판 순서를 확인해 주세요" });
    }
  });
  test("지우면 204", async () => {
    expect(await remove(date.id)).toEqual({ status: 204 });
    expect(names()).toEqual(["일상"]);
  });
  test("글 있으면 삭제 409", async () => {
    writePost(date.id);
    expect(await remove(date.id)).toEqual({ status: 409, error: "글이 있는 게시판은 지울 수 없어요" });
    expect(names()).toEqual(["데이트", "일상"]);
  });
  test("마지막 게시판은 지울 수 없다", async () => {
    await remove(date.id);
    expect(await remove(daily.id)).toEqual({ status: 409, error: "게시판은 하나 이상 있어야 해요" });
    expect(await remove("nope")).toEqual(NO_BOARD);
    expect(names()).toEqual(["일상"]);
  });
  test("없는 게시판은 404", async () => {
    expect(await update("nope", { name: "여행" })).toEqual(NO_BOARD);
    expect(await remove("nope")).toEqual(NO_BOARD);
  });
});

describe("소개 글", () => {
  const save = async (body: unknown) => answer(await send(SETTINGS, "PUT", body));

  test("줄바꿈까지 그대로 저장하고 비워도 된다", async () => {
    for (const intro of ["  첫 줄\n둘째 줄\n", "", "가".repeat(200)]) {
      expect(await save({ intro })).toEqual({ status: 200, intro });
      expect(getIntro()).toBe(intro);
    }
  });
  test("200자까지", async () => {
    const before = getIntro();
    for (const body of [{ intro: "가".repeat(201) }, { intro: null }, {}]) {
      expect(await save(body)).toEqual({ status: 400, error: "소개 글은 200자까지 쓸 수 있어요" });
    }
    expect(getIntro()).toBe(before);
  });
});

describe("본문 크기", () => {
  test("게시판과 소개 글은 16KB까지", async () => {
    const calls = [
      { route: POST, method: "POST", body: { name: "여행", showPins: true }, ok: 201 },
      { route: ORDER, method: "PUT", body: { order: [] }, ok: 200 },
      { route: PUT, method: "PUT", body: { showPins: true }, ok: 200 },
      { route: SETTINGS, method: "PUT", body: { intro: "a" }, ok: 200 },
    ];
    for (const { route, method, body, ok } of calls) {
      const at = (bytes: number) => send(route, method, padded(body, bytes), { id: date.id });
      expect(await answer(await at(16 * KB + 1))).toEqual(TOO_LARGE);
      expect((await at(16 * KB)).status).toBe(ok);
    }
  });
  test("로그인은 4KB까지이고, 넘친 것은 시도로 세지 않는다", async () => {
    const login = (body: string) => send(LOGIN, "POST", body);
    const wrong = { id: "one", password: "wrong" };
    for (let i = 0; i < 6; i++) expect(await answer(await login(padded(wrong, 4 * KB + 1)))).toEqual(TOO_LARGE);
    expect((await login(padded(wrong, 4 * KB))).status).toBe(401);
    expect((await login(padded({ id: "one", password: "password-one" }, 4 * KB))).status).toBe(200);
    expect(await answer(await login("x"))).toEqual({ status: 400, error: "아이디와 비밀번호를 적어 주세요." });
  });
});
