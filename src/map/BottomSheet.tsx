"use client";

import { useEffect, useRef, type PointerEvent, type ReactNode } from "react";
import { MapCredits } from "../components/Credits";
import { Sky } from "../components/Sky";

/** 지도가 화면 전체를 덮고 시트가 있는 모양인지. map.css, landing.css의 @media와 같은 폭이다. */
export const isPhoneLayout = () => window.matchMedia("(max-width: 800px)").matches;

/** 이만큼은 움직여야 끌기다(px). 그보다 적으면 누르다가 손가락이 흔들린 것이다. */
const SLOP = 10;
/** 안쪽을 이만큼 쓸어내리면 브라우저가 스크롤을 시작하지 못하게 한다(px). 끌기로 보기 전에 막아야 한다. */
const HOLD = 6;
/** 이보다 빠르게(px/ms), 이만큼은(px) 튕기면 그쪽으로 간다. */
const FLICK = 0.4;
const FLICK_TRAVEL = 24;
/** 이만큼 멈췄다가 놓으면 튕긴 것이 아니다(ms). */
const PAUSE = 80;
/** 천천히 끌면 이만큼은 가야 넘어간다(전체 거리에서의 비율). */
const ENOUGH = 0.3;

type Drag = { pointerId: number; startY: number; inBody: boolean; moving: boolean; travel: number; lastY: number; lastTime: number; speed: number };

type Props = {
  /** 안쪽 내용의 id. 시트를 여는 다른 단추의 aria-controls에 쓴다. */
  id: string;
  open: boolean;
  onOpenChange(open: boolean): void;
  /** 폰에서 시트를 만지거나 요약에 초점이 가면, 하려던 일보다 먼저 부른다. target은 만진 요소다. */
  onTouch(target: Element): void;
  /** 닫혀 있을 때 보이는 요약 */
  summary: ReactNode;
  /** 요약이 바뀌면 화면을 못 보는 사람에게 읽어 줄지 */
  announce: boolean;
  /** 열면 보이는 내용. PC에서는 늘 보인다. */
  children: ReactNode;
};

/**
 * 폰에서 지도 아래에 걸쳐 있는 시트. 끌거나, 손잡이 단추나, Escape(닫기)로 여닫는다.
 * PC에서는 상자가 아무 모양도 갖지 않고 내용만 왼쪽 패널에 놓인다(map.css).
 */
export function BottomSheet({ id, open, onOpenChange, onTouch, summary, announce, children }: Props) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HTMLButtonElement>(null);
  const drag = useRef<Drag>(null);
  /** 끌고 난 손을 뗄 때 오는 click은 누른 것이 아니다. */
  const dragged = useRef(false);

  // 지도의 카드보다 먼저 받아서, Escape 한 번에 하나만 닫히게 한다.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !isPhoneLayout() || sheetRef.current!.closest("[inert]")) return;
      event.preventDefault();
      if (bodyRef.current!.contains(document.activeElement)) handleRef.current!.focus();
      onOpenChange(false);
    };
    document.addEventListener("keydown", onKeyDown, { capture: true });
    return () => document.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [open, onOpenChange]);

  function start(event: PointerEvent) {
    const target = event.target as Element;
    if (isPhoneLayout()) onTouch(target);
    // 끄는 동안에 닿은 다른 손가락은 보지 않는다.
    if (drag.current?.moving) return;
    dragged.current = false;
    if (!event.isPrimary || event.button !== 0 || !isPhoneLayout()) return;
    const inBody = bodyRef.current!.contains(target);
    // 안쪽은 손가락으로, 맨 위에서만 끌어내린다. 목록은 스스로 스크롤된다.
    if (inBody && (event.pointerType === "mouse" || bodyRef.current!.scrollTop > 0)) return;
    if (target.closest(".post-list")) return;
    drag.current = { pointerId: event.pointerId, startY: event.clientY, inBody, moving: false, travel: 0, lastY: event.clientY, lastTime: event.timeStamp, speed: 0 };
  }

  function follow({ pointerId, clientY: y, timeStamp: time }: PointerEvent) {
    const now = drag.current;
    if (now?.pointerId !== pointerId) return;
    const sheet = sheetRef.current!;
    const moved = y - now.startY;
    if (!now.moving) {
      if (Math.abs(moved) < SLOP) return;
      if (now.inBody && moved < 0) return void (drag.current = null);
      now.moving = true;
      now.travel = sheet.offsetHeight - parseFloat(getComputedStyle(sheet).getPropertyValue("--peek"));
      sheet.toggleAttribute("data-dragging", true);
      sheet.setPointerCapture(pointerId);
    }
    if (time > now.lastTime) now.speed = (y - now.lastY) / (time - now.lastTime);
    now.lastY = y;
    now.lastTime = time;
    const down = Math.max(0, Math.min((open ? 0 : now.travel) + moved, now.travel));
    sheet.style.transform = `translateY(${down}px)`;
    sheet.style.setProperty("--shown", String(1 - down / now.travel));
  }

  function finish({ pointerId, timeStamp }: PointerEvent, settle: boolean) {
    const last = drag.current;
    if (last?.pointerId !== pointerId) return;
    drag.current = null;
    if (!last.moving) return;
    dragged.current = true;
    const sheet = sheetRef.current!;
    sheet.toggleAttribute("data-dragging", false);
    sheet.style.removeProperty("transform");
    sheet.style.removeProperty("--shown");
    const toward = open ? 1 : -1;
    const moved = (last.lastY - last.startY) * toward;
    const speed = timeStamp - last.lastTime > PAUSE ? 0 : last.speed * toward;
    const flicked = speed > FLICK && moved > FLICK_TRAVEL;
    if (settle && (flicked || (speed > -FLICK && moved > last.travel * ENOUGH))) onOpenChange(!open);
  }

  // 안쪽을 쓸어내려 시트를 끄는 동안에는 브라우저가 스크롤로 여기지 않게 한다. React의 onTouchMove로는 막을 수 없다.
  useEffect(() => {
    const body = bodyRef.current!;
    const hold = (event: TouchEvent) => {
      if (event.touches.length !== 1) return;
      const now = drag.current;
      if (now && (now.moving || event.touches[0]!.clientY - now.startY >= HOLD) && event.cancelable) event.preventDefault();
    };
    body.addEventListener("touchmove", hold, { passive: false });
    return () => body.removeEventListener("touchmove", hold);
  }, []);

  return (
    <div
      ref={sheetRef}
      className="sheet"
      data-open={open || undefined}
      onPointerDown={start}
      onPointerMove={follow}
      onPointerUp={(event) => finish(event, true)}
      onPointerCancel={(event) => finish(event, false)}
      onClickCapture={(event) => {
        // 손가락으로 끌면 click이 오지 않을 때가 많다. 그 뒤에 키보드로 누른 것(detail이 0)까지 막지 않는다.
        if (!dragged.current || event.detail === 0) return;
        dragged.current = false;
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <p className="map-credits">
        <MapCredits />
      </p>
      <div className="sheet-paper">
        <Sky />
        <button ref={handleRef} type="button" className="sheet-handle" aria-expanded={open} aria-controls={id} onClick={() => onOpenChange(!open)}>
          소개와 최근 기록
        </button>
        <div className="sheet-content">
          <div className="sheet-summary" aria-live={announce ? "polite" : "off"} onFocus={(event) => onTouch(event.target)}>
            {summary}
          </div>
          <div ref={bodyRef} id={id} className="sheet-body">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
