import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { draftKeeper } from "./draft";
import { isBlank, toDraft, type PostState } from "./post-state";

const PAUSE_MS = 1000;

type Options = {
  /** 불러온 보관본의 것. 없었으면 null */
  savedAt: string | null;
  /** 뒤로 가기로 되살아난 화면이 보관본을 다시 읽은 것이다 */
  revived: boolean;
  /** 되살아난 화면의 글이 옛것이다. 보관본을 다시 읽어야 한다. */
  onOutdated: () => void;
};

/**
 * 글을 이 기기에 보관한다. 마지막으로 바뀌고 1초 뒤에, 그리고 화면이 가려지거나 떠날 때는 바로.
 * 보관하지 못한 글이 있으면 떠나기 전에 브라우저가 묻는다.
 * kept: 지금 글이 보관되어 있다. failed: 지금 글을 보관하지 못했다. keep: 지금 바로 보관한다. 못 했으면 false.
 * discard: 보관본을 지우고, 이 화면의 글은 더 보관하지 않는다. finish: 글이 올라가서 그만둔다. 다른 화면에서 더 쓴 보관본은 남긴다.
 */
export function useDraft(key: string, post: PostState, { savedAt, revived, onOutdated }: Options) {
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState(savedAt === null ? null : post);
  const [keeper] = useState(() => draftKeeper(key, savedAt));
  const latest = useRef(post);
  /** 보관본과 같은 글. 빈 글이면 보관본도 없다. 처음에는 불러온 글이라서, 바뀌기 전에는 보관하지 않는다. */
  const kept = useRef(post);
  useLayoutEffect(() => {
    latest.current = post;
  }, [post]);

  const save = useCallback(() => {
    if (kept.current === latest.current) return true;
    const blank = isBlank(latest.current);
    const ok = keeper.keep(blank ? null : toDraft(latest.current, new Date().toISOString()));
    if (ok) {
      kept.current = latest.current;
      setSaved(blank ? null : latest.current);
    }
    setFailed(!ok);
    return ok;
  }, [keeper]);

  useEffect(() => {
    const timer = setTimeout(save, PAUSE_MS);
    return () => clearTimeout(timer);
  }, [post, save]);

  useEffect(() => {
    const onVisibility = () => document.visibilityState === "hidden" && save();
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      save();
      if (kept.current !== latest.current) event.preventDefault();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("pagehide", save);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("pagehide", save);
      save();
    };
  }, [save]);

  /** 되살아났을 때의 글. 지금 글과 다르면 고치기 시작한 것이다. 되살아난 적이 없으면 null */
  const untouched = useRef(revived ? post : null);

  // 브라우저가 뒤로 가기로 되살린 화면은 떠날 때의 글을 보여준다. 그 사이에 다른 화면에서 더 썼거나 올렸을 수 있다.
  useEffect(() => {
    const check = () => {
      if (untouched.current !== latest.current || !keeper.outdated()) return;
      untouched.current = null;
      keeper.stop();
      onOutdated();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      untouched.current = latest.current;
      check();
    };
    // 방금 떠난 화면은 이 화면이 되살아난 뒤에야 마지막 글을 보관하기도 한다. 그래서 고치기 전까지는 소식을 더 듣는다.
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("storage", check);
    // 보관본을 다시 읽고 나서 여기까지 오는 사이에 온 소식
    check();
    return () => {
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("storage", check);
    };
  }, [keeper, onOutdated]);

  return { kept: saved === post, failed, keep: save, discard: keeper.discard, finish: keeper.finish };
}
