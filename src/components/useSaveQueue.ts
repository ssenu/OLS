"use client";

import { unstable_isUnrecognizedActionError } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { readManageState } from "../app/manage/actions";
import {
  applyDone,
  clearEmptied,
  clearSolved,
  missing,
  preview,
  problemOf,
  readAnswer,
  reflects,
  requestOf,
  slotOf,
  solves,
  unclearProblemOf,
  without,
  type Answer,
  type Change,
  type ManagedBoard,
  type ManageState,
  type Problem,
  type Problems,
} from "./board-changes";

const WAIT = 20_000;

// 화면을 나갔다가 돌아와도 바꿈은 하나의 줄로 차례대로 간다.
let writes: Promise<void> = Promise.resolve();
let inFlight = 0;
/** 이 탭에서 바꾼 적이 있으면, 다시 연 화면이 받은 것은 옛것일 수 있다. */
let touched = false;
let guarded = false;

/** 보내는 중에 창을 닫거나 새로 고치면 브라우저가 묻게 한다. */
function guardUnload() {
  if (guarded) return;
  guarded = true;
  window.addEventListener("beforeunload", (event) => {
    if (inFlight === 0) return;
    event.preventDefault();
    event.returnValue = "";
  });
}

async function send(change: Change): Promise<Answer> {
  const [method, url, body] = requestOf(change);
  try {
    // 답이 끝내 오지 않으면 뒤의 바꿈이 모두 멈추므로 기다리는 시간을 정한다.
    const res = await fetch(url, {
      method,
      headers: body && { "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(WAIT),
    });
    return readAnswer(change, res.status, res.status === 204 ? null : await res.json().catch(() => null));
  } catch {
    return readAnswer(change, 0, null);
  }
}

/** 서버 액션은 끊을 수 없고, 화면을 옮기면 끝나지 않을 수도 있다. */
function read(): Promise<ManageState | null> {
  const late = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), WAIT));
  return Promise.race([readManageState(), late]);
}

const goneText = (boards: ManagedBoard[]) => boards.map((board) => `'${board.name}' 게시판은 다른 곳에서 지워져서 목록에서 뺐어요.`).join(" ");

/** 알림이 있는 곳 */
export type Spot = { slot: string; kind: Change["kind"] };

const spotOf = (change: Change): Spot => ({ slot: slotOf(change), kind: change.kind });

type Unclear = { change: Change; answer: Extract<Answer, { kind: "unknown" }>; onSaved?: () => void };

/**
 * 관리 화면의 저장. 서버에 있다고 아는 것(saved)에 답을 기다리는 바꿈(pending)을 얹어 보여주고,
 * 바꿈은 하나씩 차례대로 보낸다. 다 보낸 뒤에는 서버에 있는 것을 다시 읽는다.
 */
