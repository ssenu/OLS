import { describe, expect, test } from "vitest";
import { clusterPins, dividingZoom, MAX_ZOOM, refreshGroup, type PinGroup, type PinPost } from "../../src/map/cluster";

type Bounds = [number, number, number, number];
const korea: Bounds = [124.5, 33, 131, 38.7];
const seoul: Bounds = [126.7, 37.4, 127.3, 37.7];
const world: Bounds = [-180, -85, 180, 85];

let count = 0;
const pin = (lng: number, lat: number, change: Partial<PinPost> = {}): PinPost => ({
  id: `post-${++count}`,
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
  ...change,
});

const same3 = [pin(127.0374, 37.5444), pin(127.0374, 37.5444), pin(127.0374, 37.5444)];
/** 성수동과 서울숲. 1.9km쯤 떨어져 있다. */
const seongsuAndForest = [pin(127.0586, 37.5447), pin(127.0374, 37.5444)];

/** 그 확대에서 두 묶음 사이의 화면 거리 */
function pixels(a: PinGroup, b: PinGroup, zoom: number): number {
  const size = 512 * 2 ** zoom;
  const y = (lat: number) => 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI);
  const turn = Math.abs(a.lng - b.lng) % 360;
  return size * Math.hypot(Math.min(turn, 360 - turn) / 360, y(a.lat) - y(b.lat));
}

const ids = (groups: PinGroup[]) => groups.map((group) => group.posts.map((post) => post.id));

test("같은 장소의 글 3개는 한 핀", () => expect(clusterPins(same3, korea, 17)).toMatchObject([{ posts: { length: 3 } }]));

test("가장 크게 확대해도 같은 장소는 한 핀", () => {
  for (const zoom of [MAX_ZOOM, MAX_ZOOM + 0.5]) expect(clusterPins(same3, korea, zoom)).toHaveLength(1);
});

test("축소하면 묶이고 확대하면 나뉜다", () => {
  expect(clusterPins(seongsuAndForest, korea, 6)).toHaveLength(1);
  expect(clusterPins(seongsuAndForest, seoul, 15)).toHaveLength(2);
});

test("핀이 없으면 묶음도 없다", () => expect(clusterPins([], world, 3)).toEqual([]));

test("묶음 안에서는 최신 글이 먼저이고, 같은 날이면 받은 순서", () => {
  const at = (id: string, date: string) => pin(127, 37, { id, date });
  const pins = [at("a", "2026-01-01"), at("b", "2026-03-01"), at("c", "2026-03-01"), at("d", "2026-02-01")];
  expect(ids(clusterPins(pins, world, 10))).toEqual([["b", "c", "d", "a"]]);
});

test("내림한 확대로 묶어서, 확대하는 중에는 핀이 바뀌지 않는다", () => {
  expect(clusterPins(seongsuAndForest, korea, 11.99)).toEqual(clusterPins(seongsuAndForest, korea, 11));
});

test("같은 묶음은 key가 같고, 글이 바뀌어도 key는 그대로다", () => {
  const [before] = clusterPins(seongsuAndForest, korea, 6);
  const edited = seongsuAndForest.map((post) => ({ ...post, title: "고친 제목" }));
  const [after] = clusterPins(edited, korea, 5);
  expect(after!.key).toBe(before!.key);
  expect(after!.posts[0]!.title).toBe("고친 제목");
});

describe("핀끼리 겹치지 않는다", () => {
  // 정해진 난수로 서울에 200곳
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const many = Array.from({ length: 200 }, () => pin(126.8 + random() * 0.4, 37.45 + random() * 0.2));

  for (const zoom of [-1, 0, 5, 9, 10, 11, 12, 13, 15])
    test(`확대 ${zoom}`, () => {
      const groups = clusterPins(many, world, zoom);
      expect(groups.flatMap((group) => group.posts)).toHaveLength(many.length);
      for (const [i, a] of groups.entries()) for (const b of groups.slice(i + 1)) expect(pixels(a, b, zoom)).toBeGreaterThanOrEqual(44);
    });
});

