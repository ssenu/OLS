"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from "react";
import { MiniBar } from "../music/MiniBar";
import { MusicProvider, SongPlayer } from "../music/MusicProvider";
import { morph, pressThrough } from "./morph";
import "./post.css";

type PostShellValue = {
  /**
   * 글을 닫고 열기 전의 화면으로 간다.
   * deleted: 방금 지운 글의 id. 그 글이 아직 열려 있을 때만 닫고, 뒤쪽 화면의 내용을 서버에서 다시 받는다.
   */
  close(options?: { deleted?: string }): void;
  /** 글이 스크롤되는 상자. 글이 닫히거나 바뀌어도 같은 요소다. */
  scrollerRef: RefObject<HTMLDivElement | null>;
  /** 글이 열려 있는지 */
  open: boolean;
  /** 바로 앞에 보던 화면이 글이면 그 글의 id. 공유 링크의 글을 닫으면 첫 화면이 새로 그려져서 스스로는 알 수 없다. */
  lastPostId: string | null;
};

const PostShellContext = createContext<PostShellValue | null>(null);

export function usePostShell(): PostShellValue {
  const value = useContext(PostShellContext);
  if (!value) throw new Error("usePostShell은 PostShell 안에서만 쓸 수 있어요.");
  return value;
}

/**
 * 방문 기록의 칸마다, 그 칸의 글을 앱 안에서 열었는지 적어 두는 이름.
 * 바로 앞 칸이 우리 화면일 때만 뒤로 가기로 닫을 수 있다. 뒤로/앞으로 가기나 새로고침 뒤에도 남는다.
 */
const OPENED_IN_APP = "olsOpenedInApp";

/** 주소가 글이면 그 글의 id. */
const postIdIn = (pathname: string) => /^\/post\/([^/]+)$/.exec(pathname)?.[1];

/**
 * 글을 보여주는 전체 화면. 루트 레이아웃에 있어서 어디로 옮겨 가도 사라지지 않고, /post/<id>일 때만 보인다.
 * background는 글 뒤에 남는 첫 화면, children은 @modal의 글이다. music: 노래 기능을 켰는지
 */
