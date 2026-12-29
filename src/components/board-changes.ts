/** 관리 화면의 바꿈: 보낼 것, 답을 보는 법, 화면에 보일 것. 화면과 무관한 순수한 함수만 둔다. */
import type { Board } from "../lib/types";

export type ManagedBoard = Board & { postCount: number };
export type ManageState = { boards: ManagedBoard[]; intro: string };

export type Change =
  | { kind: "rename"; id: string; name: string }
  | { kind: "pins"; id: string; showPins: boolean }
  | { kind: "order"; id: string; order: string[] }
  | { kind: "delete"; id: string }
  | { kind: "add"; name: string; showPins: boolean }
  | { kind: "intro"; intro: string };

/** status 0은 답을 받지 못한 것. unknown은 서버가 했는지 알 수 없는 것. */
export type Answer =
  | { kind: "done"; body: any }
  | { kind: "refused"; status: number; error?: string }
  | { kind: "unknown"; status: number; error?: string };

/** posts: "글이 있어서 지울 수 없어요". 서버에 보내지 않고 화면이 붙인 알림 */
export type Problem = { kind: Change["kind"]; message: string; login?: boolean; posts?: boolean };
/** 알림은 게시판 줄(id), 만들기, 소개 글마다 하나씩 보인다. */
export type Problems = Readonly<Record<string, Problem>>;

export const slotOf = (change: Change): string => (change.kind === "add" || change.kind === "intro" ? change.kind : change.id);

export function requestOf(change: Change): [method: string, url: string, body?: object] {
  switch (change.kind) {
    case "add":
      return ["POST", "/api/boards", { name: change.name, showPins: change.showPins }];
    case "order":
      return ["PUT", "/api/boards", { order: change.order }];
    case "rename":
      return ["PUT", `/api/boards/${change.id}`, { name: change.name }];
    case "pins":
      return ["PUT", `/api/boards/${change.id}`, { showPins: change.showPins }];
    case "delete":
      return ["DELETE", `/api/boards/${change.id}`];
    case "intro":
      return ["PUT", "/api/settings", { intro: change.intro }];
  }
}

/** 성공한 답의 본문이 쓸 수 있는 모양인지 */
function readable(change: Change, body: any): boolean {
  if (change.kind === "delete") return true;
  if (change.kind === "intro") return typeof body?.intro === "string";
  if (change.kind === "order") return Array.isArray(body?.boards);
  return typeof body?.id === "string" && typeof body.name === "string";
}

export function readAnswer(change: Change, status: number, body: any): Answer {
  const error: string | undefined = typeof body?.error === "string" ? body.error : undefined;
  if (status >= 200 && status < 300) return readable(change, body) ? { kind: "done", body } : { kind: "unknown", status: 0 };
  const kind = status === 0 || status >= 500 ? "unknown" : "refused";
  return error === undefined ? { kind, status } : { kind, status, error };
}

function sorted(boards: ManagedBoard[], order: string[]): ManagedBoard[] {
  // 목록에 없는 게시판은 서버처럼 뒤에 둔다.
  const rank = (board: ManagedBoard) => order.indexOf(board.id) + 1 || order.length + 1;
  return [...boards].sort((a, b) => rank(a) - rank(b));
}

/** 답을 기다리는 동안 보여줄 모양. 만들기와 삭제는 답이 온 뒤에 바뀐다. */
export function preview(boards: ManagedBoard[], change: Change): ManagedBoard[] {
  if (change.kind === "order") return sorted(boards, change.order);
  if (change.kind === "rename") return boards.map((board) => (board.id === change.id ? { ...board, name: change.name.trim() } : board));
  if (change.kind === "pins") return boards.map((board) => (board.id === change.id ? { ...board, showPins: change.showPins } : board));
  return boards;
}

export const without = (boards: ManagedBoard[], id: string) => boards.filter((board) => board.id !== id);

/** before에 있었는데 after에 없는 게시판 */
export const missing = (before: ManagedBoard[], after: ManagedBoard[]) => before.filter((board) => !after.some(({ id }) => id === board.id));

