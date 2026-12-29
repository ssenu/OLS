"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { skyVars, type SkyKey } from "../lib/sky";
import "./sky.css";

/** 하늘의 색 변수와 data-w/data-t를 자식에게 준다. 하늘이 바뀌면 서서히 넘어간다. */
export function SkyScope({ sky, className, children }: { sky: SkyKey; className?: string; children: ReactNode }) {
  return (
    <div className={className ? `ols-scope ${className}` : "ols-scope"} data-w={sky.weather} data-t={sky.time} style={skyVars(sky)}>
      {children}
    </div>
  );
}

/** 움직이는 하늘. SkyScope 안에서, 자리를 잡은(position) 가장 가까운 부모를 채운다. */
export function Sky({ small = false }: { small?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);

  // 탭이 가려진 동안에는 멈춘다.
  useEffect(() => {
    const update = () => ref.current?.toggleAttribute("data-paused", document.hidden);
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);

  return (
    <div ref={ref} className="ols-sky" data-small={small || undefined} aria-hidden="true">
      <i className="ols-sky-stars" />
      <i className="ols-sky-sun" />
      <i className="ols-sky-glow" />
      <i className="ols-sky-moon" />
      <i className="ols-sky-clouds">
        <b />
        <b />
        <b />
        <b />
        <b />
      </i>
      <i className="ols-sky-rain" />
      <i className="ols-sky-snow" />
      <i className="ols-sky-fog" />
    </div>
  );
}
