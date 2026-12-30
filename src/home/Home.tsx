"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent, type SyntheticEvent } from "react";
import { AtlasMap, type AtlasHandle, type AtlasPin } from "../atlas/AtlasMap";
import { COUNTRIES, countryOf } from "../atlas/countries";
import { toMap } from "../atlas/projection";
import { Boards } from "../components/Boards";
import { Logo } from "../components/Logo";
import { isPlainClick } from "../components/plain-click";
import { usePostShell } from "../components/PostShell";
import type { Board, CountryId, ShelfPost, Spot } from "../lib/types";
import { MODE_COOKIE, readAddress, writeAddress, type Mode, type View } from "./address";
import { Flip } from "./Flip";
import { Rows } from "./Rows";
import { change, daysOf, settle, shownPosts, start, yearsOf, type Change, type HomeState, type Stock } from "./shelf";
import { useRestingMouse } from "./useRestingMouse";
import { Year } from "./Year";
import "./home.css";

type Props = {
  /** 모든 글의 요약. 최신 글부터 */
  posts: ShelfPost[];
  /** 핀의 자리. 핀을 켠 게시판의 글만 있다. */
  spots: Spot[];
  boards: Board[];
  thisYear: number;
  /** 주소와 쿠키에서 읽은, 처음에 보일 것 */
  view: View;
  intro: string;
  loggedIn: boolean;
};

/**
 * 첫 화면. PC는 왼쪽에 달력이나 지도, 오른쪽에 글 목록이고 폰은 위에서 아래로 이어진다. 모양은 CSS로만 나뉜다.
 * 해와 게시판으로 거르는 일은 브라우저가 한다. 글이 열려도 뒤에 그대로 남아 있다.
 */
