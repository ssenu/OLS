import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { kmBetween, type LngLat } from "../../src/lib/geo";
import type { PinGroup, PinPost } from "../../src/map/cluster";
import { createTour, DWELL_MS, FIRST_DELAY_MS, flightMs, groupByPlace } from "../../src/map/tour";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  expect(vi.getTimerCount(), "남은 타이머").toBe(0);
  vi.useRealTimers();
});

const tick = (ms: number) => vi.advanceTimersByTime(ms);

// ---------- 글과 장소 ----------

let count = 0;
const pin = (lng: number, lat: number, id = `post-${++count}`): PinPost => ({
  id,
  boardId: "b",
  boardName: "데이트",
  title: "함께 걸은 날",
  date: "2026-12-20",
  time: "day",
  weather: "clear",
  temp: 3,
  place: { name: "서울숲", lat, lng },
  song: null,
  cover: null,
  excerpt: "",
});

const at = (place: PinPost["place"], id: string) => pin(place.lng, place.lat, id);
const SEOUL = { name: "서울숲", lng: 127.0374, lat: 37.5444 };
const BUSAN = { name: "해운대", lng: 129.1604, lat: 35.1587 };
const JEJU = { name: "협재", lng: 126.2397, lat: 33.3941 };
const GANGNEUNG = { name: "안목해변", lng: 128.9477, lat: 37.7714 };
const JEONJU = { name: "한옥마을", lng: 127.153, lat: 35.815 };

const three = [at(SEOUL, "seoul"), at(BUSAN, "busan"), at(JEJU, "jeju")];
const five = [...three, at(GANGNEUNG, "gangneung"), at(JEONJU, "jeonju")];

/** 위도 1m */
const METER = 1 / 111_195;

// ---------- 정해진 난수로 도는 둘러보기 ----------

function numbers(seed: number) {
  return () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
}

/** 지도 대신, 걸린다고 한 시간이 지나면 닿았다고 알린다. slowBy는 그보다 늦는 시간. */
function setup(pins: PinPost[], { seed = 7, slowBy = 0 } = {}) {
  const log: string[] = [];
  const visit = vi.fn((_place: PinGroup, post: PinPost, ms: number, arrived: () => void) => {
    log.push(`go ${post.id}`);
    setTimeout(arrived, ms + slowBy);
  });
  const arrive = vi.fn((post: PinPost) => void log.push(`at ${post.id}`));
  const leave = vi.fn(() => void log.push("leave"));
  let here: LngLat = { lng: 127.8, lat: 36 };
  const t = createTour({ places: groupByPlace(pins), visit, arrive, leave, from: () => here, random: numbers(seed) });
  /** n번째 이동에 걸리는 시간 */
  const ms = (n: number) => visit.mock.calls[n]![2];
  const gone = () => visit.mock.calls.map(([, post]) => post.id);
  const stayed = () => arrive.mock.calls.map(([post]) => post.id);
  /** 날아가서 닿을 때까지 */
  const land = () => {
    const before = arrive.mock.calls.length;
    while (arrive.mock.calls.length === before) tick(100);
  };
  return { t, visit, arrive, leave, log, ms, gone, stayed, land, moveTo: (to: LngLat) => (here = to) };
}

/** 그만큼 옮겨 다닌 곳들 */
function run(pins: PinPost[], visits: number, seed?: number): string[] {
  const { t, visit } = setup(pins, { seed });
  t.start();
  while (visit.mock.calls.length < visits) tick(500);
  t.stop();
  vi.clearAllTimers(); // 지도가 뒤늦게 보내는 도착
  return visit.mock.calls.map(([place]) => place.key);
}

// ---------- 시간 ----------

test("1.6초 뒤 출발하고, 도착해서 6초 머문다", () => {
  const { t, visit, arrive, ms } = setup(five);
  t.start();
  tick(1599);
  expect(visit).toHaveBeenCalledTimes(0);
  tick(1);
  expect(visit).toHaveBeenCalledTimes(1);
  tick(ms(0) - 1);
  expect(arrive).toHaveBeenCalledTimes(0);
  tick(1);
  expect(arrive).toHaveBeenCalledTimes(1);
  tick(5999);
  expect(visit).toHaveBeenCalledTimes(1);
  tick(1);
  expect(visit).toHaveBeenCalledTimes(2);
  t.stop();
  vi.clearAllTimers();
  expect([FIRST_DELAY_MS, DWELL_MS]).toEqual([1600, 6000]);
});

