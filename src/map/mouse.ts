import type { PointerEvent as ReactPointerEvent } from "react";

/** 이만큼은 떨어져야 다른 자리다(px). 같은 자리를 소수점만 다르게 알리는 브라우저가 있다. */
const APART = 2;

/** 마우스가 마지막으로 움직여 간 자리. 아직 모르면 null. */
let seen: { x: number; y: number } | null = null;

const isApart = ({ clientX, clientY }: { clientX: number; clientY: number }) => seen !== null && Math.hypot(clientX - seen.x, clientY - seen.y) >= APART;

/** 마우스가 어디로 움직이는지 지켜본다. 돌려주는 함수를 부르면 그만둔다. */
export function watchMouse(): () => void {
  seen = null;
  const follow = (event: PointerEvent) => {
    if (event.pointerType !== "touch" && (!seen || isApart(event))) seen = { x: event.clientX, y: event.clientY };
  };
  // React가 먼저 처리하고 나서 새 자리를 적는다.
  window.addEventListener("pointermove", follow);
  return () => window.removeEventListener("pointermove", follow);
}

/**
 * 마우스가 정말 움직여서 온 신호인지. 핀이나 카드가 가만히 있는 마우스 밑으로 와도 브라우저는 마우스가 들어왔다고 알린다.
 * 터치는 마우스가 아니다.
 */
export function mouseMoved(event: ReactPointerEvent): boolean {
  return event.pointerType !== "touch" && isApart(event);
}