export function Home({ posts, spots, boards, thisYear, view, intro, loggedIn }: Props) {
  const { open, lastPostId } = usePostShell();
  const places = useMemo(() => new Map(spots.map((spot) => [spot.id, { country: countryOf(spot), at: toMap(spot) }])), [spots]);
  const stock = useMemo<Stock>(() => ({ posts, boards, thisYear, countryOf: (id) => places.get(id)?.country ?? null }), [posts, boards, thisYear, places]);

  const [first] = useState(() => start(stock, view));
  const [saved, setSaved] = useState<HomeState>(() => (lastPostId === null ? first : change(stock, first, { type: "closed", id: lastPostId })));
  // 글을 지우거나 고친 뒤에 서버의 자료가 바뀌었으면 있는 것으로 고른다.
  const state = settle(stock, saved);
  const act = useCallback((what: Change) => setSaved((now) => change(stock, settle(stock, now), what)), [stock]);

  const listRef = useRef<HTMLDivElement>(null);
  const resting = useRestingMouse();
  /** 글을 막 닫았다. 다음에 그릴 때 읽던 글을 보이고 초점을 준다. */
  const returning = useRef(false);
  /** 닫은 글이 열 때 고른 그 글인지 */
  const stayed = useRef(false);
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
      next = change(stock, next, { type: "go", view: readAddress(new URLSearchParams(window.location.search), next.mode) });
    }
    matched.current = now;
    if (closed) {
      // 닫는 단추를 누른 자리에 있던 마우스가 다른 글을 고르지 않게 한다.
      resting.current = true;
      const read = lastPostId === null ? next : change(stock, next, { type: "closed", id: lastPostId });
      returning.current = read !== next;
      stayed.current = next.picked === lastPostId;
      next = read;
    }
    if (next !== state) setSaved(next);
    // 고른 것이 바뀔 때마다 할 일이 아니다.
  }, [open, query]);

  useLayoutEffect(() => {
    if (!returning.current) return;
    returning.current = false;
    const item = chosen(listRef.current);
    if (!item) return;
    item.focus({ preventScroll: true });
    // 뒤로 가기로 닫으면, 이 일이 끝나자마자 브라우저가 스크롤을 글을 열던 자리로 되돌린다. 그리기 직전에 다시 맞춘다.
    // 열었던 그 글을 닫았으면, 화면 끝에 반쯤 걸쳐 있었어도 그대로 둔다.
    const frame = requestAnimationFrame(() => (stayed.current && isPartlySeen(item)) || reveal(item, "auto"));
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

  // 여는 글의 사진과 OLS의 O에만 옮겨 갈 이름을 붙인다. 마우스를 올릴 때마다 붙였다 떼면 사진이 깜박인다.
  // 공유 링크의 글을 닫아서 처음 그려졌으면 그 글에서 옮겨 온다. 그 밖에 닫을 때는 PostShell이 이름을 붙인다.
  const [opening, setOpening] = useState(lastPostId);
  if (open && opening !== null) setOpening(null);
  function press(event: MouseEvent) {
    const item = (event.target as Element).closest<HTMLElement>(".item");
    if (!item || !isPlainClick(event)) return;
    // 폰에서는 눌러도 초점이 가지 않는다. 여기서 골라야 OLS의 O가 이 글의 날씨에서 떠난다.
    pickAt(event);
    setOpening(item.dataset.id!);
  }

  // 지도는 한 번 보면 달력으로 바꿔도 숨어서 남아 있다. 그래야 보던 자리를 지킨다.
  const mapped = state.mode === "map";
  const [seen, setSeen] = useState(mapped);
  if (mapped && !seen) setSeen(true);
  const atlas = useRef<AtlasHandle>(null);
  const country = COUNTRIES.find(({ id }) => id === state.country)!;
  const onMap = useMemo(() => shownPosts(stock, { ...state, mode: "map" }), [stock, state.board, state.country]);
  const pins = useMemo(
    () =>
      onMap.flatMap<AtlasPin>(({ id, place, title, weather }) => {
        const spot = places.get(id);
        return spot?.country === state.country ? [{ id, name: place!, at: spot.at, title, weather }] : [];
      }),
    [onMap, places, state.country],
  );

  /** 달력과 지도를 바꾸기 전에 고른 글이 있던 높이(PC) */
  const held = useRef<number | null>(null);
  function flip() {
    const mode: Mode = mapped ? "cal" : "map";
    held.current = isWide() ? (chosen(listRef.current)?.getBoundingClientRect().top ?? null) : null;
    document.cookie = `${MODE_COOKIE}=${mode}; path=/; max-age=${365 * 24 * 60 * 60}; samesite=lax`;
    act({ type: "mode", mode });
  }
  useLayoutEffect(() => {
    const top = held.current;
    held.current = null;
    const item = chosen(listRef.current);
    // 목록이 그해의 글에서 모든 해의 글로 바뀌어도, 보던 글은 그 높이에 그대로 있다.
    if (top !== null && item) window.scrollBy(0, item.getBoundingClientRect().top - top);
  }, [state.mode]);

  function pickCountry(id: CountryId) {
    if (id === state.country) atlas.current?.home();
    else act({ type: "country", country: id });
  }

  const goTo = useCallback(
    (id: string) => {
      act({ type: "pick", id });
      const item = listRef.current?.querySelector<HTMLElement>(`[data-id="${id}"]`);
      if (item) reveal(item, "smooth");
    },
    [act],
  );

  function pickPin(id: string, by: "hover" | "focus" | "press" | "move") {
    if (by === "hover" && resting.current) return;
    // 폰에서는 목록이 지도 아래에 있다. 다가가는 지도를 보고 있는데 페이지가 내려가지 않게 한다.
    if (by === "press" || (by === "move" && isWide())) goTo(id);
    else act({ type: "pick", id });
  }

  /** 목록이 통째로 바뀌면 처음부터 보인다. */
  function pickYear(year: number) {
    act({ type: "year", year });
    if (listRef.current!.getBoundingClientRect().top < 0) window.scrollTo(0, 0);
  }

  const hover = (event: PointerEvent) => {
    if (event.pointerType === "mouse" && !resting.current) pickAt(event);
  };

  return (
    <main className="home" onPointerOver={hover} onPointerMove={hover} onFocus={pickAt} onClick={press}>
      <div className="side">
        <h1>
          <Logo weather={picked?.weather ?? null} moving={opening !== null} />
        </h1>
        <p className="intro">{intro}</p>
        <div className="one">
          <Flip mode={state.mode} onFlip={flip} />
          <div className="pick" role="group" aria-label={mapped ? "나라" : "연도"}>
            {mapped
              ? COUNTRIES.map(({ id, name }) => (
                  <button key={id} type="button" className="word" aria-pressed={id === state.country} onClick={() => pickCountry(id)}>
                    {name}
                  </button>
                ))
              : yearsOf(stock, state.board).map((year) => (
                  <button key={year} type="button" className="word" aria-pressed={year === state.year} onClick={() => pickYear(year)}>
                    {year}
                  </button>
                ))}
          </div>
        </div>
        <div className="panel" data-mode={state.mode}>
          {!mapped && <Year key={state.year} year={state.year} days={days} pressed={picked?.date ?? null} onPick={goTo} />}
          {(mapped || seen) && <AtlasMap key={country.id} ref={atlas} country={country} pins={pins} picked={state.picked} hidden={!mapped} onPick={pickPin} />}
          {mapped && (
            <p className="credit">
              지도 <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap 기여자</a>, <a href="https://openmaptiles.org/">OpenMapTiles</a>, <a href="https://openfreemap.org/">OpenFreeMap</a>
            </p>
          )}
        </div>
      </div>
      <div className="main">
        <Boards boards={boards} current={state.board} loggedIn={loggedIn} onPick={(board) => act({ type: "board", board })} />
        <div ref={listRef} className="rows">
          {shown.length > 0 ? <Rows posts={shown} picked={state.picked} opening={opening} /> : <Empty loggedIn={loggedIn} />}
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

const chosen = (list: HTMLElement | null) => list?.querySelector<HTMLElement>("[aria-current]");

/** 달력이나 지도가 목록 옆에 있는 PC 모양인지 */
const isWide = () => window.matchMedia("(min-width: 768px)").matches;

function isPartlySeen(item: HTMLElement) {
  const { top, bottom } = item.getBoundingClientRect();
  return bottom > 0 && top < window.innerHeight;
}

/** 화면 밖에 있을 때만 가운데로 가져온다. */
function reveal(item: HTMLElement, behavior: "auto" | "smooth") {
  const { top, bottom } = item.getBoundingClientRect();
  if (top >= 0 && bottom <= window.innerHeight) return;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  item.scrollIntoView({ block: "center", behavior: still ? "auto" : behavior });
}