test("지도가 늦게 멎으면 카드도 6초도 거기서부터다", () => {
  const { t, visit, arrive, ms, log } = setup(five, { slowBy: 3000 });
  t.start();
  tick(1600);
  tick(ms(0) + 2999);
  expect(arrive).toHaveBeenCalledTimes(0);
  tick(1);
  expect(arrive).toHaveBeenCalledTimes(1);
  tick(5999);
  expect(visit).toHaveBeenCalledTimes(1);
  tick(1);
  expect(visit).toHaveBeenCalledTimes(2);
  expect(log.map((line) => line.split(" ")[0])).toEqual(["leave", "go", "at", "leave", "go"]);
  t.stop();
  vi.clearAllTimers();
});

test("이동 시간은 거리에 따라 1.4~4.2초", () => {
  expect([0, 100, 1000].map(flightMs)).toEqual([1400, 2100, 4200]);
  const { t, moveTo, ms, visit } = setup([at(SEOUL, "seoul")]);
  moveTo(BUSAN);
  t.start(0);
  tick(0);
  expect(visit).toHaveBeenCalledTimes(1);
  expect(ms(0)).toBeCloseTo(1400 + kmBetween(BUSAN, SEOUL) * 7);
  t.stop();
  vi.clearAllTimers();
});

// ---------- 순서 ----------

test("한 바퀴 안에 같은 곳이 없고, 바퀴가 바뀔 때도 연달아 나오지 않는다", () => {
  for (const seed of [1, 2, 3]) {
    const k = run(five, 5 * 20, seed);
    for (let i = 0; i < k.length; i += 5) expect(new Set(k.slice(i, i + 5)).size).toBe(5);
    for (let i = 1; i < k.length; i++) expect(k[i]).not.toBe(k[i - 1]);
  }
});

test("순서는 바퀴마다 다르다", () => {
  const k = run(five, 5 * 20);
  const rounds = Array.from({ length: 20 }, (_, n) => k.slice(n * 5, n * 5 + 5).join());
  expect(new Set(rounds).size).toBeGreaterThan(10);
});

test("두 곳이면 번갈아 간다", () => {
  const k = run(five.slice(0, 2), 6);
  expect(k).toEqual([k[0], k[1], k[0], k[1], k[0], k[1]]);
  expect(k[0]).not.toBe(k[1]);
});

test("글이 여러 개인 곳은 한 번에 하나만, 들를 때마다 무작위로", () => {
  const many = ["a", "b", "c"].map((id) => at(SEOUL, id));
  const { t, gone, stayed, land } = setup([...many, at(BUSAN, "busan")]);
  t.start();
  for (let n = 0; n < 40; n++) land();
  t.stop();
  const inSeoul = gone().filter((id) => id !== "busan");
  expect(inSeoul).toHaveLength(20);
  expect(new Set(inSeoul)).toEqual(new Set(["a", "b", "c"]));
  expect(stayed()).toEqual(gone());
});

test("한 곳뿐이면 한 번만 가고 끝난다. 없으면 가지 않는다", () => {
  const one = setup([at(SEOUL, "a"), at(SEOUL, "b")]);
  one.t.start();
  tick(1600);
  expect(one.t.running()).toBe(true);
  tick(one.ms(0));
  expect(one.arrive).toHaveBeenCalledTimes(1);
  expect(one.t.running()).toBe(false);
  tick(60_000);
  expect(one.visit).toHaveBeenCalledTimes(1);
  // 다시 누르면 또 한 번 간다.
  one.t.start(0);
  one.land();
  tick(60_000);
  expect(one.visit).toHaveBeenCalledTimes(2);

  const none = setup([]);
  none.t.start();
  expect(none.t.running()).toBe(false);
  tick(60_000);
  expect(none.visit).toHaveBeenCalledTimes(0);
});

// ---------- 멈추고 이어 가기 ----------

test("멈추면 다시 시작하지 않는다", () => {
  const { t, visit } = setup(five);
  t.start();
  tick(2000);
  t.stop();
  tick(60000);
  expect(visit).toHaveBeenCalledTimes(1);
});

test("떠나기 전에 멈추면 떠나지 않고, 날아가다 멈추면 뒤늦게 닿아도 카드가 뜨지 않는다", () => {
  const before = setup(five);
  before.t.start();
  tick(1599);
  before.t.stop();
  tick(60_000);
  expect(before.log).toEqual([]);

  const flying = setup(five);
  flying.t.start();
  tick(1600 + 500);
  flying.t.stop();
  // 앞의 이동이 닿았다고 알릴 때 이미 다음 이동 중이다.
  flying.t.start(0);
  tick(0);
  tick(flying.ms(0) - 500);
  expect(flying.arrive).toHaveBeenCalledTimes(0);
  tick(flying.ms(1));
  expect(flying.stayed()).toEqual([flying.gone()[1]]);
  flying.t.stop();
});

