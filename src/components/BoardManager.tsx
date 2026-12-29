"use client";

import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type Announcements, type DragEndEvent, type Modifier } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { Board } from "../lib/types";
import { Modal } from "./Modal";
import "./blog.css";
import "./manage.css";

type ManagedBoard = Board & { postCount: number };

/** 아직 서버의 답을 받지 않은 바꿈. 화면은 서버에 있는 것에 이것들을 차례로 얹어서 그린다. */
type Change =
  | { kind: "rename"; id: string; name: string }
  | { kind: "pins"; id: string; showPins: boolean }
  | { kind: "order"; id: string; order: string[] }
  | { kind: "delete"; id: string }
  | { kind: "add"; name: string; showPins: boolean }
  | { kind: "intro"; intro: string };

type Problem = { message: string; login?: boolean };

/** 오류를 보여줄 곳. 게시판 줄은 그 게시판의 id. */
const ADD = "add";
const INTRO = "intro";

const INTRO_LIMIT = 200;
const NAME_LIMIT = 20;

function sorted(boards: ManagedBoard[], order: string[]): ManagedBoard[] {
  // 목록에 없는 게시판은 서버처럼 뒤에 둔다.
  const rank = (board: ManagedBoard) => (order.indexOf(board.id) + 1 || order.length + 1);
  return [...boards].sort((a, b) => rank(a) - rank(b));
}

/** 답을 기다리는 동안 보여줄 모양. 만들기와 삭제는 답이 온 뒤에 바뀐다. */
function preview(boards: ManagedBoard[], change: Change): ManagedBoard[] {
  if (change.kind === "order") return sorted(boards, change.order);
  if (change.kind === "rename") return boards.map((board) => (board.id === change.id ? { ...board, name: change.name.trim() } : board));
  if (change.kind === "pins") return boards.map((board) => (board.id === change.id ? { ...board, showPins: change.showPins } : board));
  return boards;
}