/** 된 바꿈의 답을 반영한다. lost는 다른 곳에서 지워진 것을 이 답으로 알게 된 게시판. */
export function applyDone(state: ManageState, change: Change, body: any): { state: ManageState; lost: ManagedBoard[] } {
  const { boards } = state;
  const count = (id: string) => boards.find((board) => board.id === id)?.postCount ?? 0;
  const next = (list: ManagedBoard[], lost: ManagedBoard[] = []) => ({ state: { ...state, boards: list }, lost });
  switch (change.kind) {
    case "intro":
      return { state: { ...state, intro: body.intro }, lost: [] };
    case "delete":
      return next(without(boards, change.id));
    case "add":
      return next([...without(boards, body.id), { ...body, postCount: 0 }]);
    case "order": {
      const list = (body.boards as Board[]).map((board) => ({ ...board, postCount: count(board.id) }));
      return next(list, missing(boards, list));
    }
    default:
      return next(boards.map((board) => (board.id === change.id ? { ...body, postCount: count(change.id) } : board)));
  }
}

/** 답을 잃은 바꿈이 서버에 있는 것에 들어 있는지 */
export function reflects({ boards, intro }: ManageState, change: Change): boolean {
  switch (change.kind) {
    case "intro":
      return intro === change.intro;
    case "add":
      return boards.some((board) => board.name === change.name.trim() && board.showPins === change.showPins);
    case "delete":
      return !boards.some((board) => board.id === change.id);
    case "order": {
      const there = boards.map((board) => board.id);
      const wanted = change.order.filter((id) => there.includes(id));
      return there.filter((id) => wanted.includes(id)).join() === wanted.join();
    }
    case "rename":
      return boards.some((board) => board.id === change.id && board.name === change.name.trim());
    case "pins":
      return boards.some((board) => board.id === change.id && board.showPins === change.showPins);
  }
}

/** 이 바꿈의 결과가 그 곳의 그 종류에 대한 앞의 결과를 대신하는지. 순서는 모든 줄이 함께 쓰는 하나다. */
export const solves = (change: Change, slot: string, kind: Change["kind"]) => kind === change.kind && (change.kind === "order" || slot === slotOf(change));

const keepProblems = (problems: Problems, keep: (slot: string, problem: Problem) => boolean): Problems =>
  Object.fromEntries(Object.entries(problems).filter(([slot, problem]) => keep(slot, problem)));

/** 바꿈이 되면 같은 곳의 같은 종류 알림과, 그 줄의 "글이 있어서"를 지운다. */
export function clearSolved(problems: Problems, change: Change): Problems {
  return keepProblems(problems, (slot, problem) => !solves(change, slot, problem.kind) && !(problem.posts && slot === slotOf(change)));
}

/** 다시 읽어 보니 글이 없는 게시판의 "글이 있어서"를 지운다. */
export function clearEmptied(problems: Problems, boards: ManagedBoard[]): Problems {
  return keepProblems(problems, (slot, problem) => !problem.posts || boards.some((board) => board.id === slot && board.postCount > 0));
}

/** 서버가 하지 않은 것이 분명할 때의 알림 */
export function problemOf({ kind }: Change, answer: Exclude<Answer, { kind: "done" }>): Problem {
  if (answer.status === 0) return { kind, message: "연결이 끊겨서 저장하지 못했어요. 잠시 뒤에 다시 해 주세요." };
  if (answer.status === 401) return { kind, message: "로그인이 풀렸어요.", login: true };
  return { kind, message: answer.error ?? "저장하지 못했어요. 잠시 뒤에 다시 해 주세요." };
}

/** 서버가 했는지 아직 모를 때의 알림 */
export function unclearProblemOf({ kind }: Change, { status, error }: Extract<Answer, { kind: "unknown" }>): Problem {
  const why = status === 0 ? "연결이 끊겨서 " : `${error ?? "문제가 생겼어요."} `;
  return { kind, message: `${why}저장됐는지 알 수 없어요. 서버에 닿는 대로 확인할게요.` };
}
