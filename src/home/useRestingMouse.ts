import { useEffect, useRef, type RefObject } from "react";

/**
 * 마우스가 가만히 있는지. 처음과, 어딘가를 누른 뒤부터 다시 움직일 때까지 true다.
 * 그동안에는 화면이 움직여서 마우스 밑으로 온 글을 고르지 않는다.
 */
export function useRestingMouse(): RefObject<boolean> {
  const resting = useRef(true);
  useEffect(() => {
    let at = "";
    const move = (event: PointerEvent) => {
      const now = `${Math.round(event.clientX)},${Math.round(event.clientY)}`;
      // 움직이지 않았는데 알리는 브라우저가 있다.
      if (now !== at) resting.current = false;
      at = now;
    };
    const press = (event: MouseEvent) => {
      at = `${Math.round(event.clientX)},${Math.round(event.clientY)}`;
      resting.current = true;
    };
    // 글이 이 신호를 받기 전에 적어 둔다.
    window.addEventListener("pointermove", move, true);
    window.addEventListener("click", press, true);
    return () => {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("click", press, true);
    };
  }, []);
  return resting;
}
