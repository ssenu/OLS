import { clampCamera, flight, homeCamera, MAX_SCALE, zoomAt, type Camera, type Size } from "./camera";
import type { Country } from "./countries";
import { drawMap, edgeOf, labelFont, levelOf, rimOf, type Level, type OpenedMap } from "./draw";
import { groupPins, openGroup, type Pin, type PinGroup } from "./pins";
import type { Point } from "./projection";

// 지도를 움직이고 그리는 일. 화면을 그릴 때마다 React를 거치지 않으려고 따로 둔다.

type Told = {
  /** 한 장면을 그렸다. fade는 핀마다 0(가장자리라서 안 보인다)에서 1까지 */
  onFrame(groups: PinGroup[], fade: number[]): void;
  /** 더 확대하거나 축소할 수 있는지 */
  onLimits(limits: { closer: boolean; farther: boolean }): void;
  /** 다른 곳으로 옮겨 갔다. ids는 지금 보이는 글. 새 글부터 */
  onLand(ids: string[]): void;
};

export type Engine = {
  setPins(pins: Pin[]): void;
  /** 묶음을 눌렀다. 고를 글과, 다가가기 시작했는지를 준다. */
  open(ids: string[], picked: string | null): { pick: string; moving: boolean };
  /** 확대(1)와 축소(-1) 버튼 */
  zoom(way: 1 | -1): void;
  home(): void;
  stop(): void;
};

/** 이보다 많이 움직였으면(px) 누른 것이 아니라 끈 것이다. */
const SLOP = 5;
/** 처음에 선이 자라는 시간과, 선의 자세함이 바뀌는 시간(ms) */
const GROW_MS = 1300;
const MIX_MS = 220;

