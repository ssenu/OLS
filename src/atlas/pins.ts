import { MAX_SCALE, toScreen, type Camera, type Size } from "./camera";
import type { Point } from "./projection";

export type Pin = { id: string; name: string; at: Point };
/** 화면에서 가까워서 하나로 보이는 핀들. side는 이름을 쓰는 쪽이고, ""는 이름을 쓸 자리가 없다는 뜻이다. */
export type PinGroup = { ids: string[]; p: Point; label: string; side: "r" | "l" | "d" | "" };

/** near: 이보다 가까우면 묶는다(px). measure: 이름표 글자의 폭 */
type Look = { near: number; phone: boolean; measure(text: string): number };
export type Box = [x0: number, y0: number, x1: number, y1: number];

export const overlaps = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/** 핀을 묶고 이름표의 자리를 정한다. pins의 차례(새 글부터)는 묶음 안에서도 그대로다. */
export function groupPins(pins: Pin[], camera: Camera, size: Size, { near, phone, measure }: Look): PinGroup[] {
  const points = pins.map((pin) => toScreen(camera, size, pin.at));
  const middle = (list: number[]): Point => [0, 1].map((k) => list.reduce((sum, n) => sum + points[n]![k]!, 0) / list.length) as Point;
  const close = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]) < near;

  let groups: { list: number[]; p: Point }[] = [];
  points.forEach((point, n) => {
    const group = groups.find(({ p }) => close(p, point));
    if (!group) return groups.push({ list: [n], p: point });
    group.list.push(n);
    group.p = middle(group.list);
  });
  // 묶고 나면 가운데가 옮겨 가서 다른 묶음과 가까워질 수 있다. 더 묶을 것이 없을 때까지 본다.
  for (let pair = nearest(); pair; pair = nearest()) {
    const [a, b] = pair;
    const list = [...a.list, ...b.list].sort((x, y) => x - y);
    groups = groups.map((group) => (group === a ? { list, p: middle(list) } : group)).filter((group) => group !== b);
  }
  function nearest() {
    for (const [n, a] of groups.entries()) for (const b of groups.slice(n + 1)) if (close(a.p, b.p)) return [a, b] as const;
    return null;
  }

  const named = groups.map(({ list, p }): PinGroup => ({ ids: list.map((n) => pins[n]!.id), p, label: nameOf(list.map((n) => pins[n]!.name)), side: "" }));
  const taken = pinBoxes(named, size, phone, measure);
  for (const group of named) {
    const w = measure(group.label);
    for (const side of ["r", "l", "d"] as const) {
      const box = labelBox(group.p, side, w, phone);
      if (box[0] < 2 || box[2] > size.w - 2 || taken.some((other) => overlaps(box, other))) continue;
      taken.push(box);
      group.side = side;
      break;
    }
  }
  return named;
}

function labelBox([x, y]: Point, side: "r" | "l" | "d", w: number, phone: boolean): Box {
  const tall = phone ? 8 : 11;
  if (side === "d") return [x - w / 2 - 3, y + 20, x + w / 2 + 3, y + 20 + tall * 2];
  return side === "r" ? [x + 21, y - tall, x + 30 + w, y + tall] : [x - 30 - w, y - tall, x - 21, y + tall];
}

/** 다른 이름을 쓰면 안 되는 자리: 확대, 축소 버튼과 핀과 핀의 이름 */
export function pinBoxes(groups: PinGroup[], size: Size, phone: boolean, measure: Look["measure"]): Box[] {
  const half = phone ? 15 : 20;
  return [
    [size.w - 52, size.h - 100, size.w, size.h],
    ...groups.map(({ p: [x, y] }): Box => [x - half, y - half, x + half, y + half]),
    ...groups.flatMap(({ p, side, label }) => (side === "" ? [] : [labelBox(p, side, measure(label), phone)])),
  ];
}

/** 가장 많은 이름. 같으면 새 글의 이름 */
function nameOf(names: string[]): string {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  const [first] = [...counts].sort((a, b) => b[1] - a[1])[0]!;
  return counts.size === 1 ? first : `${first} 외 ${counts.size - 1}곳`;
}

/** 묶음을 눌렀을 때 고를 글과 다가갈 자리. 더 다가가도 갈라지지 않으면 누를 때마다 다음 글이고 지도는 그대로다. */
export function openGroup(group: PinGroup, pins: Pin[], picked: string | null, camera: Camera, size: Size): { pick: string; to: Camera | null } {
  const now = group.ids.indexOf(picked ?? "");
  const spots = pins.filter((pin) => group.ids.includes(pin.id)).map((pin) => pin.at);
  const [xs, ys] = [spots.map(([x]) => x), spots.map(([, y]) => y)];
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const [w, h] = [x1 - x0, y1 - y0];
  if (Math.max(w, h) < 1 || camera.s >= MAX_SCALE * 0.999) return { pick: group.ids[(now + 1) % group.ids.length]!, to: null };

  // 가장 가까운 둘이 갈라질 만큼 다가가되, 모두 화면에 남아 있게 한다.
  const gaps = spots.flatMap((a, n) => spots.slice(n + 1).map((b) => Math.hypot(a[0] - b[0], a[1] - b[1]))).filter((gap) => gap >= 1);
  const apart = Math.max(0.3, 60 / Math.min(...gaps));
  const s = Math.min(MAX_SCALE, Math.max(camera.s * 1.6, Math.min((size.w * 0.66) / Math.max(w, 1), (size.h * 0.55) / Math.max(h, 1), apart)));
  return { pick: group.ids[Math.max(now, 0)]!, to: { x: (x0 + x1) / 2, y: (y0 + y1) / 2, s } };
}
