import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { chipOf, skyOf, skyVars, type SkyKey } from "../../src/lib/sky";
import { TIMES, WEATHERS } from "../../src/lib/types";

type Rgba = [r: number, g: number, b: number, a: number];

function parse(color: string): Rgba {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color)?.[1];
  if (hex) {
    const full = hex.length === 3 ? hex.replace(/./g, "$&$&") : hex;
    return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)).concat(1) as Rgba;
  }
  const parts = /^rgba?\(([^)]+)\)$/.exec(color)?.[1]!.split(",").map(Number);
  if (!parts) throw new Error(`색을 읽을 수 없어요: ${color}`);
  return [parts[0]!, parts[1]!, parts[2]!, parts[3] ?? 1];
}

/** 불투명한 바탕 위에 색을 얹는다. */
function over([r, g, b, a]: Rgba, base: Rgba): Rgba {
  return [r * a + base[0] * (1 - a), g * a + base[1] * (1 - a), b * a + base[2] * (1 - a), 1];
}

function luminance([r, g, b]: Rgba): number {
  const [x, y, z] = [r, g, b].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * x! + 0.7152 * y! + 0.0722 * z!;
}

function contrast(fg: Rgba, bg: Rgba): number {
  const [hi, lo] = [luminance(over(fg, bg)), luminance(bg)].sort((a, b) => b - a);
  return (hi! + 0.05) / (lo! + 0.05);
}

// sky.css가 겹을 그리는 순서. 겹의 세기는 sky.css가 opacity로 쓰는 바로 그 변수에서 읽으므로,
// 어떤 하늘에 어떤 겹이 보이는지가 화면과 시험에서 갈라지지 않는다.
const LAYERS = [
  ["--sun", "--sun-core"],
  ["--glow", "--glow-core"],
  ["--moon", "--moon-core"],
  ["--clouds", "--cl"],
  ["--fog", "--fog-color"],
] as const;

/** 하늘 세 색에, 그 하늘에 보이는 겹을 가장 진한 곳에서 모든 조합으로 얹은 바탕들. */
function worstBackgrounds(sky: SkyKey): Rgba[] {
  const vars = skyVars(sky);
  let backgrounds = (["--s1", "--s2", "--s3"] as const).map((name) => parse(vars[name]!));
  for (const [strength, color] of LAYERS) {
    const opacity = Number(vars[strength]);
    if (opacity === 0) continue;
    const [r, g, b, a] = parse(vars[color]!);
    // 구름은 타원과 구름끼리 겹쳐서 가장 진한 곳이 거의 불투명해진다.
    const layer: Rgba = [r, g, b, (color === "--cl" ? 1 : a) * opacity];
    backgrounds = backgrounds.flatMap((bg) => [bg, over(layer, bg)]);
  }
  return backgrounds;
}

/** [글자, 그 밑에 차례로 깔리는 유리] */
const PAIRS = [
  ["--card-fg", ["--card-bg"]],
  ["--card-sub", ["--card-bg"]],
  ["--card-fg", ["--card-bg", "--chip"]],
  // 글쓰기: 고른 조각의 흐린 글자와 조각 사이의 +, 고른 조각의 빈 사진 자리, 끼워 넣는 단추
  ["--card-sub", ["--card-bg", "--float"]],
  ["--card-fg", ["--card-bg", "--float", "--chip"]],
  ["--card-fg", ["--card-bg", "--float"]],
  ["--pfg", ["--glass"]],
  ["--psub", ["--glass"]],
] as const;

test("날씨를 안 고른 글과 글이 없을 때는 맑은 낮", () => {
  expect(skyOf({ weather: null, time: "night" })).toEqual({ weather: "clear", time: "day" });
  expect(skyOf(null)).toEqual({ weather: "clear", time: "day" });
  expect(skyOf({ weather: "rain", time: "night" })).toEqual({ weather: "rain", time: "night" });
});

