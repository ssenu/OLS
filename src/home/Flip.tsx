import { useEffect, useRef, useState } from "react";
import { flipShape } from "./flip-shape";
import type { Mode } from "./address";

/** 마우스를 올리면 이만큼 기울어서, 누르면 바뀐다는 것을 알려 준다. */
const TILT = 0.18;

/** 달력과 지도를 바꾸는 버튼. 지금 보고 있는 쪽의 그림이고, 누르면 다른 쪽 그림으로 변한다. */
export function Flip({ mode, onFlip }: { mode: Mode; onFlip(): void }) {
  const goal = mode === "map" ? 1 : 0;
  // 처음 그림만 React가 그린다. 그 뒤로는 움직이는 동안 직접 바꾼다.
  const [first] = useState(() => ({ __html: flipShape(goal) }));
  const svg = useRef<SVGSVGElement>(null);
  const now = useRef(goal);
  const raf = useRef(0);

  function turnTo(to: number) {
    cancelAnimationFrame(raf.current);
    const from = now.current;
    if (from === to) return;
    const show = (t: number) => void (svg.current!.innerHTML = flipShape((now.current = t)));
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return show(to);
    const ms = 180 + 340 * Math.abs(to - from);
    let start: number | undefined;
    const step = (time: number) => {
      // 화면이 옮겨 가는 동안에는 effect의 정리가 늦어서, 그림이 먼저 사라진다.
      if (!svg.current) return;
      start ??= time;
      const k = Math.min(1, (time - start) / ms);
      show(from + (to - from) * (1 - (1 - k) ** 3));
      if (k < 1) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  }

  useEffect(() => {
    turnTo(goal);
    return () => cancelAnimationFrame(raf.current);
  }, [goal]);

  const name = mode === "map" ? "달력으로 바꾸기" : "지도로 바꾸기";
  return (
    <button
      type="button"
      className="flip"
      aria-label={name}
      title={name}
      onClick={onFlip}
      onPointerEnter={(event) => event.pointerType === "mouse" && turnTo(Math.abs(goal - TILT))}
      onPointerLeave={(event) => event.pointerType === "mouse" && turnTo(goal)}
    >
      <svg ref={svg} viewBox="0 0 48 48" aria-hidden="true" dangerouslySetInnerHTML={first} />
    </button>
  );
}