test("이어 가면 바로 떠나고, 이번 바퀴에 아직 안 들른 곳으로만 간다", () => {
  const { t, visit, gone, stayed, land } = setup(five);
  t.start();
  land();
  land();
  t.stop();
  tick(60_000);
  t.start(0);
  tick(0);
  expect(visit).toHaveBeenCalledTimes(3);
  // 가던 길에 멈춘 곳은 아직 들르지 않은 곳이다.
  tick(100);
  t.stop();
  t.start(0);
  for (let n = 0; n < 3; n++) land();
  t.stop();
  expect(new Set(stayed()).size).toBe(5);
  expect(gone()).toHaveLength(6);
  vi.clearAllTimers();
});

test("멈춘 곳에서 이어 가도, 바퀴가 바뀔 때 같은 곳으로 다시 가지 않는다", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const { t, land, stayed } = setup(three, { seed });
    t.start();
    for (let n = 0; n < 3; n++) land();
    t.stop();
    t.start(0);
    land();
    t.stop();
    expect(stayed()[3]).not.toBe(stayed()[2]);
  }
});

test("켜져 있는지 바뀔 때마다 알리고, 겹쳐 불러도 한 번이다", () => {
  const { t, visit } = setup(five);
  const seen: boolean[] = [];
  const forget = t.subscribe(() => seen.push(t.running()));
  t.start();
  t.start();
  t.stop();
  t.stop();
  expect(seen).toEqual([true, false]);
  forget();
  t.start();
  tick(1600);
  expect(visit).toHaveBeenCalledTimes(1);
  t.stop();
  expect(seen).toHaveLength(2);
  vi.clearAllTimers();
});

// ---------- 가려진 탭 ----------

test("가려진 탭에서는 넘어가지 않고, 돌아오면 지금 곳의 시간을 처음부터 센다", () => {
  const { t, visit, arrive, ms, land } = setup(five);
  t.start();
  tick(1000);
  t.setPaused(true);
  tick(60_000);
  expect(visit).toHaveBeenCalledTimes(0);
  t.setPaused(false);
  tick(1599);
  expect(visit).toHaveBeenCalledTimes(0);
  tick(1);
  expect(visit).toHaveBeenCalledTimes(1);

  // 날아가는 동안 가려졌다가, 가려진 채로 닿는다.
  t.setPaused(true);
  tick(ms(0) + 60_000);
  expect(arrive).toHaveBeenCalledTimes(1);
  expect(visit).toHaveBeenCalledTimes(1);
  t.setPaused(false);
  tick(5999);
  expect(visit).toHaveBeenCalledTimes(1);
  tick(1);
  expect(visit).toHaveBeenCalledTimes(2);
  land();

  // 머무는 동안
  tick(5000);
  t.setPaused(true);
  tick(60_000);
  t.setPaused(false);
  tick(5999);
  expect(visit).toHaveBeenCalledTimes(2);
  tick(1);
  expect(visit).toHaveBeenCalledTimes(3);
  t.stop();
  vi.clearAllTimers();
});

test("가려진 동안 멈추면 돌아와도 떠나지 않는다", () => {
  const { t, visit } = setup(five);
  t.start();
  t.setPaused(true);
  t.stop();
  t.setPaused(false);
  tick(60_000);
  expect(visit).toHaveBeenCalledTimes(0);
});

// ---------- 핀이 바뀔 때 ----------