for (const weather of WEATHERS)
  for (const time of TIMES)
    describe(`${weather}/${time}`, () => {
      const vars = skyVars({ weather, time });
      const backgrounds = worstBackgrounds({ weather, time });

      test.each(PAIRS)("%s 글자가 %s 위에서 읽힌다", (fg, glasses) => {
        const lowest = Math.min(
          ...backgrounds.map((sky) => contrast(parse(vars[fg]!), glasses.reduce((bg, glass) => over(parse(vars[glass]!), bg), sky))),
        );
        expect(lowest).toBeGreaterThanOrEqual(4.5);
      });

      // 목록의 칩은 그라데이션 위의 글자라서, 색 사이의 모든 자리를 본다.
      test("목록의 날씨 칩 글자가 읽힌다", () => {
        const { stops, text } = chipOf({ weather, time });
        expect(stops.length).toBeGreaterThanOrEqual(2);
        for (let i = 1; i < stops.length; i++)
          for (let step = 0; step <= 20; step++) {
            const [r, g, b] = parse(stops[i]!);
            const between = over([r, g, b, step / 20], parse(stops[i - 1]!));
            expect(contrast(parse(text), between)).toBeGreaterThanOrEqual(4.5);
          }
      });

      // 닫기 단추처럼 글 위에 떠 있는 유리는 밑으로 어떤 사진이 지나갈지 모른다.
      test("떠 있는 단추는 흰 사진과 검은 사진 위에서도 읽힌다", () => {
        for (const photo of ["#fff", "#000"]) {
          expect(contrast(parse(vars["--pfg"]!), over(parse(vars["--float"]!), parse(photo)))).toBeGreaterThanOrEqual(4.5);
        }
      });

      // 글쓰기의 단추 줄과 끌려오는 이름표는 본문의 사진 위를 지나간다.
      test("글쓰기의 단추는 흰 사진과 검은 사진 위에서도 읽힌다", () => {
        const [fg, float] = [parse(vars["--card-fg"]!), parse(vars["--float"]!)];
        for (const photo of ["#fff", "#000"]) {
          const bar = over(float, parse(photo));
          expect(contrast(fg, bar)).toBeGreaterThanOrEqual(4.5);
          expect(contrast(fg, over(float, bar))).toBeGreaterThanOrEqual(4.5);
        }
      });

      // 글 정보에서 고른 단추와 "검색" 같은 진한 단추는 글자색을 바탕으로 쓴다.
      test("글자색으로 칠한 단추의 글자가 읽힌다", () => {
        expect(contrast(parse(vars["--on-fg"]!), parse(vars["--card-fg"]!))).toBeGreaterThanOrEqual(4.5);
      });

      test("낮(비 제외)은 남색 글자, 비 / 노을 / 밤은 흰 글자", () => {
        const light = time === "day" && weather !== "rain";
        for (const fg of ["--card-fg", "--pfg"] as const) expect(luminance(parse(vars[fg]!)) < 0.5).toBe(light);
        expect(vars["--scheme"]).toBe(light ? "light" : "dark");
      });
    });

test("구름은 맑으면 없고, 구름 조금은 두 개만", () => {
  const rest = Object.fromEntries(WEATHERS.map((weather) => [weather, skyVars({ weather, time: "day" })["--clouds-rest"]]));
  expect(rest).toEqual({ clear: "none", partly: "none", cloudy: "block", rain: "block", snow: "block" });
});

test("sky.css는 변수만 본다. 바깥 하늘의 이름으로 고르면 그 안의 다른 하늘에 샌다", () => {
  const css = readFileSync(new URL("../../src/components/sky.css", import.meta.url), "utf8");
  expect(css).not.toMatch(/data-[wt]\b/);
});

test("sky.css에는 색 값이 없다", () => {
  const css = readFileSync(new URL("../../src/components/sky.css", import.meta.url), "utf8");
  expect(css.match(/#[0-9a-f]{3,8}\b|\b(rgb|hsl)a?\(|\b(white|black)\b(?!-)/gi)).toBeNull();
});

test("칩은 낮에는 날씨마다, 노을과 밤에는 때마다 색이 다르다", () => {
  const looks = new Set(WEATHERS.flatMap((weather) => TIMES.map((time) => chipOf({ weather, time }).stops.join())));
  expect(looks.size).toBe(7);
});
