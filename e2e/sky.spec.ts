import { expect, test, type Page } from "@playwright/test";
import type { TimeOfDay, Weather } from "../src/lib/types";
import { mockBrowserServices, resetData, writer } from "./helpers";

test.beforeEach(async ({ page }) => {
  await mockBrowserServices(page);
  resetData();
});
// 다른 시험이 빈 첫 화면에서 시작하게 한다.
test.afterAll(() => resetData());

/** 로그인하고, 하늘만 다른 글을 저장하는 함수를 준다. 마지막에 저장한 글이 최신 글이다. */
async function skyWriter(page: Page) {
  const { savePost } = await writer(page);
  return (weather: Weather | null, time: TimeOfDay, temp: number | null = 6) => savePost({ weather, time, temp });
}

/** 글 화면의 날씨 알약 */
const chip = (page: Page) => page.locator(".post-shell .ols-chip").filter({ hasText: /· (낮|노을|밤)$/ });

/** 하늘의 모든 겹과 그 ::before, ::after의 값 */
function skyStyles(page: Page, property: "animationName" | "animationPlayState") {
  return page.evaluate(
    (name) =>
      [...document.querySelectorAll(".ols-sky *")].flatMap((element) =>
        [undefined, "::before", "::after"].map((pseudo) => getComputedStyle(element, pseudo)[name]),
      ),
    property,
  );
}

test("기온이 없으면 빼고, 날씨를 안 골랐으면 알약이 없다", async ({ page }) => {
  const save = await skyWriter(page);
  await page.goto(`/post/${await save("rain", "night", null)}`);
  await expect(chip(page)).toHaveText("비 · 밤");

  const id = await save(null, "night", null);
  await page.goto(`/post/${id}`);
  await expect(page.locator(".post-shell").getByRole("heading", { level: 1 })).toBeVisible();
  await expect(chip(page)).toHaveCount(0);
});

test("동작 줄이기에서는 아무것도 움직이지 않는다", async ({ page }) => {
  const save = await skyWriter(page);
  await page.goto(`/post/${await save("rain", "night")}`);
  // 켜기 전에는 움직이는 것이 있어야 아래 확인에 뜻이 있다.
  expect(await skyStyles(page, "animationName")).toContain("ols-rain-near");

  await page.emulateMedia({ reducedMotion: "reduce" });
  expect([...new Set(await skyStyles(page, "animationName"))]).toEqual(["none"]);
});

test("탭이 가려지면 움직임을 멈추고, 돌아오면 다시 움직인다", async ({ page }) => {
  const save = await skyWriter(page);
  await page.goto(`/post/${await save("rain", "night")}`);
  const setHidden = (hidden: boolean) =>
    page.evaluate((value) => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => value });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);

  // 화면이 살아나기 전에 보낸 신호는 놓치므로 다시 보낸다.
  await expect(async () => {
    await setHidden(true);
    expect([...new Set(await skyStyles(page, "animationPlayState"))]).toEqual(["paused"]);
  }).toPass();

  await setHidden(false);
  expect([...new Set(await skyStyles(page, "animationPlayState"))]).toEqual(["running"]);
});
