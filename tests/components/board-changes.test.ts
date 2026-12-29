import { describe, expect, test } from "vitest";
import {
  applyDone,
  clearEmptied,
  clearSolved,
  preview,
  problemOf,
  readAnswer,
  reflects,
  replaces,
  unclearProblemOf,
  type Change,
  type ManagedBoard,
  type ManageState,
  type Problem,
  type Problems,
} from "../../src/components/board-changes";

const board = (id: string, name: string, more: Partial<ManagedBoard> = {}): ManagedBoard => ({ id, slug: id, name, position: 0, showPins: false, postCount: 0, ...more });
const state: ManageState = { boards: [board("a", "데이트", { postCount: 3 }), board("b", "일상"), board("c", "여행")], intro: "소개" };
const ids = (boards: ManagedBoard[]) => boards.map((item) => item.id);

const rename: Change = { kind: "rename", id: "b", name: " 하루 " };
const pins: Change = { kind: "pins", id: "b", showPins: true };
const order: Change = { kind: "order", id: "c", order: ["c", "a", "b"] };
const add: Change = { kind: "add", name: " 맛집 ", showPins: true };
const remove: Change = { kind: "delete", id: "c" };
const intro: Change = { kind: "intro", intro: "새 소개" };

describe("readAnswer: 답을 어떻게 볼지", () => {
  test("읽을 수 있는 2xx는 된 것", () => {
    expect(readAnswer(rename, 200, { id: "b", name: "하루" }).kind).toBe("done");
    expect(readAnswer(order, 200, { boards: [] }).kind).toBe("done");
    expect(readAnswer(intro, 200, { intro: "" }).kind).toBe("done");
    expect(readAnswer(remove, 204, null).kind).toBe("done");
  });

  test.each([rename, pins, order, add, intro])("본문을 읽지 못한 2xx는 답이 없는 것: $kind", (change) => {
    for (const body of [null, {}, "x"]) expect(readAnswer(change, 200, body)).toEqual({ kind: "unknown", status: 0 });
  });

  test("답이 없거나 5xx면 모르고, 4xx는 거절", () => {
    expect(readAnswer(pins, 0, null)).toEqual({ kind: "unknown", status: 0 });
    expect(readAnswer(pins, 500, { error: "탈" })).toEqual({ kind: "unknown", status: 500, error: "탈" });
    expect(readAnswer(pins, 409, { error: "겹쳐요" })).toEqual({ kind: "refused", status: 409, error: "겹쳐요" });
  });
});

describe("applyDone: 된 바꿈을 서버에 있는 것에 반영한다", () => {
  test("이름 바꾸기는 서버가 준 게시판으로, 글 수는 그대로", () => {
    const next = applyDone(state, { kind: "rename", id: "a", name: "둘이" }, { ...board("a", "둘이"), postCount: undefined });
    expect(next.state.boards[0]).toMatchObject({ name: "둘이", postCount: 3 });
    expect(next.lost).toEqual([]);
  });

  test("순서 바꾸기의 답에 없는 게시판은 사라진 것", () => {
    const next = applyDone(state, order, { boards: [board("c", "여행"), board("a", "데이트")] });
    expect(ids(next.state.boards)).toEqual(["c", "a"]);
    expect(next.state.boards[1]!.postCount).toBe(3);
    expect(ids(next.lost)).toEqual(["b"]);
  });

  test("만들기, 지우기, 소개 글", () => {
    expect(ids(applyDone(state, add, board("d", "맛집")).state.boards)).toEqual(["a", "b", "c", "d"]);
    expect(ids(applyDone(state, remove, null).state.boards)).toEqual(["a", "b"]);
    expect(applyDone(state, intro, { intro: "새 소개" }).state.intro).toBe("새 소개");
  });
});

test("preview: 기다리는 바꿈을 얹어서 보여준다. 만들기와 지우기는 답이 온 뒤에", () => {
  expect(preview(state.boards, rename)[1]!.name).toBe("하루");
  expect(preview(state.boards, pins)[1]!.showPins).toBe(true);
  expect(ids(preview(state.boards, order))).toEqual(["c", "a", "b"]);
  expect(preview(state.boards, add)).toBe(state.boards);
  expect(preview(state.boards, remove)).toBe(state.boards);
});

describe("reflects: 답을 잃은 바꿈이 서버에 있는지", () => {
  const after: ManageState = { boards: [board("c", "여행"), board("a", "데이트"), board("b", "하루", { showPins: true }), board("d", "맛집", { showPins: true })], intro: "새 소개" };
  test.each([rename, pins, order, add, intro])("있다: $kind", (change) => {
    expect(reflects(after, change)).toBe(true);
    expect(reflects(state, change)).toBe(false);
  });
  test("지우기는 없어졌으면 된 것", () => {
    expect(reflects(state, remove)).toBe(false);
    expect(reflects({ ...state, boards: state.boards.slice(0, 2) }, remove)).toBe(true);
  });
  test("그 게시판이 없으면 이름과 스위치는 안 된 것", () => {
    expect(reflects({ ...state, boards: [] }, rename)).toBe(false);
  });
});

