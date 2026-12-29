"use client";

import type { Map, Marker } from "maplibre-gl";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { WeatherIcon } from "../components/WeatherIcon";
import { skyOf } from "../lib/sky";
import type { PinGroup } from "./cluster";
import { mouseMoved } from "./mouse";
import { pinLabel } from "./PostCard";

type Props = {
  map: Map;
  /** 지도 코드는 나중에 불러오므로 밖에서 받는다. */
  MarkerClass: typeof Marker;
  group: PinGroup;
  /** 이 핀의 카드가 떠 있는지 */
  active: boolean;
  /** 마우스를 올리거나 키보드로 골랐을 때와 떠났을 때 */
  onPoint(group: PinGroup, by: "hover" | "focus"): void;
  onLeave(by: "hover" | "focus"): void;
  onPress(group: PinGroup, by: "mouse" | "touch" | "keyboard"): void;
};

/** 지도 위의 핀. 최신 글의 날씨 그림이고, 글이 여럿이면 숫자가 붙는다. 자리는 MapLibre가 옮긴다. */
export function PinMarker({ map, MarkerClass, group, active, onPoint, onLeave, onPress }: Props) {
  const [element] = useState(() => document.createElement("div"));
  const pressedWith = useRef("");
  const { lng, lat, posts } = group;

  useLayoutEffect(() => {
    const marker = new MarkerClass({ element }).setLngLat([lng, lat]).addTo(map);
    return () => void marker.remove();
  }, [map, MarkerClass, element, lng, lat]);

  return createPortal(
    <button
      type="button"
      className="map-pin"
      aria-label={pinLabel(group)}
      data-active={active || undefined}
      data-posts={group.key}
      onPointerEnter={(event) => mouseMoved(event) && onPoint(group, "hover")}
      // 핀이 마우스 밑으로 온 뒤에 마우스가 움직이면 그때 올린 것이다.
      onPointerMove={(event) => mouseMoved(event) && onPoint(group, "hover")}
      onPointerLeave={(event) => event.pointerType !== "touch" && onLeave("hover")}
      // 누를 때 받는 초점은 고른 것이 아니다.
      onFocus={(event) => event.currentTarget.matches(":focus-visible") && onPoint(group, "focus")}
      onBlur={() => onLeave("focus")}
      onPointerDown={(event) => (pressedWith.current = event.pointerType)}
      onClick={(event) => onPress(group, event.detail === 0 ? "keyboard" : pressedWith.current === "touch" ? "touch" : "mouse")}
    >
      <span className="map-pin-face">
        <WeatherIcon {...skyOf(posts[0]!)} />
        {posts.length > 1 && <span className="map-pin-count">{posts.length}</span>}
      </span>
    </button>,
    element,
  );
}
