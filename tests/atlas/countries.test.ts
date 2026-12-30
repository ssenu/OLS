import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { COUNTRIES, countryOf } from "../../src/atlas/countries";
import { toMap } from "../../src/atlas/projection";
import kr from "../../src/atlas/kr.json";

test.each([
  ["서울", 37.566, 126.978],
  ["해운대", 35.1587, 129.1604],
  ["태종대", 35.052, 129.085],
  ["호미곶", 36.077, 129.567],
  ["독도", 37.24, 131.87],
  ["울릉도", 37.455, 130.86],
  ["마라도", 33.11, 126.27],
  ["백령도", 37.96, 124.7],
  ["가거도", 34.07, 125.12],
])("%s는 한국", (_, lat, lng) => expect(countryOf({ lat, lng })).toBe("kr"));

test.each([
  ["쓰시마 남쪽", 34.2, 129.29],
  ["쓰시마 북쪽", 34.7, 129.47],
  ["후쿠오카", 33.59, 130.4],
  ["기타큐슈", 33.88, 130.88],
  ["도쿄", 35.68, 139.7],
])("%s는 아직 지도가 없다", (_, lat, lng) => expect(countryOf({ lat, lng })).toBeNull());

test("자료: 이름 319개와 선 11가지, 130KB보다 작다", () => {
  expect(kr.names).toHaveLength(319);
  expect(Object.keys(kr.lines).sort()).toEqual(["big1", "big2", "coast0", "coast1", "coast2", "han2", "main2", "mid2", "prov0", "river1", "sub2"]);
  expect(readFileSync("src/atlas/kr.json").length).toBeLessThan(130 * 1024);
});

test("자료: 모든 이름과 선이 백령도에서 독도, 고성에서 마라도 사이이고, 서울은 제자리다", () => {
  const [x0, y0] = toMap({ lat: 38.75, lng: 124.5 });
  const [x1, y1] = toMap({ lat: 33, lng: 132 });
  const inside = (x: number, y: number) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
  for (const [name, x, y] of kr.names as [string, number, number, number][]) expect(inside(x, y), name).toBe(true);
  for (const [name, lines] of Object.entries(kr.lines as Record<string, number[][]>))
    for (const line of lines) {
      let [x, y] = [0, 0];
      for (let i = 0; i < line.length; i += 2) {
        [x, y] = [x + line[i]!, y + line[i + 1]!];
        if (!inside(x, y)) throw new Error(`${name}: ${x}, ${y}`);
      }
    }
  const [, x, y] = kr.names.find(([name]) => name === "서울") as [string, number, number, number];
  const seoul = toMap({ lat: 37.566, lng: 126.978 });
  expect(Math.hypot(x - seoul[0], y - seoul[1])).toBeLessThan(200); // 5km
});

test("지도 자료는 볼 때 받는다", async () => {
  expect((await COUNTRIES[0]!.load()).names).toHaveLength(319);
  expect(readFileSync("src/atlas/countries.ts", "utf8")).not.toMatch(/^import .*kr\.json/m);
});
