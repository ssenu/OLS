"use client";

import { usePathname } from "next/navigation";
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";
import { createMusic, type Music, type MusicState, type Progress } from "./music";
import { createYouTubePlayer } from "./yt-adapter";
import "./music.css";

type MusicContextValue = {
  /** 노래 기능을 켰는지(서버의 MUSIC). 꺼졌으면 노래를 보이지도 받지도 않는다. */
  on: boolean;
  music: Music;
  /** 글이 스크롤되는 상자 */
  scrollerRef: RefObject<HTMLElement | null>;
  /** 유튜브 플레이어가 들어가는 상자 */
  hostRef: RefObject<HTMLDivElement | null>;
  /** 열린 글이 유튜브 화면을 위해 비워 둔 자리. 노래가 없거나 재생할 수 없으면 null. */
  slot: HTMLElement | null;
  setSlot(slot: HTMLElement | null): void;
};

const MusicContext = createContext<MusicContextValue | null>(null);

export function useMusic(): MusicContextValue {
  const value = useContext(MusicContext);
  if (!value) throw new Error("useMusic은 MusicProvider 안에서만 쓸 수 있어요.");
  return value;
}

const ON_SERVER: MusicState = { status: "idle", song: null };

export function useMusicState(): MusicState {
  const { music } = useMusic();
  return useSyncExternalStore(music.subscribe, music.getState, () => ON_SERVER);
}

const NOWHERE: Progress = { at: 0, length: 0 };

/** 재생하는 동안 1초에 몇 번씩 바뀐다. 막대처럼 꼭 필요한 곳에서만 쓴다. */
export function useProgress(): Progress {
  const { music } = useMusic();
  return useSyncExternalStore(music.subscribe, music.getProgress, () => NOWHERE);
}

/** 노래를 틀지 않는 화면: 로그인, 글쓰기, 관리, 글 고치기. 글쓰기의 미리듣기는 제 플레이어를 따로 쓴다. */
const QUIET = /^\/(login|write|manage|post\/[^/]+\/edit)$/;

/** 방문 내내 하나뿐인 노래와 플레이어. 켰으면 scrollerRef의 상자 맨 위에 <SongPlayer />를 하나 두어야 한다. */
export function MusicProvider({ on, scrollerRef, children }: { on: boolean; scrollerRef: RefObject<HTMLElement | null>; children: ReactNode }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [{ music, player }] = useState(() => {
    const player = createYouTubePlayer(() => hostRef.current!);
    return { music: createMusic(player), player };
  });

  // 첫 화면이 다 뜬 뒤 한가할 때 받아 둔다. 그 전에 노래 있는 글이 열리면 그때 바로 받는다.
  const quiet = QUIET.test(usePathname()) || !on;
  useEffect(() => {
    if (quiet) return;
    let left = false;
    const prepare = () => {
      if (!left) player.prepare();
    };
    // Safari에는 requestIdleCallback이 없다.
    const whenIdle = () => ("requestIdleCallback" in window ? requestIdleCallback(prepare) : setTimeout(prepare, 1000));
    if (document.readyState === "complete") whenIdle();
    else window.addEventListener("load", whenIdle, { once: true });
    return () => {
      left = true;
      window.removeEventListener("load", whenIdle);
    };
  }, [player, quiet]);

  useEffect(() => {
    const update = () => music.setPageHidden(document.hidden);
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, [music]);

  const value = useMemo(() => ({ on, music, scrollerRef, hostRef, slot, setSlot }), [on, music, scrollerRef, slot]);
  return <MusicContext value={value}>{children}</MusicContext>;
}

/**
 * 유튜브 화면. 스크롤 상자 안에 한 번만 만들어 열린 글의 노래 자리와 같은 곳에 같은 크기로 놓으므로 글과 함께 스크롤된다.
 * iframe은 옮겨 붙이면 처음부터 다시 불러와서, 글 안에 두지 않고 자리만 맞춘다. 자리가 없으면 숨기기만 한다.
 */
export function SongPlayer() {
  const { hostRef, slot } = useMusic();
  const stageRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!slot) return;
    const { style } = hostRef.current!;
    const stage = stageRef.current!;
    const place = () => {
      const from = stage.getBoundingClientRect();
      const { top, left, width, height } = slot.getBoundingClientRect();
      style.top = `${top - from.top}px`;
      style.left = `${left - from.left}px`;
      style.width = `${width}px`;
      style.height = `${height}px`;
    };
    place();
    // 화면 크기가 바뀌거나, 글꼴이 늦게 와서 위쪽의 높이가 바뀔 때. 그려지기 전에 불려서 어긋나 보이지 않는다.
    const observer = new ResizeObserver(place);
    for (const el of [stage, slot.parentElement!, slot]) observer.observe(el);
    return () => {
      observer.disconnect();
      // 숨은 채 아래쪽에 남아 있으면 짧은 글도 길게 스크롤된다.
      style.top = style.left = style.width = style.height = "";
    };
  }, [slot, hostRef]);

  return (
    <div ref={stageRef} className="song-stage">
      <div ref={hostRef} className="song-player" data-shown={slot !== null || undefined} />
    </div>
  );
}