export function useSaveQueue(initial: ManageState) {
  const [saved, setSaved] = useState(initial);
  const [pending, setPending] = useState<Change[]>([]);
  const [problems, setProblems] = useState<Problems>({});
  /** 사라진 게시판처럼 붙일 줄이 없는 알림 */
  const [gone, setGone] = useState("");
  const [done, setDone] = useState(false);
  /** 사이트가 새로 올라가서 다시 읽을 수 없다. */
  const [outdated, setOutdated] = useState(false);
  const outdatedRef = useRef(false);
  /** 누르는 동안에는 화면이 알림을 늦게 보여줘서, 지금의 알림을 따로 안다. */
  const problemsRef = useRef<Problems>({});
  const goneRef = useRef("");

  /** 답을 처리할 때는 그리기를 기다리지 않고 최신 값이 필요하다. */
  const savedRef = useRef(saved);
  const waiting = useRef(0);
  /** 시작한 바꿈의 수. 읽어 달라고 한 뒤에 늘었으면 읽어 온 것은 옛것일 수 있다. */
  const started = useRef(0);
  /** 쉬다가 다시 보내기 시작한 뒤의 일. unsolved는 되지 않은 것 가운데 아직 대신할 것이 없는 것 */
  const run = useRef<{ failed: boolean; unsolved: Spot[]; answered: boolean }>({ failed: false, unsolved: [], answered: false });
  const unclear = useRef<Unclear[]>([]);
  const mounted = useRef(false);
  const retry = useRef<ReturnType<typeof setTimeout>>(undefined);
  const delay = useRef(1000);

  function keep(next: ManageState) {
    savedRef.current = next;
    setSaved(next);
  }

  function amend(next: (all: Problems) => Problems) {
    problemsRef.current = next(problemsRef.current);
    setProblems(problemsRef.current);
  }

  function report(slot: string, problem: Problem) {
    amend((all) => ({ ...all, [slot]: problem }));
  }

  function announce(text: string) {
    goneRef.current = text;
    setGone(text);
  }

  function lose(boards: ManagedBoard[]) {
    if (boards.length) announce(goneText(boards));
  }

  function fail(change: Change) {
    run.current.failed = true;
    run.current.unsolved.push(spotOf(change));
  }

  /** 된 바꿈은 앞서 되지 않은 같은 것을 대신한다. */
  function solve(change: Change) {
    run.current.unsolved = run.current.unsolved.filter(({ slot, kind }) => !solves(change, slot, kind));
    amend((all) => clearSolved(all, change));
  }

  /** 더는 다시 읽을 수 없다. 답을 잃은 것은 새로 열어야 알 수 있다. */
  function outdate() {
    outdatedRef.current = true;
    setOutdated(true);
    for (const { change } of unclear.current) report(slotOf(change), { kind: change.kind, message: "저장됐는지 알 수 없어요. 화면을 새로 열어 확인해 주세요." });
    unclear.current = [];
  }

  /** 다시 읽은 것을 받아들이고, 답을 잃었던 바꿈이 됐는지 알린다. */
  function adopt(state: ManageState) {
    const deleting = unclear.current.map(({ change }) => (change.kind === "delete" ? change.id : ""));
    lose(missing(savedRef.current.boards, state.boards).filter((board) => !deleting.includes(board.id)));
    keep(state);
    amend((all) => clearEmptied(all, state.boards));
    if (unclear.current.length === 0) return;
    for (const { change, answer, onSaved } of unclear.current) {
      if (reflects(state, change)) {
        solve(change);
        onSaved?.();
      } else {
        fail(change);
        report(slotOf(change), problemOf(change, answer));
      }
    }
    unclear.current = [];
    setDone(!run.current.failed);
  }

  /** 서버에 닿지 않으면 화면에 있는 동안 다시 해 본다. */
  async function sync() {
    clearTimeout(retry.current);
    retry.current = undefined;
    const asked = started.current;
    await writes;
    // 그 사이에 새로 바꿨으면 그것을 보낸 뒤에 다시 읽는다.
    const stale = () => started.current !== asked || waiting.current > 0;
    if (stale()) return;
    if (outdatedRef.current) return outdate();
    try {
      const state = await read();
      if (!mounted.current || stale()) return;
      delay.current = 1000;
      if (state) return adopt(state);
      for (const { change } of unclear.current) report(slotOf(change), problemOf(change, { kind: "refused", status: 401 }));
      unclear.current = [];
    } catch (error) {
      if (!mounted.current || stale()) return;
      // 서버를 새로 올리면 액션의 이름이 바뀌어서, 새로 열기 전에는 몇 번을 물어도 같다.
      if (unstable_isUnrecognizedActionError(error)) return outdate();
      retry.current = setTimeout(() => void sync(), delay.current);
      delay.current = Math.min(delay.current * 2, 10_000);
    }
  }

  async function step(change: Change, onSaved?: () => void) {
    let status = 0;
    try {
      const answer = await send(change);
      status = answer.kind === "done" ? 200 : answer.status;
      const state = savedRef.current;
      // 지난번의 알림은 새 답이 올 때 지운다. 누르는 순간에 지우면 화면이 밀려서 누른 것이 빗나간다.
      if (!run.current.answered) announce("");
      run.current.answered = true;
      // 새 답이 왔으니 앞서 답을 잃은 같은 것이 됐는지는 더 따지지 않는다.
      unclear.current = unclear.current.filter((item) => !solves(change, slotOf(item.change), item.change.kind));

      if (answer.kind === "done") {
        const next = applyDone(state, change, answer.body);
        keep(next.state);
        lose(next.lost);
        solve(change);
        onSaved?.();
      } else if (answer.kind === "unknown") {
        unclear.current.push({ change, answer, onSaved });
        report(slotOf(change), unclearProblemOf(change, answer));
      } else {
        fail(change);
        if (answer.status === 404 && "id" in change) {
          lose(state.boards.filter((board) => board.id === change.id));
          keep({ ...state, boards: without(state.boards, change.id) });
        } else report(slotOf(change), problemOf(change, answer));
      }
    } finally {
      setPending((list) => list.filter((item) => item !== change));
      waiting.current -= 1;
      inFlight -= 1;
      if (waiting.current === 0) {
        setDone(!run.current.failed && unclear.current.length === 0);
        // 로그인이 풀렸으면 읽을 수 없다.
        if (status !== 401) void sync();
      }
    }
  }

  function save(change: Change, onSaved?: () => void) {
    if (waiting.current === 0) run.current = { failed: false, unsolved: [], answered: false };
    waiting.current += 1;
    started.current += 1;
    inFlight += 1;
    touched = true;
    guardUnload();
    setPending((list) => [...list, change]);
    setDone(false);
    // 한 번의 실패로 뒤의 바꿈이 멈추지 않게 한다.
    writes = writes.then(() => step(change, onSaved)).catch((error) => console.error(error));
  }

  // 연결되자마자 다시 읽는다.
  const syncRef = useRef(sync);
  syncRef.current = sync;
  useEffect(() => {
    mounted.current = true;
    if (touched) void syncRef.current();
    const online = () => retry.current !== undefined && void syncRef.current();
    window.addEventListener("online", online);
    return () => {
      mounted.current = false;
      clearTimeout(retry.current);
      window.removeEventListener("online", online);
    };
  }, []);

  /** 보내는 것이 모두 끝나기를 기다리고, 되지 않은(또는 모르는) 채로 남은 첫 곳을 준다. */
  async function settled(): Promise<Spot | undefined> {
    while (waiting.current > 0) await writes;
    const unknown = unclear.current[0]?.change;
    return run.current.unsolved[0] ?? (unknown && spotOf(unknown));
  }

  /** 화면에 보이는 것(shown)에 아직 없는 알림. 게시판이 사라졌다는 알림은 붙을 곳이 없다. */
  function unseen(shown: { problems: Problems; gone: string }): Spot | "gone" | undefined {
    const found = Object.entries(problemsRef.current).find(([slot, problem]) => shown.problems[slot] !== problem);
    if (found) return { slot: found[0], kind: found[1].kind };
    return goneRef.current && goneRef.current !== shown.gone ? "gone" : undefined;
  }

  return {
    saved,
    shown: pending.reduce(preview, saved.boards),
    pending,
    problems,
    gone,
    done,
    outdated,
    save,
    report(slot: string, problem: Problem) {
      announce("");
      report(slot, problem);
    },
    unseen,
    busy: () => waiting.current > 0,
    settled,
    has: (id: string) => savedRef.current.boards.some((board) => board.id === id),
  };
}