describe("범위", () => {
  test("범위 밖의 핀은 빠진다. 범위가 달라도 묶는 방법은 같다", () => {
    const busan = pin(129.0756, 35.1796);
    const pins = [...seongsuAndForest, busan];
    expect(clusterPins(pins, seoul, 15)).toHaveLength(2);
    expect(clusterPins(pins, korea, 15)).toHaveLength(3);
    // 둘 중 하나만 들어오는 범위에서도 묶음은 그대로다.
    const [group] = clusterPins(pins, korea, 8).filter((g) => g.posts.length === 2);
    expect(clusterPins(pins, [126, 37, 128, 38], 8)).toEqual([group]);
  });

  test("날짜 변경선을 넘는 범위에서 양쪽의 핀이 한 번씩 나온다", () => {
    const fiji = pin(178.4, -18.1);
    const samoa = pin(-171.8, -13.8);
    const both = [[fiji.id], [samoa.id]];
    expect(ids(clusterPins([fiji, samoa], [170, -30, 200, 0], 6))).toEqual(both);
    expect(ids(clusterPins([fiji, samoa], [-200, -30, -160, 0], 6))).toEqual(both);
    // 세계가 여러 번 보일 만큼 축소해도 한 번씩
    expect(ids(clusterPins([fiji, samoa], [-300, -85, 300, 85], 6))).toEqual(both);
  });

  test("날짜 변경선에 붙은 두 곳도 가까우면 한 핀", () => {
    const pins = [pin(179.99, -16.8), pin(-179.99, -16.8)];
    const [group, ...rest] = clusterPins(pins, world, 6);
    expect(rest).toEqual([]);
    expect(group!.posts).toHaveLength(2);
    expect(Math.abs(group!.lng)).toBeCloseTo(180, 5);
  });

  test("극지방의 글도 지도에 놓을 수 있는 자리에 있다", () => {
    const [group] = clusterPins([pin(0, -90)], [-180, -90, 180, 90], 2);
    expect(group!.lat).toBeCloseTo(-85.05, 1);
  });
});

describe("묶음이 나뉘는 확대", () => {
  test("처음으로 나뉘는 확대를 준다", () => {
    const [group] = clusterPins(seongsuAndForest, korea, 6);
    const zoom = dividingZoom(seongsuAndForest, group!, 6)!;
    expect(clusterPins(seongsuAndForest, korea, zoom - 1)).toHaveLength(1);
    expect(clusterPins(seongsuAndForest, korea, zoom)).toHaveLength(2);
  });

  test("같은 장소면 나눌 수 없다", () => {
    const [group] = clusterPins(same3, korea, 6);
    expect(dividingZoom(same3, group!, 6)).toBeNull();
  });

  test("몇 미터 떨어진 곳도 가장 크게 확대할 때까지 붙어 있으면 나눌 수 없다", () => {
    const pins = [pin(127.0374, 37.5444), pin(127.03741, 37.5444)];
    const [group] = clusterPins(pins, korea, 6);
    expect(dividingZoom(pins, group!, 6)).toBeNull();
  });
});

describe("새로 받은 글로 바꾸기", () => {
  const [group] = clusterPins(same3, korea, 10);

  test("고친 글은 새 내용으로, 지운 글은 빠진다", () => {
    const pins = [{ ...same3[1]!, title: "고친 제목" }, same3[2]!, pin(129, 35)];
    const fresh = refreshGroup(group!, pins)!;
    expect(fresh.posts.map((post) => [post.id, post.title])).toEqual([
      [same3[1]!.id, "고친 제목"],
      [same3[2]!.id, "함께 걸은 날"],
    ]);
  });

  test("장소를 옮긴 글만 남으면 그 자리로 간다", () => {
    const moved = { ...same3[0]!, place: { name: "부산", lat: 35, lng: 129 } };
    expect(refreshGroup(group!, [moved])).toMatchObject({ lat: 35, lng: 129 });
  });

  test("모두 지워졌으면 null", () => expect(refreshGroup(group!, [])).toBeNull());
});
