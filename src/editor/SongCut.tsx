import { useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { formatClock } from "../lib/clock";
import type { Song } from "../lib/types";

type Which = "start" | "end";

type Props = {
  song: Pick<Song, "start" | "end">;
  /** 곡의 길이(초). 아직 모르면 0이고, 그동안 손잡이는 쓸 수 없다. */
  length: number;
  /** 재생 위치(초) */
  at: number;
  onCut(which: Which, seconds: number): void;
};

const HANDLES = [
  { which: "start", label: "시작" },
  { which: "end", label: "끝" },
] as const;

/** 글쇠를 한 번 누르면 옮기는 초. Home과 End는 갈 수 있는 끝까지 */
const STEPS: Partial<Record<string, number>> = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10, Home: -Infinity, End: Infinity };

/** 곡 전체의 막대. 두 손잡이로 들려줄 구간의 처음과 끝을 정한다. */
export function SongCut({ song, length, at, onCut }: Props) {
  const bar = useRef<HTMLDivElement>(null);
  /** 끄는 중이면, 누른 곳이 손잡이의 가운데에서 떨어진 만큼(px) */
  const grabbed = useRef<number | null>(null);
  const places = { start: song.start ?? 0, end: song.end ?? length };
  const share = (seconds: number) => (length === 0 ? 0 : Math.min(1, seconds / length));
  const left = (which: Which) => (length === 0 ? Number(which === "end") : share(places[which]));

  function onKeyDown(event: KeyboardEvent, which: Which) {
    const step = STEPS[event.key];
    if (step === undefined) return;
    event.preventDefault();
    onCut(which, places[which] + step);
  }

  function onPointerDown(event: PointerEvent<HTMLElement>, which: Which) {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const { left: from, width } = bar.current!.getBoundingClientRect();
    grabbed.current = event.clientX - (from + width * left(which));
  }

  function onPointerMove(event: PointerEvent, which: Which) {
    if (grabbed.current === null) return;
    const { left: from, width } = bar.current!.getBoundingClientRect();
    onCut(which, ((event.clientX - grabbed.current - from) / width) * length);
  }

  const drop = () => void (grabbed.current = null);

  return (
    <div ref={bar} className="cut" data-off={length === 0 || undefined} style={{ "--from": left("start"), "--to": left("end"), "--at": share(at) } as CSSProperties}>
      <i />
      {length > 0 && <u />}
      {HANDLES.map(({ which, label }) => (
        <button
          key={which}
          type="button"
          role="slider"
          data-end={which}
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={length}
          aria-valuenow={places[which]}
          aria-valuetext={formatClock(places[which])}
          disabled={length === 0}
          onKeyDown={(event) => onKeyDown(event, which)}
          onPointerDown={(event) => onPointerDown(event, which)}
          onPointerMove={(event) => onPointerMove(event, which)}
          onPointerUp={drop}
          onPointerCancel={drop}
        />
      ))}
    </div>
  );
}