describe("핀이 바뀌면", () => {
  const without = (id: string, pins = five) => groupByPlace(pins.filter((post) => post.id !== id));

  test("지운 글로는 가지 않는다", () => {
    const { t, gone, land } = setup(five);
    t.start();
    land();
    const next = five.find((post) => post.id !== gone()[0])!.id;
    t.setPlaces(without(next));
    for (let n = 0; n < 12; n++) land();
    t.stop();
    expect(gone()).not.toContain(next);
    expect(new Set(gone()).size).toBe(4);
  });

  test("가던 곳의 글을 지우면 바로 다른 곳으로 가고, 지운 글의 카드는 뜨지 않는다", () => {
    const { t, gone, stayed, land } = setup(five);
    t.start();
    tick(1700);
    const deleted = gone()[0]!;
    t.setPlaces(without(deleted));
    tick(0);
    expect(gone()).toHaveLength(2);
    land();
    t.stop();
    vi.clearAllTimers();
    expect(stayed()).toEqual([gone()[1]]);
    expect(gone()[1]).not.toBe(deleted);
  });

  test("머물던 글을 지우면 6초를 채우지 않고 떠난다", () => {
    const { t, gone, land } = setup(five);
    t.start();
    land();
    t.setPlaces(without(gone()[0]!));
    tick(0);
    expect(gone()).toHaveLength(2);
    t.stop();
    vi.clearAllTimers();
  });

  test("고치기만 했으면 하던 대로 가고, 들른 곳은 들른 곳이다", () => {
    const { t, gone, land, stayed } = setup(five);
    t.start();
    land();
    const first = gone()[0]!;
    // 제목을 고치고, 들른 곳에 새 글을 하나 더 쓴다.
    const edited = five.map((post) => ({ ...post, title: "고친 제목" }));
    t.setPlaces(groupByPlace([...edited, { ...edited.find((post) => post.id === first)!, id: "new" }]));
    tick(5000);
    expect(gone()).toHaveLength(1);
    for (let n = 0; n < 4; n++) land();
    expect(new Set(stayed()).size).toBe(5);
    expect(stayed()).not.toContain("new");
    t.stop();
  });

  test("가던 글의 장소를 옮기면 옛 자리에 카드를 띄우지 않는다", () => {
    const { t, gone, stayed } = setup(three);
    t.start();
    tick(1700);
    const moved = gone()[0]!;
    t.setPlaces(groupByPlace(three.map((post) => (post.id === moved ? at(GANGNEUNG, moved) : post))));
    tick(0);
    expect(gone()).toHaveLength(2);
    expect(stayed()).toEqual([]);
    t.stop();
    vi.clearAllTimers();
  });

  test("모두 지우면 끝나고, 머물던 곳 하나만 남아도 끝난다", () => {
    const all = setup(five);
    all.t.start();
    all.land();
    all.t.setPlaces([]);
    expect(all.t.running()).toBe(false);
    tick(60_000);
    expect(all.visit).toHaveBeenCalledTimes(1);

    const last = setup(five);
    last.t.start();
    last.land();
    last.t.setPlaces(groupByPlace(five.filter((post) => post.id === last.gone()[0])));
    expect(last.t.running()).toBe(false);
    tick(60_000);
    expect(last.visit).toHaveBeenCalledTimes(1);
  });

  test("멈춰 있는 동안 바뀌어도 저절로 떠나지 않는다", () => {
    const { t, visit, gone, land } = setup([]);
    t.setPlaces(groupByPlace(three));
    tick(60_000);
    expect(visit).toHaveBeenCalledTimes(0);
    t.start(0);
    land();
    t.stop();
    expect(three.map((post) => post.id)).toContain(gone()[0]);
  });
});

// ---------- 같은 곳 ----------

describe("groupByPlace", () => {
  const ids = (places: PinGroup[]) => places.map((place) => place.posts.map((post) => post.id).sort());

  test("50m 안이면 같은 곳", () => {
    const from = (meters: number, id: string) => pin(SEOUL.lng, SEOUL.lat + meters * METER, id);
    expect(ids(groupByPlace([from(0, "a"), from(49, "b")]))).toEqual([["a", "b"]]);
    expect(ids(groupByPlace([from(0, "a"), from(51, "b")]))).toEqual([["a"], ["b"]]);
    // 경도로 떨어진 것도 거리로 본다.
    const east = (meters: number) => (meters * METER) / Math.cos((SEOUL.lat * Math.PI) / 180);
    expect(groupByPlace([from(0, "a"), pin(SEOUL.lng + east(49), SEOUL.lat, "b")])).toHaveLength(1);
    expect(groupByPlace([from(0, "a"), pin(SEOUL.lng + east(51), SEOUL.lat, "b")])).toHaveLength(2);
  });

  test("사이의 글이 나중에 와도 이어진 곳은 하나다", () => {
    const from = (meters: number, id: string) => pin(SEOUL.lng, SEOUL.lat + meters * METER, id);
    expect(groupByPlace([from(0, "a"), from(80, "b"), at(BUSAN, "c"), from(40, "d")]).map((place) => place.posts.length).sort()).toEqual([1, 3]);
  });

  test("글이 없으면 곳도 없다", () => expect(groupByPlace([])).toEqual([]));
});
