import { expect, test } from "vitest";
import { MAX_SCALE, toScreen, type Camera } from "../../src/atlas/camera";
import { groupPins, openGroup, type Pin, type PinGroup } from "../../src/atlas/pins";

const size = { w: 640, h: 640 };
const pc = { near: 34, phone: false, measure: (text: string) => text.length * 14 };
const phone = { near: 30, phone: true, measure: (text: string) => text.length * 12 };
const camera: Camera = { x: 10000, y: 10000, s: 0.1 };

/** 늘 같은 무작위 */
function dice(seed: number) {
  return () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
}
const scattered = (seed: number, count = 200): Pin[] => {
  const roll = dice(seed);
  return Array.from({ length: count }, (_, n) => ({ id: `p${n}`, name: `장소${Math.floor(roll() * 40)}`, at: [7000 + roll() * 6000, 7000 + roll() * 6000] }));
};
const CASES = [0.03, 0.08, 0.17, 0.5, 1.7].flatMap((s, seed) => [pc, phone].map((look) => ({ s, seed: seed + 1, look })));

test.each(CASES)("가까운 핀은 묶이고, 묶음끼리는 near보다 멀다 ($s배)", ({ s, seed, look }) => {
  const pins = scattered(seed);
  const at = { ...camera, s };
  const groups = groupPins(pins, at, size, look);
  // 모든 핀이 한 번씩 들어 있고, 묶음 안의 차례는 처음 차례 그대로다.
  expect(groups.flatMap((group) => group.ids).sort()).toEqual(pins.map((pin) => pin.id).sort());
  const order = new Map(pins.map((pin, n) => [pin.id, n]));
  for (const { ids } of groups) expect(ids).toEqual([...ids].sort((a, b) => order.get(a)! - order.get(b)!));
  groups.forEach((a, n) => groups.slice(n + 1).forEach((b) => expect(Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1])).toBeGreaterThanOrEqual(look.near)));
  if (s === 0.03) expect(groups.length).toBeLessThan(40);
});

type Box = [number, number, number, number];
const label = ({ p: [x, y], side, label }: PinGroup, { phone, measure }: typeof pc): Box => {
  const [w, h] = [measure(label), phone ? 8 : 11];
  if (side === "d") return [x - w / 2, y + 20, x + w / 2, y + 20 + h * 2];
  return side === "r" ? [x + 27, y - h, x + 27 + w, y + h] : [x - 27 - w, y - h, x - 27, y + h];
};
const over = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

test.each(CASES)("이름표끼리, 이름표와 핀이 겹치지 않는다. 자리가 없으면 쓰지 않는다 ($s배)", ({ s, seed, look }) => {
  const groups = groupPins(scattered(seed), { ...camera, s }, size, look);
  const named = groups.filter((group) => group.side);
  const labels = named.map((group) => label(group, look));
  labels.forEach((a, n) => {
    labels.slice(n + 1).forEach((b) => expect(over(a, b)).toBe(false));
    for (const { p: [x, y] } of groups) expect(over(a, [x - 13, y - 13, x + 13, y + 13])).toBe(false);
    expect(a[0]).toBeGreaterThanOrEqual(0);
    expect(a[2]).toBeLessThanOrEqual(size.w);
    // 확대, 축소 버튼의 자리도 비워 둔다.
    expect(over(a, [size.w - 52, size.h - 100, size.w, size.h])).toBe(false);
  });
  expect(named.length).toBeGreaterThan(0);
  if (groups.length > 60) expect(named.length).toBeLessThan(groups.length);
});

const pin = (id: string, name: string, x: number, y = 10000): Pin => ({ id, name, at: [x, y] });

test("묶음의 이름은 '성수동 외 2곳', 한 곳뿐이면 '성수동'", () => {
  const names = (...pins: Pin[]) => groupPins(pins, camera, size, pc).map((group) => group.label);
  expect(names(pin("a", "연남동", 10000), pin("b", "성수동", 10010), pin("c", "성수동", 10020), pin("d", "망원동", 10030))).toEqual(["성수동 외 2곳"]);
  expect(names(pin("a", "성수동", 10000), pin("b", "성수동", 10010))).toEqual(["성수동"]);
  expect(names(pin("a", "연남동", 10000), pin("b", "성수동", 10010))).toEqual(["연남동 외 1곳"]);
});

test("이름은 오른쪽, 자리가 없으면 왼쪽, 그것도 없으면 아래", () => {
  const side = (...pins: Pin[]) => groupPins(pins, camera, size, pc)[0]!.side;
  expect(side(pin("a", "성수동", 10000))).toBe("r");
  expect(side(pin("a", "성수동", 10000), pin("b", "연남동", 10500))).toBe("l");
  expect(side(pin("a", "성수동", 10000), pin("b", "연남동", 10500), pin("c", "망원동", 9500))).toBe("d");
});

const press = (pins: Pin[], picked: string | null, at = camera) => openGroup(groupPins(pins, at, size, pc)[0]!, pins, picked, at, size);

test("핀 하나를 누르면 그 글이고 지도는 그대로", () => {
  expect(press([pin("a", "성수동", 10000)], null)).toEqual({ pick: "a", to: null });
});

test("같은 자리의 글 셋은 누를 때마다 다음 글이고 지도는 그대로", () => {
  const pins = ["a", "b", "c"].map((id) => pin(id, "성수동", 10000));
  expect(press(pins, "x")).toEqual({ pick: "a", to: null });
  expect(press(pins, "a")).toEqual({ pick: "b", to: null });
  expect(press(pins, "b")).toEqual({ pick: "c", to: null });
  expect(press(pins, "c")).toEqual({ pick: "a", to: null });
});

test("떨어진 글들의 묶음은 1.6배 이상 다가가고 MAX_SCALE을 넘지 않는다", () => {
  const pins = [pin("a", "성수동", 10000), pin("b", "연남동", 10200), pin("c", "망원동", 10100, 10150)];
  for (const s of [0.02, 0.1, 0.12]) {
    const { pick, to } = press(pins, "b", { ...camera, s });
    // 보고 있던 글이 묶음 안에 있으면 그대로 둔다.
    expect(pick).toBe("b");
    expect(to!.s).toBeGreaterThanOrEqual(s * 1.6);
    expect(to!.s).toBeLessThanOrEqual(MAX_SCALE);
    // 다가가면 묶음이 모두 화면 안에 있다.
    for (const { at } of pins) {
      const [x, y] = toScreen(to!, size, at);
      expect(Math.min(x, y)).toBeGreaterThan(0);
      expect(Math.max(x, y)).toBeLessThan(640);
    }
  }
  expect(press(pins, null).pick).toBe("a");
  expect(press([pin("a", "성수동", 10000), pin("b", "연남동", 10015)], null, { ...camera, s: 1.5 }).to!.s).toBe(MAX_SCALE);
});

test("더 다가갈 수 없는데도 묶여 있으면, 누를 때마다 다음 글", () => {
  const pins = [pin("a", "성수동", 10000), pin("b", "성수역", 10010)];
  expect(press(pins, "a", { ...camera, s: MAX_SCALE })).toEqual({ pick: "b", to: null });
  expect(press(pins, "b", { ...camera, s: MAX_SCALE })).toEqual({ pick: "a", to: null });
});
