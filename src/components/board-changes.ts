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
export type Problem = { slot: string; kind: Change["kind"]; message: string; login?: boolean; posts?: boolean };
/** 확인이 끝난 알림. 열쇠는 곳(게시판 줄의 id, 만들기, 소개 글)이고 곳마다 하나다. */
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

/** 이 바꿈이 되면 그 곳의 그 종류에 대한 앞의 알림이 지나간 일이 되는지. 순서는 모든 줄이 함께 쓰는 하나다. */
export const solves = (change: Change, slot: string, kind: Change["kind"]) => kind === change.kind && (change.kind === "order" || slot === slotOf(change));

/** 답을 잃은 바꿈. queued는 잃었을 때 뒤에 줄 서 있던 바꿈들 */
export type Lost = { change: Change; queued: readonly Change[] };

/**
 * 뒤의 바꿈에 온 답이 앞의 잃은 바꿈을 대신하는지. 대신하면 앞의 것이 됐는지는 더 따지지 않고,
 * 아니면 서버에 있는 것을 다시 읽을 때까지 남는다. 뒤의 바꿈이 앞의 것을 정말 담고 있을 때만 대신한다.
 */
export function replaces(later: Change, answer: Answer["kind"], { change: earlier, queued }: Lost): boolean {
  if (later.kind !== earlier.kind) return false;
  if (later.kind === "add") return later.name.trim() === (earlier as typeof later).name.trim();
  // 순서의 목록에는, 잃기 전에 줄 세운 것만 앞의 옮김이 들어 있다. 잃은 뒤의 화면에는 없다.
  if (later.kind === "order" && answer === "done") return queued.includes(later);
  return slotOf(later) === slotOf(earlier);
}

const keepProblems = (problems: Problems, keep: (problem: Problem) => boolean): Problems =>
  Object.fromEntries(Object.entries(problems).filter(([, problem]) => keep(problem)));

/** 바꿈이 되면 같은 곳의 같은 종류 알림과, 그 줄의 "글이 있어서"를 지운다. */
export function clearSolved(problems: Problems, change: Change): Problems {
  return keepProblems(problems, (problem) => !solves(change, problem.slot, problem.kind) && !(problem.posts && problem.slot === slotOf(change)));
}

/** 다시 읽어 보니 글이 없는 게시판의 "글이 있어서"를 지운다. */
export function clearEmptied(problems: Problems, boards: ManagedBoard[]): Problems {
  return keepProblems(problems, (problem) => !problem.posts || boards.some((board) => board.id === problem.slot && board.postCount > 0));
}

/** 서버가 하지 않은 것이 분명할 때의 알림 */
export function problemOf(change: Change, answer: Exclude<Answer, { kind: "done" }>): Problem {
  const at = { slot: slotOf(change), kind: change.kind };
  if (answer.status === 0) return { ...at, message: "연결이 끊겨서 저장하지 못했어요. 잠시 뒤에 다시 해 주세요." };
  if (answer.status === 401) return { ...at, message: "로그인이 풀렸어요.", login: true };
  return { ...at, message: answer.error ?? "저장하지 못했어요. 잠시 뒤에 다시 해 주세요." };
}

/** 서버가 했는지 아직 모를 때의 알림. outdated는 더는 다시 읽을 수 없는 것 */
export function unclearProblemOf(change: Change, { status, error }: Extract<Answer, { kind: "unknown" }>, outdated = false): Problem {
  const at = { slot: slotOf(change), kind: change.kind };
  if (outdated) return { ...at, message: "저장됐는지 알 수 없어요. 화면을 새로 열어 확인해 주세요." };
  const why = status === 0 ? "연결이 끊겨서" : (error ?? "문제가 생겼어요.");
  return { ...at, message: `${why} 저장됐는지 알 수 없어요. 서버에 닿는 대로 확인할게요.` };
}