export function PostShell({ background, music, children }: { background: ReactNode; music: boolean; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const postId = postIdIn(pathname);
  const open = postId !== undefined;

  const [route, setRoute] = useState({ now: pathname, before: "" });
  if (route.now !== pathname) setRoute({ now: pathname, before: route.now });
  const lastPostId = postIdIn(route.before) ?? null;

  const behindRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  /** 뒤쪽 화면에서 마지막으로 누른 것. Safari는 누른 링크에 초점을 주지 않아서 activeElement로는 알 수 없다. */
  const openerRef = useRef<HTMLElement>(null);
  const openedInApp = useRef(false);
  const closing = useRef(false);
  const refreshOnLeave = useRef(false);
  /** 닫힌 화면이 다 그려지면 부른다. */
  const arrived = useRef<() => void>(undefined);
  /** 바로 전에 그린 글. 처음 그릴 때는 undefined, 닫혀 있었으면 null. */
  const lastPost = useRef<string | null>(undefined);

  const close = useCallback<PostShellValue["close"]>(
    ({ deleted } = {}) => {
      // 지우기를 기다리는 사이에 글을 닫았거나 다른 글로 옮겨 갔다.
      if (deleted !== undefined && deleted !== lastPost.current) return router.refresh();
      if (lastPost.current === null) return;
      if (deleted !== undefined) refreshOnLeave.current = true;
      // 거듭 불려도 한 번만 뒤로 간다.
      if (closing.current) return;
      closing.current = true;
      // 앱 안의 글로 옮겨 가는 것과 첫 화면을 새로 여는 것은 React가 스스로 옮겨 준다(Moving).
      if (!openedInApp.current) return router.push("/", { scroll: false });
      if (deleted !== undefined) return router.back();
      const [post, list] = [scrollerRef.current!, behindRef.current!];
      morph(() => router.back(), new Promise((done) => (arrived.current = done)), [
        { from: post.querySelector(".date .mark"), to: () => list.querySelector("h1 .mark"), name: "sky-back" },
        { from: post.querySelector("[data-cover]"), to: () => list.querySelector(".item[aria-current] .frame img"), name: "shot-back" },
      ]);
    },
    [router],
  );

  useLayoutEffect(() => {
    const previous = lastPost.current;
    const current = open ? postId : null;
    if (previous === current) return;
    lastPost.current = current;
    closing.current = false;

    if (current !== null) {
      const saved: boolean | undefined = window.history.state?.[OPENED_IN_APP];
      // 적힌 것이 없으면 새 칸이다. 이전/다음으로 넘긴 글은 처음 연 글을 따른다.
      if (saved !== undefined) openedInApp.current = saved;
      else if (!previous) openedInApp.current = previous === null;
      const scroller = scrollerRef.current!;
      // 서버가 보낸 글은 화면이 준비되기 전에 읽기 시작했을 수 있어서 올리지 않는다.
      if (previous !== undefined) scroller.scrollTop = 0;
      scroller.querySelector("h1")?.focus({ preventScroll: true });
    } else {
      if (previous) openerRef.current?.focus({ preventScroll: true });
      arrived.current?.();
    }
    if (refreshOnLeave.current) router.refresh();
    refreshOnLeave.current = false;
  }, [open, postId, router]);

  // 화면은 응답이 와야 바뀌지만 주소는 바로 바뀐다. 닫는 중에 글로 되돌아오면 다시 닫을 수 있어야 하고,
  // 이미 뒤로 가는 중이면 한 번 더 뒤로 가지 않아야 한다.
  useEffect(() => {
    const onPopState = () => {
      closing.current = postIdIn(window.location.pathname) === undefined;
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(pressThrough, []);

  // Next가 방문 기록을 고쳐 쓰면 지워지므로 그릴 때마다 확인한다. useEffect는 화면이 옮겨 가는 동안 미뤄져서, 그 사이에 새로고침하면 못 적는다.
  useLayoutEffect(() => {
    const { state } = window.history;
    if (open && state?.[OPENED_IN_APP] !== openedInApp.current) {
      window.history.replaceState({ ...state, [OPENED_IN_APP]: openedInApp.current }, "");
    }
  });

  // 제목에 초점을 줄 때 이미 듣고 있어야, 열리자마자 누른 Escape를 놓치지 않는다.
  useLayoutEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      // 열린 창은 브라우저가 닫는다. 누르고 있는 동안 되풀이되는 신호로 글까지 닫지 않는다.
      if (event.repeat || document.querySelector("dialog[open]")) return;
      close();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, close]);

  // 글이 열리면 문서의 스크롤바가 사라진다. 뒤쪽 화면이 넓어지지 않게 비워 둘 폭을 미리 재 둔다(post.css).
  useEffect(() => {
    if (open) return;
    const behind = behindRef.current!;
    const observer = new ResizeObserver(() => {
      const width = Math.max(0, window.innerWidth - document.documentElement.clientWidth);
      behind.style.setProperty("--scrollbar", `${width}px`);
    });
    observer.observe(behind);
    return () => observer.disconnect();
  }, [open]);

  const rememberOpener = (event: MouseEvent) => {
    openerRef.current = (event.target as Element).closest<HTMLElement>("a, button, [tabindex]");
  };

  const value = useMemo(() => ({ close, scrollerRef, open, lastPostId }), [close, open, lastPostId]);

  return (
    <PostShellContext value={value}>
      <MusicProvider on={music} scrollerRef={scrollerRef}>
        {/* 뒤쪽 화면보다 먼저 두어서, 공유 링크로 들어왔을 때 첫 화면이 먼저 그려지지 않게 한다. */}
        <div className="post-shell" data-open={open || undefined}>
          <div ref={scrollerRef} className="post-scroller">
            {music && <SongPlayer />}
            {open && children}
          </div>
          {music && <MiniBar />}
        </div>
        <div ref={behindRef} className="post-behind" inert={open} onClickCapture={rememberOpener}>
          {background}
        </div>
      </MusicProvider>
    </PostShellContext>
  );
}
