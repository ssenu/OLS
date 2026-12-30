"use client";

import { useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { formatClock } from "../lib/clock";
import { useMusic, useProgress } from "./MusicProvider";

/** 화살표를 한 번 누르면 구간의 5%씩 옮긴다. */
const STEP = 0.05;

/** 지나온 만큼을 music.css의 막대에 알려 준다. */
export const shareOf = (at: number, length: number) => ({ "--at": length === 0 ? 0 : (at / length).toFixed(4) }) as CSSProperties;

/** 들려줄 구간 안의 지금 위치. 끌거나 글쇠로 옮긴다. 끄는 동안에는 막대만 움직이고, 놓을 때 한 번 옮긴다. */
export function SongBar() {
  const { music } = useMusic();
  const { at, length } = useProgress();
  const [held, setHeld] = useState<number | null>(null);
  const now = held ?? at;

  const pointed = ({ clientX, currentTarget }: PointerEvent) => {
    const { left, width } = currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - left) / width)) * length;
  };

  function onKeyDown(event: KeyboardEvent) {
    const way = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
    if (way === undefined && event.key !== "Home") return;
    event.preventDefault();
    music.seekTo(way === undefined ? 0 : at + way * STEP * length);
  }

  return (
    <div
      className="line"
      role="slider"
      tabIndex={0}
      aria-label="재생 위치"
      aria-disabled={length === 0}
      aria-valuemin={0}
      aria-valuemax={Math.round(length)}
      aria-valuenow={Math.round(now)}
      aria-valuetext={`${formatClock(now)} / ${formatClock(length)}`}
      data-drag={held !== null || undefined}
      style={shareOf(now, length)}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        setHeld(pointed(event));
      }}
      onPointerMove={(event) => held !== null && setHeld(pointed(event))}
      onPointerUp={(event) => {
        if (held === null) return;
        setHeld(null);
        music.seekTo(pointed(event));
      }}
      onPointerCancel={() => setHeld(null)}
    >
      <i />
    </div>
  );
}
