"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type SyntheticEvent } from "react";
import { Boards } from "../components/Boards";
import { Logo } from "../components/Logo";
import { usePostShell } from "../components/PostShell";
import type { Board, ShelfPost } from "../lib/types";
import { readAddress, writeAddress, type View } from "./address";
import { Rows } from "./Rows";
import { change, daysOf, settle, shownPosts, start, yearsOf, type Change, type HomeState, type Stock } from "./shelf";
import { useRestingMouse } from "./useRestingMouse";
import { Year } from "./Year";
import "./home.css";

type Props = {
  /** 모든 글의 요약. 최신 글부터 */
  posts: ShelfPost[];
  boards: Board[];
  thisYear: number;
  /** 주소와 쿠키에서 읽은, 처음에 보일 것 */
  view: View;
  intro: string;
  loggedIn: boolean;
};

/**
 * 첫 화면. PC는 왼쪽에 달력, 오른쪽에 글 목록이고 폰은 위에서 아래로 이어진다. 모양은 CSS로만 나뉜다.
 * 해와 게시판으로 거르는 일은 브라우저가 한다. 글이 열려도 뒤에 그대로 남아 있다.
 */
export function Home({ posts, boards, thisYear, view, intro, loggedIn }: Props) {
  const { open, lastPostId } = usePostShell();
  const stock = useMemo<Stock>(() => ({ posts, boards, thisYear, countryOf: () => null }), [posts, boards, thisYear]);

  const [first] = useState(() => start(stock, view));
  const [saved, setSaved] = useState<HomeState>(() => (lastPostId === null ? first : change(stock, first, { type: "closed", id: lastPostId })));
  // 글을 지우거나 고친 뒤에 서버의 자료가 바뀌었으면 있는 것으로 고른다.
  const state = settle(stock, saved);
  const act = useCallback((what: Change) => setSaved((now) => change(stock, settle(stock, now), what)), [stock]);

  const listRef = useRef<HTMLDivElement>(null);
  const resting = useRestingMouse();
  /** 글을 막 닫았다. 다음에 그릴 때 읽던 글을 보이고 초점을 준다. */
  const returning = useRef(false);
  const wasOpen = useRef(lastPostId !== null);
  /** 마지막으로 맞춘 주소와, 고른 것을 마지막으로 적은 주소 */
  const matched = useRef<string | null>(null);
  const written = useRef(writeAddress(first));

  // 주소를 따르는 일. 글이 열려 있는 동안의 주소는 글의 것이라서 마지막 값을 지킨다.
  const query = useSearchParams().toString();
  useLayoutEffect(() => {
    const closed = wasOpen.current && !open;
    wasOpen.current = open;
    if (open) return;
    let next = state;
    const now = window.location.pathname + window.location.search;
    if (matched.current !== null && matched.current !== now) {
      next = change(stock, next, { type: "go", view: { ...readAddress(new URLSearchParams(window.location.search), next.mode), mode: "cal" } });
    }
    matched.current = now;
    if (closed) {
      // 닫는 단추를 누른 자리에 있던 마우스가 다른 글을 고르지 않게 한다.
      resting.current = true;
      const read = lastPostId === null ? next : change(stock, next, { type: "closed", id: lastPostId });
      returning.current = read !== next;
      next = read;
    }
    if (next !== state) setSaved(next);
    // 고른 것이 바뀔 때마다 할 일이 아니다.
  }, [open, query]);

  useLayoutEffect(() => {
    if (!returning.current) return;
    returning.current = false;
    const item = listRef.current!.querySelector<HTMLElement>("[aria-current]");
    if (!item) return;
    item.focus({ preventScroll: true });
    // 뒤로 가기로 닫으면, 이 일이 끝나자마자 브라우저가 스크롤을 글을 열던 자리로 되돌린다. 그리기 직전에 다시 맞춘다.
    const frame = requestAnimationFrame(() => reveal(item, "auto"));
    return () => cancelAnimationFrame(frame);
  }, [saved]);

  // 고른 것을 주소에 적는다. 방문 기록의 칸은 늘리지 않는다.
  useEffect(() => {
    const next = writeAddress(state);
    if (open || next === written.current) return;
    written.current = next;
    matched.current = next;
    window.history.replaceState(null, "", next);
  }, [open, state]);

  const shown = useMemo(() => shownPosts(stock, state), [stock, state]);
  const days = useMemo(() => daysOf(shown), [shown]);
  const picked = shown.find(({ id }) => id === state.picked);

  /** 마우스가 올라가거나 초점이 간 글을 고른다. */
  function pickAt(event: SyntheticEvent) {
    const id = (event.target as Element).closest<HTMLElement>("[data-id]")?.dataset.id;
    if (id !== undefined && id !== state.picked && !returning.current) act({ type: "pick", id });
  }

  const goTo = useCallback(
    (id: string) => {
      act({ type: "pick", id });
      reveal(listRef.current!.querySelector<HTMLElement>(`[data-id="${id}"]`)!, "smooth");
    },
    [act],
  );

  /** 목록이 통째로 바뀌면 처음부터 보인다. */
  function pickYear(year: number) {
    act({ type: "year", year });
    if (listRef.current!.getBoundingClientRect().top < 0) window.scrollTo(0, 0);
  }

  const hover = (event: PointerEvent) => {
    if (event.pointerType === "mouse" && !resting.current) pickAt(event);
  };

  return (
    <main className="home" onPointerOver={hover} onPointerMove={hover} onFocus={pickAt}>
      <div className="side">
        <h1>
          <Logo weather={picked?.weather ?? null} />
        </h1>
        <p className="intro">{intro}</p>
        <div className="one">
          <div className="pick" role="group" aria-label="연도">
            {yearsOf(stock, state.board).map((year) => (
              <button key={year} type="button" className="word" aria-pressed={year === state.year} onClick={() => pickYear(year)}>
                {year}
              </button>
            ))}
          </div>
        </div>
        <div className="panel">
          <Year key={state.year} year={state.year} days={days} pressed={picked?.date ?? null} onPick={goTo} />
        </div>
      </div>
      <div className="main">
        <Boards boards={boards} current={state.board} loggedIn={loggedIn} onPick={(board) => act({ type: "board", board })} />
        <div ref={listRef} className="rows">
          {shown.length > 0 ? <Rows posts={shown} picked={state.picked} /> : <Empty loggedIn={loggedIn} />}
        </div>
        <footer className="foot">
          날씨 <a href="https://open-meteo.com/">Open-Meteo</a>
        </footer>
      </div>
    </main>
  );
}

function Empty({ loggedIn }: { loggedIn: boolean }) {
  return (
    <div className="empty">
      <p>아직 글이 없어요</p>
      {loggedIn && <a href="/write">글쓰기</a>}
    </div>
  );
}

/** 화면 밖에 있을 때만 가운데로 가져온다. */
function reveal(item: HTMLElement, behavior: "auto" | "smooth") {
  const { top, bottom } = item.getBoundingClientRect();
  if (top >= 0 && bottom <= window.innerHeight) return;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  item.scrollIntoView({ block: "center", behavior: still ? "auto" : behavior });
}
