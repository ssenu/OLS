import { kmBetween, type LngLat } from "../lib/geo";
import { groupOf, type PinGroup, type PinPost } from "./cluster";

/** 지도가 뜬 뒤, 모든 핀을 한눈에 보여주는 시간 */
export const FIRST_DELAY_MS = 1600;
/** 한 곳에 머무는 시간. 카드가 뜬 때부터 센다. */
export const DWELL_MS = 6000;
/** 이 안이면 같은 곳이다. */
const SAME_PLACE_KM = 0.05;
/** 위도가 이만큼(약 110m) 다르면 거리를 재 볼 것도 없다. */
const FAR_LAT = 0.001;

const isSamePlace = (a: LngLat, b: LngLat) => Math.abs(a.lat - b.lat) < FAR_LAT && kmBetween(a, b) <= SAME_PLACE_KM;
const holds = (place: PinGroup, ids: Set<string>) => place.posts.some((post) => ids.has(post.id));
const idsOf = (place: PinGroup) => place.posts.map((post) => post.id);

/** 둘러볼 곳들. 50m 안의 글은 한곳으로 본다. */
export function groupByPlace(pins: PinPost[]): PinGroup[] {
  let places: PinPost[][] = [];
  for (const pin of pins) {
    const near = places.filter((posts) => posts.some((post) => isSamePlace(post.place, pin.place)));
    if (near.length) places = places.filter((posts) => !near.includes(posts));
    places.push([...near.flat(), pin]);
  }
  return places.map(groupOf);
}

/** 그 거리를 날아가는 시간 */
export function flightMs(km: number): number {
  return Math.min(4200, 1400 + km * 7);
}

export type TourOptions = {
  places: PinGroup[];
  /** 그곳으로 날아간다. ms쯤 걸리고, 지도가 정말 멎으면 arrived를 부른다. */
  visit(place: PinGroup, post: PinPost, ms: number, arrived: () => void): void;
  /** 닿았으니 그 글의 카드를 띄운다. */
  arrive(post: PinPost): void;
  /** 다음 곳으로 떠난다. 떠 있던 카드를 치운다. */
  leave(): void;
  /** 지금 지도의 가운데 */
  from(): LngLat;
  /** 0 이상 1 미만의 난수 */
  random(): number;
};

export type Tour = {
  /** delayMs 뒤에 떠난다. 멈췄던 것이면 이번 바퀴에 아직 안 들른 곳으로 이어 간다. */
  start(delayMs?: number): void;
  /** 멈춘다. 저절로 다시 시작하지 않는다. */
  stop(): void;
  running(): boolean;
  /** running()이 바뀔 때마다 부른다. */
  subscribe(cb: () => void): () => void;
  /** 가려진 탭에서는 넘어가지 않는다. 풀리면 기다리던 시간을 처음부터 다시 센다. */
  setPaused(paused: boolean): void;
  /** 글이 바뀌어 둘러볼 곳이 달라졌다. */
  setPlaces(places: PinGroup[]): void;
};

/**
 * 지도를 무작위 순서로 한 곳씩 옮겨 다니게 하는 순서와 시간. 지도와 화면은 모른다.
 * 한 바퀴를 다 돌기 전에는 같은 곳에 다시 가지 않는다. 한 곳뿐이면 한 번 가고 끝난다.
 */
export function createTour({ places, visit, arrive, leave, from, random }: TourOptions): Tour {
  let running = false;
  let paused = false;
  /** 다음에 떠날 때까지 기다리는 시간. 날아가는 동안과 멈춰 있을 때는 null. */
  let waiting: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** 지금 가고 있거나 머무는 곳 */
  let current: { place: PinGroup; post: PinPost } | null = null;
  /** 이번 바퀴에 들른 곳과 마지막에 들른 곳의 글들. 핀이 바뀌어도 알아보게 글로 기억한다. */
  let visited = new Set<string>();
  let last = new Set<string>();
  const listeners = new Set<() => void>();

  const oneOf = <T>(items: T[]): T => items[Math.floor(random() * items.length)]!;

  function setRunning(value: boolean) {
    running = value;
    for (const listener of [...listeners]) listener();
  }

  function leaveAfter(ms: number) {
    waiting = ms;
    clearTimeout(timer);
    if (!paused) timer = setTimeout(depart, ms);
  }

  function nextPlace(): PinGroup {
    const left = places.filter((place) => !holds(place, visited));
    if (left.length) return oneOf(left);
    visited = new Set();
    const others = places.filter((place) => !holds(place, last));
    return oneOf(others.length ? others : places);
  }

  function depart() {
    waiting = null;
    const place = nextPlace();
    const flight = { place, post: oneOf(place.posts) };
    current = flight;
    leave();
    // 멈췄거나 다른 곳으로 떠난 뒤에 온 소식은 듣지 않는다.
    visit(place, flight.post, flightMs(kmBetween(from(), place)), () => current === flight && waiting === null && land(flight.post));
  }

  function land(post: PinPost) {
    last = new Set(idsOf(current!.place));
    for (const id of last) visited.add(id);
    arrive(post);
    if (places.length === 1) stop();
    else leaveAfter(DWELL_MS);
  }

  function stop() {
    if (!running) return;
    clearTimeout(timer);
    waiting = null;
    current = null;
    setRunning(false);
  }

  return {
    start(delayMs = FIRST_DELAY_MS) {
      if (running || places.length === 0) return;
      leaveAfter(delayMs);
      setRunning(true);
    },
    stop,
    running: () => running,
    subscribe(cb) {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    setPaused(value) {
      paused = value;
      clearTimeout(timer);
      if (waiting !== null) leaveAfter(waiting);
    },
    setPlaces(next) {
      places = next;
      if (!running) return;
      if (places.length === 0) return stop();
      if (!current) return;
      const { place, post } = current;
      const now = places.find(({ posts }) => posts.some(({ id }) => id === post.id));
      const staying = waiting !== null;
      if (!now || !isSamePlace(now, place)) {
        current = null;
        leaveAfter(0);
      } else if (staying && places.length === 1) stop();
    },
  };
}
