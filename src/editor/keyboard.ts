import { useEffect } from "react";

/** 이보다 작은 차이는 자판이 아니라 접히는 주소창이다. */
const BARS = 80;

/** 폰 자판이 가린 높이(px). 주소창이 접히는 만큼의 작은 차이(80px까지)는 0으로 본다. */
export function keyboardInset({ innerHeight, height, offsetTop }: { innerHeight: number; height: number; offsetTop: number }): number {
  const hidden = Math.round(innerHeight - height - offsetTop);
  return innerHeight - height > BARS ? Math.max(0, hidden) : 0;
}

/** 자판이 가린 높이를 문서의 --keyboard에 적는다. 아래에 붙은 단추 줄이 그만큼 올라간다. */
export function useKeyboardInset() {
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const { style } = document.documentElement;
    const note = () => {
      // 두 손가락으로 확대해도 보이는 높이가 줄어든다. 그것은 자판이 아니다.
      const inset = view.scale > 1.01 ? 0 : keyboardInset({ innerHeight: window.innerHeight, height: view.height, offsetTop: view.offsetTop });
      style.setProperty("--keyboard", `${inset}px`);
    };
    note();
    view.addEventListener("resize", note);
    view.addEventListener("scroll", note);
    return () => {
      view.removeEventListener("resize", note);
      view.removeEventListener("scroll", note);
      style.removeProperty("--keyboard");
    };
  }, []);
}
