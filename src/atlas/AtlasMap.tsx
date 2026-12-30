"use client";

import { useEffect, useEffectEvent, useImperativeHandle, useRef, useState, type Ref } from "react";
import { flushSync } from "react-dom";
import { WeatherMark } from "../components/WeatherMark";
import type { CountryId, Weather } from "../lib/types";
import type { Country } from "./countries";
import { openMap, type OpenedMap } from "./draw";
import { startEngine, type Engine } from "./engine";
import type { Pin, PinGroup } from "./pins";
import "./atlas.css";

export type AtlasPin = Pin & { title: string; weather: Weather | null };
export type AtlasHandle = { home(): void };

type Props = {
  country: Country;
  /** 새 글부터 */
  pins: AtlasPin[];
  picked: string | null;
  /** 달력을 보는 동안에는 숨어서, 보던 자리를 지킨다. */
  hidden: boolean;
  /**
   * 글을 골랐다. hover는 마우스가 올라간 것, focus는 초점이 간 것, press는 누른 것,
   * move는 누르거나 옮겨 가서 지도가 움직인 것이다.
   */
  onPick(id: string, by: "hover" | "focus" | "press" | "move"): void;
  ref?: Ref<AtlasHandle>;
};

/** 한 번 푼 지도. 다른 화면에 다녀와도 다시 받지 않는다. */
const opened = new Map<CountryId, OpenedMap>();

/** 검은 선으로 그린 한 나라의 지도와 핀. 핀은 버튼이라서 글쇠로 다니고 읽을 수 있다. */
export function AtlasMap({ country, pins, picked, hidden, onPick, ref }: Props) {
  const [map, setMap] = useState<OpenedMap | "failed" | null>(null);
  const [tries, setTries] = useState(0);
  const [groups, setGroups] = useState<PinGroup[]>([]);
  const [limits, setLimits] = useState({ closer: false, farther: false });

  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const pinBox = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  /** 핀이 놓인 모양. 이것이 바뀔 때만 단추를 다시 만들고, 나머지 장면에서는 자리만 옮긴다. */
  const shape = useRef("");

  useEffect(() => {
    const known = opened.get(country.id);
    if (known) return setMap(known);
    let gone = false;
    country.load().then(
      (data) => {
        const next = openMap(data);
        opened.set(country.id, next);
        if (!gone) setMap(next);
      },
      () => gone || setMap("failed"),
    );
    return () => void (gone = true);
  }, [country, tries]);

  const onFrame = useEffectEvent((next: PinGroup[], fade: number[]) => {
    const key = JSON.stringify(next.map(({ ids, label, side }) => [ids, label, side]));
    const focused = pinBox.current?.contains(document.activeElement);
    if (key !== shape.current) {
      shape.current = key;
      flushSync(() => setGroups(next));
    }
    // 그리는 사이에 다른 화면으로 가서 지도가 막 없어졌을 수 있다.
    if (!pinBox.current) return;
    const buttons = [...pinBox.current.children] as HTMLElement[];
    buttons.forEach((button, n) => {
      const [x, y] = next[n]!.p;
      button.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      button.style.setProperty("--fade", fade[n]!.toFixed(2));
      button.style.visibility = fade[n]! < 0.25 ? "hidden" : "";
    });
    // 초점이 있던 핀이 나뉘거나 묶여서 없어졌으면, 고른 글의 핀으로 옮긴다.
    if (focused && !pinBox.current.contains(document.activeElement)) {
      buttons[next.findIndex(({ ids }) => ids.includes(picked ?? ""))]?.focus({ preventScroll: true });
    }
  });
  const onLand = useEffectEvent((ids: string[]) => {
    // 다른 곳으로 옮겨 갔으면 그곳의 가장 새 글을 고른다. 옮겨 가는 사이에 달력으로 바꿨으면 그대로 둔다.
    if (!hidden && ids.length > 0 && !ids.includes(picked ?? "")) onPick(ids[0]!, "move");
  });

  useEffect(() => {
    if (map === null || map === "failed") return;
    const made = startEngine(box.current!, canvas.current!, country, map, false, { onFrame, onLimits: setLimits, onLand });
    engine.current = made;
    return () => {
      engine.current = null;
      made.stop();
    };
  }, [country, map]);
  useEffect(() => engine.current?.setPins(pins), [map, pins]);
  useImperativeHandle(ref, () => ({ home: () => engine.current?.home() }), []);

  const pinOf = (id: string) => pins.find((pin) => pin.id === id);

  /** 마지막으로 눌러서 고른 글 */
  const pressed = useRef<string | null>(null);
  function press({ ids }: PinGroup) {
    const result = engine.current?.open(ids, picked);
    if (!result) return;
    // 올리거나 초점이 가서 골라진 글은 아직 목록에서 보지 못했다. 처음 누르면 그 글로, 다시 누르면 다음 글로 간다.
    const pick = !result.moving && picked !== null && ids.includes(picked) && pressed.current !== picked ? picked : result.pick;
    pressed.current = pick;
    onPick(pick, result.moving ? "move" : "press");
  }

  return (
    <div ref={box} className="map" role="group" aria-label={`${country.name} 지도`} tabIndex={0} hidden={hidden}>
      <canvas ref={canvas} aria-hidden="true" />
      <div ref={pinBox} className="pins">
        {groups.map((group) => {
          const { ids, label, side } = group;
          const first = pinOf(ids[0]!);
          // 막 지운 글의 핀은 다음 장면에서 없어진다.
          if (!first) return <span key={ids.join()} />;
          const on = ids.includes(picked ?? "");
          const apart = limits.closer && ids.some((id) => pinOf(id)?.at.join() !== first.at.join());
          const pick = (by: "hover" | "focus") => !on && onPick(first.id, by);
          return (
            <button
              key={ids.join()}
              type="button"
              className="pin"
              aria-label={ids.length === 1 ? `${label}, ${first.title}` : `${label}, 글 ${ids.length}개, ${apart ? "누르면 확대" : "누르면 다음 글"}`}
              aria-pressed={on}
              onPointerMove={(event) => event.pointerType === "mouse" && event.buttons === 0 && pick("hover")}
              onFocus={() => pick("focus")}
              onClick={() => press(group)}
            >
              {ids.length === 1 ? <WeatherMark weather={first.weather} size="pin" /> : <i className="count">{ids.length}</i>}
              {side !== "" && <span data-side={side}>{label}</span>}
            </button>
          );
        })}
      </div>
      {map === "failed" ? (
        <p className="map-failed">
          지도를 불러오지 못했어요
          <button
            type="button"
            onClick={() => {
              setMap(null);
              setTries(tries + 1);
            }}
          >
            다시 시도
          </button>
        </p>
      ) : (
        <div className="zoom">
          <button type="button" aria-label="확대" disabled={!limits.closer} onClick={() => engine.current?.zoom(1)}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M8 0v16M0 8h16" />
            </svg>
          </button>
          <button type="button" aria-label="축소" disabled={!limits.farther} onClick={() => engine.current?.zoom(-1)}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M0 8h16" />
            </svg>
          </button>
        </div>
      )}
    </div>
  );
}