/** box 안의 canvas에 지도를 그리고 손짓을 받는다. calm이면 처음에 선이 자라지 않고 바로 다 보인다. */
export function startEngine(box: HTMLElement, canvas: HTMLCanvasElement, country: Country, map: OpenedMap, calm: boolean, told: Told): Engine {
  const ctx = canvas.getContext("2d")!;
  const over = new AbortController();
  const { signal } = over;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)");
  const wide = window.matchMedia("(min-width: 768px)");

  let pins: Pin[] = [];
  let groups: PinGroup[] = [];
  let size: Size = { w: 0, h: 0 };
  let ratio = 1;
  let phone = false;
  let home: Camera = { x: 0, y: 0, s: 1 };
  let camera: Camera | null = null;
  let level: { from: Level; to: Level; k: number } = { from: 0, to: 0, k: 1 };
  let born = calm || still.matches ? 1 : 0;
  let fly: (ReturnType<typeof flight> & { to: Camera; from: number | null }) | null = null;
  let landing = false;
  let raf = 0;
  let last = 0;
  let limits = "";

  /* ---------- 그리기 ---------- */

  const ask = () => {
    raf ||= requestAnimationFrame(frame);
  };

  function frame(now: number) {
    raf = 0;
    if (!camera) return;
    const passed = Math.min(50, now - last || 16);
    last = now;
    if (fly) {
      fly.from ??= now;
      const k = (now - fly.from) / fly.ms;
      camera = fly.at(k);
      if (k >= 1) {
        fly = null;
        landing = true;
      }
    }
    const to = levelOf(camera.s, phone);
    if (to !== level.to) level = { from: level.to, to, k: still.matches ? 1 : 0 };
    else if (level.k < 1) level.k = Math.min(1, level.k + passed / MIX_MS);
    if (born < 1) born = Math.min(1, born + passed / GROW_MS);

    paint(camera);
    if (fly || level.k < 1 || born < 1) ask();
    if (landing) {
      landing = false;
      const seen = new Set(groups.filter(({ p: [x, y] }) => x > 0 && y > 0 && x < size.w && y < size.h).flatMap(({ ids }) => ids));
      told.onLand(pins.filter(({ id }) => seen.has(id)).map(({ id }) => id));
    }
  }

  function paint(camera: Camera) {
    ctx.font = labelFont(phone);
    groups = groupPins(pins, camera, size, { near: phone ? 30 : 34, phone, measure });
    drawMap(ctx, map, { camera, home, size, phone, ratio, mix: level, born, pins: groups });
    const rim = rimOf(camera, home);
    told.onFrame(groups, groups.map(({ p }) => (born < 1 ? 0 : Math.max(0, Math.min(1, (0.95 + (1 - rim) - edgeOf(size, p)) / 0.13)))));

    const [closer, farther] = [camera.s < MAX_SCALE * 0.999, camera.s > home.s * 1.001];
    if (limits !== (limits = `${closer} ${farther}`)) told.onLimits({ closer, farther });
    // 온 나라를 볼 때는 위아래로 쓸면 페이지가 움직인다. 다가간 뒤에는 지도가 움직인다.
    const whole = camera.s < home.s * 1.08 && Math.hypot(camera.x - home.x, camera.y - home.y) * camera.s < 40;
    box.style.touchAction = whole ? "pan-y" : "none";
  }

  const widths = new Map<string, number>();
  function measure(text: string): number {
    const key = `${phone} ${text}`;
    let width = widths.get(key);
    if (width === undefined) {
      ctx.font = labelFont(phone);
      widths.set(key, (width = ctx.measureText(text).width));
    }
    return width;
  }

  /** 크기가 바뀌었다. 온 나라를 보고 있었으면 다시 맞추고, 아니면 보던 곳을 지킨다. */
  function layout() {
    const [w, h] = [box.clientWidth, box.clientHeight];
    // 달력을 보는 동안에는 숨어 있다.
    if (w === 0 || h === 0) return;
    size = { w, h };
    phone = !wide.matches;
    ratio = Math.min(3, window.devicePixelRatio);
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    // 지도는 제 칸보다 넓게 그려서, 넓힌 만큼은 비우고 맞춘다.
    const [outer, inner] = [box.getBoundingClientRect(), box.parentElement!.getBoundingClientRect()];
    const next = homeCamera(country, size, [inner.top - outer.top, outer.right - inner.right, outer.bottom - inner.bottom, inner.left - outer.left]);
    const kept = camera !== null && !same(camera, home) ? clampCamera(camera, next, country) : next;
    if (camera === null) level = { from: 0, to: levelOf(kept.s, phone), k: 1 };
    home = next;
    camera = kept;
    ask();
  }

  /* ---------- 움직이기 ---------- */

  const same = (a: Camera, b: Camera) => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6 && Math.abs(a.s - b.s) < 1e-9;

  function move(to: Camera) {
    fly = null;
    camera = clampCamera(to, home, country);
    ask();
  }

  function flyTo(to: Camera) {
    if (!camera) return;
    const goal = clampCamera(to, home, country);
    if (still.matches) {
      move(goal);
      landing = true;
    } else fly = { ...flight(camera, goal, size), to: goal, from: null };
    ask();
  }

  const at = (event: { clientX: number; clientY: number }): Point => {
    const { left, top } = box.getBoundingClientRect();
    return [event.clientX - left, event.clientY - top];
  };
  const onControl = (event: Event) => (event.target as Element).closest(".zoom") !== null;

  const fingers = new Map<number, Point>();
  /** 누른 자리에서 가장 멀리 움직인 거리 */
  let moved = 0;

  box.addEventListener(
    "pointerdown",
    (event) => {
      if (event.button !== 0 || onControl(event)) return;
      fly = null;
      fingers.set(event.pointerId, at(event));
      moved = fingers.size === 1 ? 0 : Infinity;
    },
    { signal },
  );
  box.addEventListener(
    "pointermove",
    (event) => {
      const a = fingers.get(event.pointerId);
      if (!a || !camera) return;
      const b = at(event);
      const other = [...fingers].find(([id]) => id !== event.pointerId)?.[1];
      // 조금 떨린 것은 넘기고, 끌기 시작하면 처음 누른 자리부터 따라간다.
      if (!other && moved <= SLOP && (moved = Math.hypot(b[0] - a[0], b[1] - a[1])) <= SLOP) return;
      fingers.set(event.pointerId, b);
      if (!other) {
        // 핀에서 끌기 시작해도 지도가 끝까지 따라오게 한다.
        if (!box.hasPointerCapture(event.pointerId)) box.setPointerCapture(event.pointerId);
        box.dataset.drag = "";
        return move({ ...camera, x: camera.x - (b[0] - a[0]) / camera.s, y: camera.y - (b[1] - a[1]) / camera.s });
      }
      // 두 손가락: 벌린 만큼 확대하고, 가운데를 따라 옮긴다.
      const [before, after] = [Math.hypot(a[0] - other[0], a[1] - other[1]), Math.hypot(b[0] - other[0], b[1] - other[1])];
      const middle: Point = [(b[0] + other[0]) / 2, (b[1] + other[1]) / 2];
      const next = before > 4 ? zoomAt(camera, home, size, middle, after / before) : camera;
      move({ ...next, x: next.x - (b[0] - a[0]) / 2 / next.s, y: next.y - (b[1] - a[1]) / 2 / next.s });
    },
    { signal },
  );
  for (const type of ["pointerup", "pointercancel"] as const)
    box.addEventListener(
      type,
      (event) => {
        if (fingers.delete(event.pointerId)) delete box.dataset.drag;
      },
      { signal },
    );
  // 끌고 나서 손을 뗀 것은 누른 것이 아니다. 글쇠로 누른 것(detail이 0)은 언제나 누른 것이다.
  box.addEventListener("click", (event) => event.detail !== 0 && moved > SLOP && !onControl(event) && event.stopPropagation(), { capture: true, signal });
  box.addEventListener(
    "wheel",
    (event) => {
      if (!camera) return;
      event.preventDefault();
      const turned = Math.max(-160, Math.min(160, event.deltaMode ? event.deltaY * 30 : event.deltaY));
      // 트랙패드로 벌리면 ctrl을 누른 휠로 온다.
      move(zoomAt(camera, home, size, at(event), Math.exp(-turned * (event.ctrlKey ? 0.01 : 0.0022))));
    },
    { passive: false, signal },
  );
  box.addEventListener(
    "dblclick",
    (event) => {
      if (!camera || (event.target as Element).closest("button")) return;
      flyTo(zoomAt(camera, home, size, at(event), 2.2));
    },
    { signal },
  );
  box.addEventListener(
    "keydown",
    (event) => {
      if (!camera || event.ctrlKey || event.metaKey || event.altKey) return;
      const from = fly?.to ?? camera;
      const step = 120 / from.s;
      const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
      if (way) flyTo({ ...from, x: from.x + way[0]! * step, y: from.y + way[1]! * step });
      else if (event.key === "+" || event.key === "=") flyTo({ ...from, s: from.s * 1.8 });
      else if (event.key === "-") flyTo({ ...from, s: from.s / 1.8 });
      else return;
      event.preventDefault();
    },
    { signal },
  );

  const observer = new ResizeObserver(layout);
  observer.observe(box);
  // 글꼴은 처음 쓸 때 온다. 오면 폭을 다시 재고 그린다.
  document.fonts.addEventListener(
    "loadingdone",
    () => {
      widths.clear();
      ask();
    },
    { signal },
  );

  return {
    setPins(next) {
      pins = next;
      ask();
    },
    open(ids, picked) {
      const group = groups.find((one) => one.ids.join() === ids.join());
      if (!camera || !group) return { pick: ids[0]!, moving: false };
      const { pick, to } = openGroup(group, pins, picked, camera, size);
      if (to) flyTo(to);
      return { pick, moving: to !== null };
    },
    zoom(way) {
      if (!camera) return;
      const from = fly?.to ?? camera;
      flyTo({ ...from, s: from.s * 2.1 ** way });
    },
    home: () => flyTo(home),
    stop() {
      over.abort();
      observer.disconnect();
      cancelAnimationFrame(raf);
    },
  };
}
