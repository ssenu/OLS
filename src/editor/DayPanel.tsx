import { useEffect, useRef, useState } from "react";
import { WeatherMark } from "../components/WeatherMark";
import type { Weather } from "../lib/types";
import { fieldProps, Reason } from "./fields";
import { Panel } from "./Panel";
import type { Reasons } from "./post-info";

/** 이미 글이 있는 날과 그날의 날씨 */
export type Days = Record<string, Weather | null>;

const two = (n: number) => String(n).padStart(2, "0");

/** 한 달의 날들. lead: 1일 앞에 비워 둘 칸의 수(일요일부터). today는 YYYY-MM-DD */
export function monthGrid(year: number, month: number, today: string): { lead: number; days: { date: string; day: number; future: boolean }[] } {
  const length = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    lead: new Date(Date.UTC(year, month - 1, 1)).getUTCDay(),
    days: Array.from({ length }, (_, i) => {
      const date = `${year}-${two(month)}-${two(i + 1)}`;
      return { date, day: i + 1, future: date > today };
    }),
  };
}

type Props = { date: string; today: string; days: Days; reasons: Reasons; onPick: (date: string) => void; onClose: () => void };

/** 한 달 달력. 글이 있는 날에는 날씨 표시가 있고, 앞날은 못 고른다. */
export function DayPanel({ date, today, days, reasons, onPick, onClose }: Props) {
  /** 보고 있는 달. 0년 1월부터 센다. */
  const [shown, setShown] = useState(() => monthOf(date));
  const [year, month] = [Math.floor(shown / 12), (shown % 12) + 1];
  const grid = monthGrid(year, month, today);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => (box.current!.querySelector<HTMLElement>("[aria-pressed=true]:enabled") ?? box.current!).focus({ preventScroll: true }), []);
  const last = shown >= monthOf(today);

  return (
    <Panel name="날짜" onClose={onClose}>
      <div className="month">
        <button type="button" aria-label="지난달" onClick={() => setShown(shown - 1)}>
          <Chevron d="M11 2L4 8l7 6" />
        </button>
        <b role="status">
          {year}년 {month}월
        </b>
        {/* disabled로 막으면 마지막 달에 닿는 순간 초점을 잃는다. */}
        <button type="button" aria-label="다음 달" aria-disabled={last} onClick={() => !last && setShown(shown + 1)}>
          <Chevron d="M5 2l7 6-7 6" />
        </button>
      </div>
      <div {...fieldProps("date", reasons)} ref={box} className="days" role="group" aria-label="날짜 고르기" tabIndex={-1}>
        {[..."일월화수목금토"].map((name) => (
          <span key={name} aria-hidden="true">
            {name}
          </span>
        ))}
        {grid.days.map((each, i) => (
          <button
            key={each.date}
            type="button"
            style={i === 0 ? { gridColumnStart: grid.lead + 1 } : undefined}
            aria-label={`${month}월 ${each.day}일${each.date in days ? ", 글이 있어요" : ""}`}
            aria-pressed={each.date === date}
            disabled={each.future}
            onClick={() => onPick(each.date)}
          >
            {each.day}
            {each.date in days && <WeatherMark weather={days[each.date]!} />}
          </button>
        ))}
      </div>
      <Reason field="date" reasons={reasons} />
    </Panel>
  );
}

const monthOf = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;

const Chevron = ({ d }: { d: string }) => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d={d} />
  </svg>
);