function requestOf(change: Change): [method: string, url: string, body?: object] {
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

/** status 0은 답을 받지 못한 것 */
async function send(change: Change): Promise<{ status: number; body: any }> {
  const [method, url, body] = requestOf(change);
  try {
    // 답이 끝내 오지 않으면 뒤의 바꿈이 모두 멈추므로 기다리는 시간을 정한다.
    const res = await fetch(url, {
      method,
      headers: body && { "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    return { status: res.status, body: res.status === 204 ? null : await res.json().catch(() => null) };
  } catch {
    return { status: 0, body: null };
  }
}

function problemOf(status: number, body: { error?: string } | null): Problem {
  if (status === 0) return { message: "연결이 끊겨서 저장하지 못했어요. 잠시 뒤에 다시 해 주세요." };
  if (status === 401) return { message: "로그인이 풀렸어요.", login: true };
  return { message: body?.error ?? "저장하지 못했어요. 잠시 뒤에 다시 해 주세요." };
}

/** /manage: 게시판과 소개 글. 바꿈은 하나씩 차례대로 서버에 보낸다. */
export function BoardManager({ boards, intro }: { boards: ManagedBoard[]; intro: string }) {
  const router = useRouter();
  const [saved, setSaved] = useState({ boards, intro });
  const [pending, setPending] = useState<Change[]>([]);
  const [problems, setProblems] = useState<Record<string, Problem>>({});
  /** 사라진 게시판처럼 붙일 줄이 없는 알림 */
  const [gone, setGone] = useState("");
  const [done, setDone] = useState(false);

  // 화면이 살아나기 전에 누른 것은 놓치므로 그동안은 막아 둔다.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  /** 서버에 있다고 아는 것. 답을 처리할 때는 그리기를 기다리지 않고 최신 값이 필요하다. */
  const savedRef = useRef(saved);
  const queue = useRef(Promise.resolve());
  const waiting = useRef(0);

  function keep(next: Partial<typeof saved>) {
    savedRef.current = { ...savedRef.current, ...next };
    setSaved(savedRef.current);
  }

  // 다시 받은 서버 화면에서는 글 수만 가져온다. 화면은 뒤늦게 올 수 있어서, 이름과 순서까지 받으면
  // 그 사이에 저장한 것이 옛것으로 돌아간다. 그것들은 저장할 때마다 서버가 답으로 준다.
  useEffect(() => {
    const counts = new Map(boards.map((board) => [board.id, board.postCount]));
    keep({ boards: savedRef.current.boards.map((board) => ({ ...board, postCount: counts.get(board.id) ?? board.postCount })) });
  }, [boards]);

  function save(change: Change, onSaved?: () => void) {
    const key = change.kind === "add" ? ADD : change.kind === "intro" ? INTRO : change.id;
    waiting.current += 1;
    setPending((list) => [...list, change]);
    setProblems(({ [key]: _, ...rest }) => rest);
    setGone("");
    setDone(false);

    queue.current = queue.current.then(async () => {
      const { status, body } = await send(change);
      const ok = status >= 200 && status < 300;
      const before = savedRef.current.boards;
      const count = (id: string) => before.find((board) => board.id === id)?.postCount ?? 0;
      // 앞의 답에서 이미 뺐으면 그때의 알림을 둔다.
      const lost = (list: ManagedBoard[]) =>
        list.length && setGone(list.map((board) => `'${board.name}' 게시판은 다른 곳에서 지워져서 목록에서 뺐어요.`).join(" "));

      if (ok) {
        if (change.kind === "intro") keep({ intro: body.intro });
        else if (change.kind === "delete") keep({ boards: before.filter((board) => board.id !== change.id) });
        else if (change.kind === "add") keep({ boards: [...before.filter((board) => board.id !== body.id), { ...body, postCount: 0 }] });
        else if (change.kind === "order") {
          const next = (body.boards as Board[]).map((board) => ({ ...board, postCount: count(board.id) }));
          keep({ boards: next });
          lost(before.filter((board) => !next.some(({ id }) => id === board.id)));
        } else keep({ boards: before.map((board) => (board.id === change.id ? { ...body, postCount: count(change.id) } : board)) });
        onSaved?.();
      } else if (status === 404 && "id" in change) {
        lost(before.filter((board) => board.id === change.id));
        keep({ boards: before.filter((board) => board.id !== change.id) });
      } else {
        setProblems((all) => ({ ...all, [key]: problemOf(status, body) }));
      }

      setPending((list) => list.filter((item) => item !== change));
      waiting.current -= 1;
      if (waiting.current > 0) return;
      setDone(ok);
      // 다른 화면에 남아 있는 옛 탭, 핀, 소개 글을 버리고 글 수를 새로 받는다.
      // 서버에 닿지 않거나 로그인이 풀렸을 때 부르면 화면을 떠나게 되므로 부르지 않는다.
      if (status === 0 || status === 401 || status >= 500) return;
      router.refresh();
    });
  }

  const shown = pending.reduce(preview, saved.boards);
  const ids = shown.map((board) => board.id);

  function move(id: string, to: number) {
    const from = ids.indexOf(id);
    if (from === to || to < 0 || to >= ids.length) return false;
    save({ kind: "order", id, order: arrayMove(ids, from, to) });
    return true;
  }

  /** ↑↓를 누르면 줄이 옮겨지면서 초점을 잃을 수 있어서, 누른 단추를 적어 두었다가 다시 준다. */
  const refocus = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    refocus.current?.focus();
    refocus.current = null;
  });

  // ---------- 끌어서 옮기기 ----------

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const nameOf = (id: string | number) => shown.find((board) => board.id === id)?.name ?? "";
  const spot = (id: string | number) => `${ids.length}개 중 ${ids.indexOf(String(id)) + 1}번째`;
  const announcements: Announcements = {
    onDragStart: ({ active }) => `${nameOf(active.id)} 게시판을 들었어요. ${spot(active.id)}예요.`,
    onDragOver: ({ active, over }) => (over ? `${nameOf(active.id)} 게시판, ${spot(over.id)} 자리예요.` : undefined),
    onDragEnd: ({ active, over }) => `${nameOf(active.id)} 게시판을 ${spot(over?.id ?? active.id)} 자리에 놓았어요.`,
    onDragCancel: () => "옮기기를 그만뒀어요. 원래 자리로 돌아가요.",
  };

  function onDragEnd({ active, over }: DragEndEvent) {
    if (over) move(String(active.id), ids.indexOf(String(over.id)));
  }

  const dndId = useId();
  const hintId = useId();

  // ---------- 만들기, 삭제 ----------

  const [newName, setNewName] = useState("");
  const [newPins, setNewPins] = useState(false);
  const adding = pending.some((change) => change.kind === "add");

  function add(event: FormEvent) {
    event.preventDefault();
    if (adding) return;
    save({ kind: "add", name: newName, showPins: newPins }, () => {
      // 기다리는 동안 다음 이름을 적기 시작했으면 지우지 않는다.
      setNewName((now) => (now === newName ? "" : now));
      setNewPins(false);
    });
  }

  /** 지울지 묻고 있는 게시판. 지워진 뒤에도 창을 닫을 때까지 이름이 필요하다. */
  const [asking, setAsking] = useState<ManagedBoard | null>(null);
  const deleting = pending.some((change) => change.kind === "delete" && change.id === asking?.id);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // 답이 와서 더 지우는 중이 아니면 창을 닫는다. 결과는 줄에 보인다.
  const sentDelete = useRef(false);
  // 오류가 보이는 화면에 "삭제"가 다시 눌리는 창이 남지 않게, 그리기 전에 닫는다.
  useLayoutEffect(() => {
    if (!sentDelete.current || deleting) return;
    sentDelete.current = false;
    // 그냥 없애지 않고 닫아야 초점이 누른 "삭제"로 돌아간다. 그 줄이 사라졌으면 제목으로 보낸다.
    document.querySelector<HTMLDialogElement>(".manage-confirm")!.close();
    if (!savedRef.current.boards.some((board) => board.id === asking?.id)) headingRef.current!.focus();
  }, [deleting, asking]);

  function askDelete(board: ManagedBoard) {
    if (board.postCount === 0) return setAsking(board);
    setGone("");
    setProblems((all) => ({ ...all, [board.id]: { message: `글 ${board.postCount}개가 있어서 지울 수 없어요` } }));
  }

  // ---------- 소개 글 ----------

  /** 고치는 중인 글. null이면 서버에 있는 것을 보여준다. */
  const [draft, setDraft] = useState<string | null>(null);
  const savingIntro = pending.findLast((change) => change.kind === "intro");
  const introText = draft ?? savingIntro?.intro ?? saved.intro;

  function saveIntro(event: FormEvent) {
    event.preventDefault();
    const sent = introText;
    // 저장하지 못해도 적은 글은 남긴다.
    setDraft(sent);
    save({ kind: "intro", intro: sent }, () => setDraft((now) => (now === sent ? null : now)));
  }

  return (
    <div className="blog manage">
      <header className="blog-head">
        <h1>관리</h1>
        <div className="blog-links">
          <Link href="/blog">블로그</Link>
          <Link href="/">지도</Link>
        </div>
      </header>
      <main>
        <fieldset disabled={!ready}>
          <section className="manage-panel" aria-labelledby="manage-boards">
            <h2 id="manage-boards" ref={headingRef} tabIndex={-1}>
              게시판
            </h2>
            <p id={hintId} className="manage-hint">
              켜면 이 게시판의 글이 지도에 핀으로 보여요. 장소가 없는 글은 보이지 않아요.
            </p>
            <p className="manage-gone" role="alert">
              {gone}
            </p>
            <DndContext
              id={dndId}
              sensors={sensors}
              collisionDetection={closestCenter}
              modifiers={[vertical]}
              onDragEnd={onDragEnd}
              accessibility={{
                announcements,
                screenReaderInstructions: {
                  draggable: "순서를 옮기려면 스페이스나 엔터를 누르고, 위아래 화살표로 옮긴 뒤 다시 눌러 놓아요. 그만두려면 Escape를 눌러요.",
                },
              }}
            >
              <SortableContext items={ids} strategy={verticalListSortingStrategy}>
                <ul className="manage-list" aria-label="게시판 목록">
                  {shown.map((board, index) => (
                    <BoardRow
                      key={board.id}
                      board={board}
                      first={index === 0}
                      last={index === shown.length - 1}
                      problem={problems[board.id]}
                      hintId={hintId}
                      onMove={(step, button) => {
                        // 끝이라서 옮기지 않으면 다시 그리지 않으므로 적어 두지 않는다.
                        if (move(board.id, index + step)) refocus.current = button;
                      }}
                      onRename={(name) => save({ kind: "rename", id: board.id, name })}
                      onPins={(showPins) => save({ kind: "pins", id: board.id, showPins })}
                      onDelete={() => askDelete(board)}
                    />
                  ))}
                </ul>
              </SortableContext>
            </DndContext>
            <form className="manage-add" aria-label="게시판 만들기" onSubmit={add}>
              <input type="text" aria-label="새 게시판 이름" placeholder="새 게시판 이름" maxLength={NAME_LIMIT} value={newName} onChange={(event) => setNewName(event.target.value)} />
              <PinSwitch checked={newPins} hintId={hintId} onChange={setNewPins} />
              <button type="submit" disabled={adding}>
                만들기
              </button>
              <ProblemText problem={problems[ADD]} />
            </form>
          </section>
          <form className="manage-panel manage-intro" aria-labelledby="manage-intro" onSubmit={saveIntro}>
            <h2 id="manage-intro">소개 글</h2>
            <textarea aria-label="소개 글" rows={4} maxLength={INTRO_LIMIT} value={introText} onChange={(event) => setDraft(event.target.value)} />
            <div>
              <span>
                {introText.length}/{INTRO_LIMIT}
              </span>
              <button type="submit" disabled={savingIntro !== undefined}>
                저장
              </button>
            </div>
            <ProblemText problem={problems[INTRO]} />
          </form>
        </fieldset>
      </main>
      <p className="manage-state" role="status">
        {pending.length > 0 ? "저장하는 중…" : done ? "저장했어요" : ""}
      </p>
      {asking && (
        <Modal className="manage-confirm" aria-labelledby="manage-confirm-title" locked={deleting} onClose={() => setAsking(null)}>
          <h2 id="manage-confirm-title">'{asking.name}' 게시판을 지울까요?</h2>
          <p>되돌릴 수 없어요.</p>
          <div>
            <button type="button" disabled={deleting} onClick={(event) => event.currentTarget.closest("dialog")!.close()}>
              취소
            </button>
            <button
              type="button"
              className="danger"
              disabled={deleting}
              onClick={() => {
                sentDelete.current = true;
                save({ kind: "delete", id: asking.id });
              }}
            >
              {deleting ? "지우는 중…" : "삭제"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** 줄은 위아래로만 끈다. */
const vertical: Modifier = ({ transform }) => ({ ...transform, x: 0 });

function ProblemText({ problem }: { problem: Problem | undefined }) {
  if (!problem) return null;
  return (
    <p className="manage-problem" role="alert">
      {problem.message}
      {problem.login && <Link href="/login?next=/manage">다시 로그인</Link>}
    </p>
  );
}

function PinSwitch({ checked, hintId, onChange }: { checked: boolean; hintId: string; onChange: (checked: boolean) => void }) {
  return (
    <label className="manage-switch">
      <input type="checkbox" role="switch" aria-describedby={hintId} checked={checked} onChange={(event) => onChange(event.target.checked)} />
      지도에 핀 표시
    </label>
  );
}

type RowProps = {
  board: ManagedBoard;
  first: boolean;
  last: boolean;
  problem: Problem | undefined;
  hintId: string;
  onMove: (step: -1 | 1, button: HTMLButtonElement) => void;
  onRename: (name: string) => void;
  onPins: (showPins: boolean) => void;
  onDelete: () => void;
};

function BoardRow({ board, first, last, problem, hintId, onMove, onRename, onPins, onDelete }: RowProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: board.id });
  /** 고치는 중인 이름. null이면 게시판의 이름을 보여준다. */
  const [draft, setDraft] = useState<string | null>(null);

  function commit() {
    if (draft === null) return;
    setDraft(null);
    if (draft.trim() !== board.name) onRename(draft);
  }

  function onKeyDown(event: KeyboardEvent) {
    // 한글을 조합하는 중의 Enter와 Escape는 글자에 대한 것이다.
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") commit();
    if (event.key === "Escape") setDraft(null);
  }

  return (
    <li ref={setNodeRef} className="manage-row" aria-label={board.name} data-dragging={isDragging || undefined} style={{ transform: CSS.Translate.toString(transform), transition }}>
      <button type="button" ref={setActivatorNodeRef} className="manage-handle" {...attributes} {...listeners} aria-label={`${board.name} 순서 옮기기`}>
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M9 5h.01v.01H9zM15 5h.01v.01H15zM9 12h.01v.01H9zM15 12h.01v.01H15zM9 19h.01v.01H9zM15 19h.01v.01H15z" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" />
        </svg>
      </button>
      {/* disabled로 하면 끝까지 옮겼을 때 초점을 잃는다. */}
      <button type="button" className="manage-up" aria-label={`${board.name} 위로`} aria-disabled={first} onClick={(event) => onMove(-1, event.currentTarget)}>
        ↑
      </button>
      <button type="button" className="manage-down" aria-label={`${board.name} 아래로`} aria-disabled={last} onClick={(event) => onMove(1, event.currentTarget)}>
        ↓
      </button>
      <input
        type="text"
        className="manage-name"
        aria-label="게시판 이름"
        maxLength={NAME_LIMIT}
        value={draft ?? board.name}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={onKeyDown}
        onBlur={commit}
      />
      <PinSwitch checked={board.showPins} hintId={hintId} onChange={onPins} />
      <button type="button" className="manage-delete" aria-label={`${board.name} 삭제`} onClick={onDelete}>
        삭제
      </button>
      <ProblemText problem={problem} />
    </li>
  );
}
