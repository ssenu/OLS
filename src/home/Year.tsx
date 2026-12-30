import { memo, type MouseEvent } from "react";
import { WeatherMark } from "../components/WeatherMark";
import type { ShelfPost } from "../lib/types";

type Props = {
  year: number;
  /** 날짜마다 그날을 대신하는 글 */
  days: Map<string, ShelfPost>;
  /** 고른 글의 날짜 */
  pressed: string | null;
  onPick(id: string): void;
};

/** 손가락이 이만큼(px) 빗나가도 가까운 날로 본다. 폰에서는 하루가 10px도 안 된다. */
const REACH = 30;

const two = (n: number) => String(n).padStart(2, "0");

/** 한 해의 달력. 한 줄이 한 달, 점 하나가 하루이고 글이 있는 날은 그날의 날씨 표시다. */
export const Year = memo(function Year({ year, days, pressed, onPick }: Props) {
  function press(event: MouseEvent<HTMLElement>) {
    const day = (event.target as Element).closest<HTMLElement>(".has") ?? nearest(event);
    if (day) onPick(day.dataset.id!);
  }

  return (
    <div className="year" role="group" aria-label={`${year}년 달력`} onClick={press}>
      {Array.from({ length: 12 }, (_, m) => (
        <div key={m} className="row">
          <span>{m + 1}월</span>
          {Array.from({ length: new Date(Date.UTC(year, m + 1, 0)).getUTCDate() }, (_, d) => {
            const date = `${year}-${two(m + 1)}-${two(d + 1)}`;
            const post = days.get(date);
            if (!post) return <i key={d} className="day" />;
            return (
              <button key={d} type="button" className="day has" data-id={post.id} title={post.title} aria-label={`${m + 1}월 ${d + 1}일, ${post.title}`} aria-pressed={date === pressed}>
                <WeatherMark weather={post.weather} />
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
});

function nearest({ currentTarget, clientX, clientY }: MouseEvent<HTMLElement>): HTMLElement | null {
  let best: HTMLElement | null = null;
  let least = REACH;
  for (const day of currentTarget.querySelectorAll<HTMLElement>(".has")) {
    const { left, top, width, height } = day.getBoundingClientRect();
    const away = Math.hypot(clientX - left - width / 2, clientY - top - height / 2);
    if (away < least) [best, least] = [day, away];
  }
  return best;
}
