import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { clearDraft, saveDraft } from "./draft";
import { isBlank, toDraft, type PostState } from "./post-state";

const PAUSE_MS = 1000;

/**
 * 글을 이 기기에 보관한다. 마지막으로 바뀌고 1초 뒤에, 그리고 화면이 가려지거나 떠날 때는 바로.
 * failed: 지금 글을 보관하지 못했다. discard: 보관본을 지우고, 지금 글은 더 보관하지 않는다.
 */
export function useDraft(key: string, post: PostState): { failed: boolean; discard: () => void } {
  const [failed, setFailed] = useState(false);
  const latest = useRef(post);
  /** 보관본과 같은 글. 처음에는 불러온 글이라서, 바뀌기 전에는 보관하지 않는다. */
  const kept = useRef(post);
  useLayoutEffect(() => {
    latest.current = post;
  }, [post]);

  const save = useCallback(() => {
    if (kept.current === latest.current) return;
    let ok = true;
    if (isBlank(latest.current)) clearDraft(key);
    else ok = saveDraft(key, toDraft(latest.current, new Date().toISOString()));
    if (ok) kept.current = latest.current;
    setFailed(!ok);
  }, [key]);

  useEffect(() => {
    const timer = setTimeout(save, PAUSE_MS);
    return () => clearTimeout(timer);
  }, [post, save]);

  useEffect(() => {
    const onVisibility = () => document.visibilityState === "hidden" && save();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", save);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", save);
      save();
    };
  }, [save]);

  const discard = useCallback(() => {
    kept.current = latest.current;
    clearDraft(key);
  }, [key]);

  return { failed, discard };
}