describe("알림", () => {
  const at = (slot: string, kind: Change["kind"], more: Partial<Problem> = {}): Problem => ({ slot, kind, message: "x", ...more });
  const stored = (...problems: Problem[]) => Object.fromEntries(problems.map((problem) => [problem.slot, problem]));
  const left = (problems: Problems) => Object.keys(problems);

  test("같은 종류가 되면 그 줄의 알림이 사라지고, 다른 종류는 남는다", () => {
    const problems = stored(at("b", "rename"), at("c", "delete"));
    expect(left(clearSolved(problems, pins))).toEqual(["b", "c"]);
    expect(left(clearSolved(problems, rename))).toEqual(["c"]);
  });

  test("순서는 하나라서, 되면 어느 줄의 순서 알림이든 사라진다", () => {
    expect(left(clearSolved(stored(at("a", "order"), at("b", "rename")), order))).toEqual(["b"]);
  });

  test("'글이 있어서'는 그 줄의 어떤 바꿈이 되어도, 그 게시판에 글이 없어져도 사라진다", () => {
    const problems = stored(at("a", "delete", { posts: true }), at("b", "delete", { posts: true }), at("c", "delete"));
    expect(left(clearSolved(problems, pins))).toEqual(["a", "c"]);
    // a에는 글이 3개, b에는 없다.
    expect(left(clearEmptied(problems, state.boards))).toEqual(["a", "c"]);
    expect(left(clearEmptied(problems, []))).toEqual(["c"]);
  });

  test("모를 때는 모른다고 하고, 안 된 것이 분명하면 서버의 말을 보여준다", () => {
    const failed = { kind: "unknown", status: 500, error: "탈이 났어요." } as const;
    expect(unclearProblemOf(pins, { kind: "unknown", status: 0 })).toMatchObject({ slot: "b", kind: "pins", message: expect.stringContaining("저장됐는지 알 수 없어요") });
    expect(unclearProblemOf(pins, failed).message).toMatch(/^탈이 났어요\. .*알 수 없어/);
    expect(unclearProblemOf(pins, failed, true).message).toContain("화면을 새로 열어");
    expect(problemOf(pins, failed).message).toBe("탈이 났어요.");
    expect(problemOf(pins, { kind: "unknown", status: 0 }).message).toContain("연결이 끊겨서 저장하지 못했어요");
    expect(problemOf(pins, { kind: "refused", status: 401 })).toMatchObject({ login: true, message: "로그인이 풀렸어요." });
  });
});

describe("replaces: 뒤의 답이 앞의 잃은 바꿈을 대신하는지", () => {
  const lost = (change: Change, ...queued: Change[]) => ({ change, queued });
  const answers = ["done", "refused", "unknown"] as const;

  test("이름, 스위치, 소개 글은 같은 곳의 같은 종류면 언제 시작했든", () => {
    for (const answer of answers) {
      expect(replaces({ kind: "rename", id: "b", name: "다시" }, answer, lost(rename))).toBe(true);
      expect(replaces({ kind: "pins", id: "b", showPins: false }, answer, lost(pins))).toBe(true);
      expect(replaces({ kind: "intro", intro: "또" }, answer, lost(intro))).toBe(true);
      expect(replaces({ kind: "rename", id: "a", name: "다시" }, answer, lost(rename))).toBe(false);
      expect(replaces(pins, answer, lost(rename))).toBe(false);
    }
  });

  const later: Change = { kind: "order", id: "a", order: ["a", "c", "b"] };

  test("순서가 되면, 잃었을 때 이미 줄에 있던 것만 앞의 것을 담고 있다", () => {
    expect(replaces(later, "done", lost(order, later))).toBe(true);
    expect(replaces(later, "done", lost(order))).toBe(false);
    // 같은 줄이어도, 잃은 뒤에 시작한 것은 대신하지 않는다.
    expect(replaces({ ...later, id: "c" }, "done", lost(order))).toBe(false);
  });

  test("거절되거나 잃은 순서는 같은 줄의 것만 대신한다", () => {
    for (const answer of ["refused", "unknown"] as const) {
      expect(replaces(later, answer, lost(order, later))).toBe(false);
      expect(replaces({ ...later, id: "c" }, answer, lost(order))).toBe(true);
    }
  });

  test("만들기는 같은 이름만, 지우기는 같은 게시판만", () => {
    for (const answer of answers) {
      expect(replaces({ kind: "add", name: "맛집", showPins: false }, answer, lost(add))).toBe(true);
      expect(replaces({ kind: "add", name: "여행", showPins: true }, answer, lost(add))).toBe(false);
      expect(replaces(remove, answer, lost(remove))).toBe(true);
      expect(replaces({ kind: "delete", id: "a" }, answer, lost(remove))).toBe(false);
    }
  });
});
