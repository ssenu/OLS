import { expect, test } from "vitest";
import { keyboardInset } from "../../src/editor/keyboard";

test("자판이 가린 높이", () => {
  expect(keyboardInset({ innerHeight: 740, height: 440, offsetTop: 0 })).toBe(300);
  expect(keyboardInset({ innerHeight: 740, height: 440, offsetTop: 60 })).toBe(240);
});

test("주소창이 접히는 만큼의 작은 차이는 자판이 아니다", () => {
  expect(keyboardInset({ innerHeight: 740, height: 684, offsetTop: 0 })).toBe(0);
  expect(keyboardInset({ innerHeight: 740, height: 660, offsetTop: 0 })).toBe(0);
  expect(keyboardInset({ innerHeight: 740, height: 760, offsetTop: 0 })).toBe(0);
});
