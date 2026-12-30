import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { WeatherMark } from "../../src/components/WeatherMark";
import { WEATHERS, type Weather } from "../../src/lib/types";

type Size = "small" | "big" | "pin";
const SIZES: Size[] = ["small", "big", "pin"];
const svg = (weather: Weather | null, size?: Size) => renderToStaticMarkup(createElement(WeatherMark, { weather, size }));
const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;

test("어떤 날씨인지 적혀 있고 읽어 주지는 않는다", () => {
  for (const size of SIZES) {
    for (const weather of WEATHERS) expect(svg(weather, size)).toContain(`<svg class="mark" data-weather="${weather}" viewBox="0 0 100 100" aria-hidden="true">`);
  }
});

test("눈은 여섯 갈래이고 하나는 똑바로 위", () => {
  for (const size of SIZES) {
    expect(count(svg("snow", size), /M50 50V0/g)).toBe(6);
    expect(count(svg("snow", size), /rotate\((60|120|180|240|300) 50 50\)/g)).toBe(5);
  }
});

test("흐림은 줄 4개, 크게는 7개, 핀은 5개", () => expect(SIZES.map((size) => count(svg("cloudy", size), /<rect/g))).toEqual([4, 7, 5]));

test("비는 24도 기운 줄", () => expect(svg("rain")).toContain("rotate(24 50 50)"));

test("날씨가 없으면 빈 동그라미", () => {
  for (const size of SIZES) {
    expect(svg(null, size)).toContain('data-weather="none"');
    expect(svg(null, size)).toContain('fill="none"');
  }
});

test("한 화면에 여럿이어도 오려내는 틀의 id가 겹치지 않는다", () => {
  const two = renderToStaticMarkup(createElement("p", null, createElement(WeatherMark, { weather: "cloudy" }), createElement(WeatherMark, { weather: "rain" })));
  const ids = [...two.matchAll(/<clipPath id="([^"]+)"/g)].map((match) => match[1]!);
  expect(new Set(ids).size).toBe(2);
  // 틀을 부르는 쪽도 제 틀을 부른다. url() 안에 쓸 수 없는 글자가 없다.
  for (const id of ids) {
    expect(id).toMatch(/^[\w-]+$/);
    expect(two).toContain(`clip-path="url(#${id})"`);
  }
});
