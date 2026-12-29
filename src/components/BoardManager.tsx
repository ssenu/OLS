"use client";

import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type Announcements, type DragEndEvent, type Modifier } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent } from "react";
import { type ManagedBoard, type ManageState, type Problem } from "./board-changes";
import { Modal } from "./Modal";
import { useSaveQueue, type Spot } from "./useSaveQueue";
import "./blog.css";
import "./manage.css";

const INTRO_LIMIT = 200;
const NAME_LIMIT = 20;

/** /manage: 게시판과 소개 글. 바꿈은 하나씩 차례대로 서버에 보낸다. */
export function BoardManager({ boards, intro }: ManageState) {
  const router = useRouter();
  const queue = useSaveQueue({ boards, intro });
  const { saved, shown, pending, done, outdated, save } = queue;
  const { problems, gone } = useStillWhilePressed(queue);

  // 화면이 살아나기 전에 누른 것은 놓치므로 그동안은 막아 둔다.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  const ids = shown.map((board) => board.id);

  function move(id: string, to: number) {
    const from = ids.indexOf(id);
    // 끄는 동안 그 게시판이 사라졌으면 아무것도 옮기지 않는다.
    if (from < 0 || from === to || to < 0 || to >= ids.length) return false;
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
  /** 만들기를 누른 뒤에 스위치를 만졌으면 다음 게시판의 것이다. */
  const pinsTouched = useRef(false);

  function add(event: FormEvent) {
    event.preventDefault();
    if (adding) return;
    pinsTouched.current = false;
    save({ kind: "add", name: newName, showPins: newPins }, () => {
      // 기다리는 동안 다음 이름을 적기 시작했으면 지우지 않는다.
      setNewName((now) => (now === newName ? "" : now));
      if (!pinsTouched.current) setNewPins(false);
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
    if (asking && !queue.has(asking.id)) headingRef.current!.focus();
  }, [deleting, asking]);

  function askDelete(board: ManagedBoard) {
    // 아직 저장되지 않은 이름은 다른 게시판의 이름일 수 있어서, 저장된 이름으로 묻는다.
    if (board.postCount === 0) return setAsking(saved.boards.find(({ id }) => id === board.id) ?? board);
    queue.report({ slot: board.id, kind: "delete", posts: true, message: `글 ${board.postCount}개가 있어서 지울 수 없어요` });
  }

  // ---------- 소개 글 ----------

  /** 고치는 중인 글. null이면 서버에 있는 것을 보여준다. */
  const [draft, setDraft] = useState<string | null>(null);
  const savingIntro = pending.findLast((change) => change.kind === "intro");
  const introText = draft ?? (savingIntro?.kind === "intro" ? savingIntro.intro : saved.intro);

  function saveIntro(event: FormEvent) {
    event.preventDefault();
    const sent = introText;
    // 저장하지 못해도 적은 글은 남긴다.
    setDraft(sent);
    save({ kind: "intro", intro: sent }, () => setDraft((now) => (now === sent ? null : now)));
  }

  // ---------- 나가기 ----------

  const rootRef = useRef<HTMLDivElement>(null);
  /** 저장이 끝나면 옮겨 갈 곳 */
  const [leaving, setLeaving] = useState<string | null>(null);
  const leavingRef = useRef<string | null>(null);
  function goTo(href: string | null) {
    leavingRef.current = href;
    setLeaving(href);
  }
  useEffect(
    () => () => {
      leavingRef.current = null;
    },
    [],
  );

  /** 되지 않은 바꿈의 칸 */
  function focusOn({ slot, kind }: Spot) {
    rootRef.current?.querySelector<HTMLElement>(`[data-slot="${slot}"] [data-change="${kind}"]`)?.focus();
  }

  /** 보내는 중에 링크를 누르면, 다 되면 옮겨 가고 안 된 것이 있으면 남아서 보여준다. */
  async function leave(event: MouseEvent, href: string) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
    // 링크를 누르고 있는 사이에 온 거절은 아직 화면에 없다. 손을 떼면 보이므로 남는다.
    const unseen = queue.unseen({ problems, gone });
    if (!queue.busy() && !unseen) return;
    event.preventDefault();
    if (!queue.busy()) {
      if (unseen && unseen !== "gone") focusOn(unseen);
      return;
    }
    goTo(href);
    const failed = await queue.settled();
    // 그사이에 나갔거나 다른 링크를 눌렀다.
    if (leavingRef.current !== href) return;
    goTo(null);
    if (failed) focusOn(failed);
    else router.push(href);
  }

  return (
    <div ref={rootRef} className="blog manage">
      <header className="blog-head">
        <h1>관리</h1>
        <div className="blog-links">
          <Link href="/blog" onClick={(event) => leave(event, "/blog")}>
            블로그
          </Link>
          <Link href="/" onClick={(event) => leave(event, "/")}>
            지도
          </Link>
        </div>
      </header>
      {leaving !== null && (
        <p className="manage-leaving" role="status">
          저장하고 있어요. 저장이 끝나면 옮겨 갈게요.
          <button
            type="button"
            onClick={() => {
              const href = leaving;
              goTo(null);
              router.push(href);
            }}
          >
            기다리지 않고 나가기
          </button>
        </p>
      )}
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
                      problems={problems}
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
            <form className="manage-add" data-slot="add" aria-label="게시판 만들기" onSubmit={add}>
              <input type="text" data-change="add" aria-label="새 게시판 이름" placeholder="새 게시판 이름" maxLength={NAME_LIMIT} value={newName} onChange={(event) => setNewName(event.target.value)} />
              <PinSwitch
                checked={newPins}
                hintId={hintId}
                onChange={(checked) => {
                  pinsTouched.current = true;
                  setNewPins(checked);
                }}
              />
              <button type="submit" disabled={adding}>
                만들기
              </button>
              <ProblemText problems={problems} slot="add" />
            </form>
          </section>
          <form className="manage-panel manage-intro" data-slot="intro" aria-labelledby="manage-intro" onSubmit={saveIntro}>
            <h2 id="manage-intro">소개 글</h2>
            <textarea data-change="intro" aria-label="소개 글" rows={4} maxLength={INTRO_LIMIT} value={introText} onChange={(event) => setDraft(event.target.value)} />
            <div>
              <span>
                {introText.length}/{INTRO_LIMIT}
              </span>
              <button type="submit" disabled={savingIntro !== undefined}>
                저장
              </button>
            </div>
            <ProblemText problems={problems} slot="intro" />
          </form>
        </fieldset>
      </main>
      <p className="manage-state" role="status">
        {pending.length > 0 ? "저장하는 중…" : outdated ? "사이트가 새로 바뀌었어요. 저장된 모습은 화면을 새로 열면 보여요." : done ? "저장했어요" : ""}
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

/**
 * 누르고 있는 동안에는 그전의 것을 준다. 알림 줄이 생기거나 없어지면 누른 단추가 밀려서 눌림이 사라지는데,
 * 이름 칸을 벗어나며 저장한 답은 손을 떼기 전에 올 수 있다.
 */
function useStillWhilePressed<T>(value: T): T {
  const [pressed, setPressed] = useState(false);
  const shown = useRef(value);
  useEffect(() => {
    const down = () => setPressed(true);
    // click이 간 다음에 바꾼다.
    const up = () => setTimeout(() => setPressed(false));
    // 누름이 끝났다는 신호가 안 올 때가 있어서, 키를 누르거나 창을 떠나도 끝난 것으로 본다.
    const listeners = [["pointerdown", down], ["pointerup", up], ["pointercancel", up], ["keydown", up]] as const;
    for (const [type, listener] of listeners) window.addEventListener(type, listener, true);
    // 칸을 벗어나는 blur까지 듣지 않게 capture 없이 듣는다.
    window.addEventListener("blur", up);
    return () => {
      for (const [type, listener] of listeners) window.removeEventListener(type, listener, true);
      window.removeEventListener("blur", up);
    };
  }, []);
  if (!pressed) shown.current = value;
  return shown.current;
}

/** 줄은 위아래로만 끈다. */
const vertical: Modifier = ({ transform }) => ({ ...transform, x: 0 });

/** 그 곳의 알림들. 같은 말은 한 번만 보인다. */
function ProblemText({ problems, slot }: { problems: Problem[]; slot: string }) {
  const here = new Map(problems.filter((problem) => problem.slot === slot).map((problem) => [problem.message, problem]));
  return [...here.values()].map((problem) => (
    <p key={problem.message} className="manage-problem" role="alert">
      {problem.message}
      {problem.login && <Link href="/login?next=/manage">다시 로그인</Link>}
    </p>
  ));
}

function PinSwitch({ checked, hintId, onChange }: { checked: boolean; hintId: string; onChange: (checked: boolean) => void }) {
  return (
    <label className="manage-switch">
      <input type="checkbox" data-change="pins" role="switch" aria-describedby={hintId} checked={checked} onChange={(event) => onChange(event.target.checked)} />
      지도에 핀 표시
    </label>
  );
}

type RowProps = {
  board: ManagedBoard;
  first: boolean;
  last: boolean;
  problems: Problem[];
  hintId: string;
  onMove: (step: -1 | 1, button: HTMLButtonElement) => void;
  onRename: (name: string) => void;
  onPins: (showPins: boolean) => void;
  onDelete: () => void;
};

function BoardRow({ board, first, last, problems, hintId, onMove, onRename, onPins, onDelete }: RowProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: board.id, attributes: { roleDescription: "순서를 옮기는 손잡이" } });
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
    <li ref={setNodeRef} className="manage-row" data-slot={board.id} aria-label={board.name} data-dragging={isDragging || undefined} style={{ transform: CSS.Translate.toString(transform), transition }}>
      <button type="button" ref={setActivatorNodeRef} className="manage-handle" data-change="order" {...attributes} {...listeners} aria-label={`${board.name} 순서 옮기기`}>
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
        data-change="rename"
        aria-label="게시판 이름"
        maxLength={NAME_LIMIT}
        value={draft ?? board.name}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={onKeyDown}
        onBlur={commit}
      />
      <PinSwitch checked={board.showPins} hintId={hintId} onChange={onPins} />
      <button type="button" className="manage-delete" data-change="delete" aria-label={`${board.name} 삭제`} onClick={onDelete}>
        삭제
      </button>
      <ProblemText problems={problems} slot={board.id} />
    </li>
  );
}
