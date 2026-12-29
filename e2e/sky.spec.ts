import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { TIME_LABEL, WEATHER_LABEL } from "../src/lib/sky";
import { TIMES, WEATHERS, type TimeOfDay, type Weather } from "../src/lib/types";
import { openDb } from "../src/server/db";
import { login, mockBrowserServices, resetData } from "./helpers";

const dbFile = fileURLToPath(new URL("../.e2e-data/ols.db", import.meta.url));

test.beforeEach(async ({ page }) => {
  await mockBrowserServices(page);
  resetData();
});
// 다른 시험이 빈 첫 화면에서 시작하게 한다.
test.afterAll(() => resetData());

function firstBoardId(): string {
  const database = openDb(dbFile);
  try {
    return (database.prepare("SELECT id FROM boards ORDER BY position LIMIT 1").get() as { id: string }).id;
  } finally {
    database.close();
  }
}

/** 로그인하고, 글을 저장하는 함수를 준다. 같은 날짜라서 마지막에 저장한 글이 최신 글이다. */
async function writer(page: Page) {
  await login(page);
  const origin = new URL((await page.request.get("/api/health")).url()).origin;
  const boardId = firstBoardId();
  return async (weather: Weather | null, time: TimeOfDay, temp: number | null = 6, photoId: string | null = null) => {
    const data = {
      boardId,
      title: "함께 걸은 날",
      date: "2024-05-05",
      time,
      weather,
      temp,
      place: { name: "서울숲", lat: 37.5444, lng: 127.0374 },
      song: null,
      blocks: photoId === null ? [] : [{ id: "p1", type: "photo", photoId, caption: "" }],
      coverPhotoId: photoId,
    };
    const res = await page.request.post("/api/posts", { data, headers: { origin } });
    expect(res.status(), await res.text()).toBe(201);
  };
}

const scope = (page: Page) => page.locator(".ols-scope");

async function expectSky(page: Page, weather: Weather, time: TimeOfDay) {
  await expect(scope(page)).toHaveAttribute("data-w", weather);
  await expect(scope(page)).toHaveAttribute("data-t", time);
}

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

test("글이 없으면 맑은 낮", async ({ page }) => {
  await page.goto("/");
  await expectSky(page, "clear", "day");
  await expect(page.locator(".ols-chip")).toHaveCount(0);
});

test("15가지 하늘이 최신 글을 따른다", async ({ page }, info) => {
  const save = await writer(page);
  for (const weather of WEATHERS)
    for (const time of TIMES) {
      await save(weather, time);
      await page.goto("/");
      await expectSky(page, weather, time);
      await expect(page.locator(".ols-chip")).toHaveText(`${WEATHER_LABEL[weather]} 6° · ${TIME_LABEL[time]}`);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      await page.screenshot({ path: `test-results/sky/${info.project.name}-${weather}-${time}.png`, fullPage: true });
    }
});

test("기온이 없으면 빼고, 날씨를 안 골랐으면 알약이 없고 맑은 낮", async ({ page }) => {
  const save = await writer(page);
  await save("rain", "night", null);
  await page.goto("/");
  await expect(page.locator(".ols-chip")).toHaveText("비 · 밤");

  await save(null, "night", null);
  await page.goto("/");
  await expectSky(page, "clear", "day");
  await expect(page.locator(".ols-chip")).toHaveCount(0);
});

test("하늘은 읽어 주지 않고 누를 수 없으며, 화면을 채운다", async ({ page }) => {
  await page.goto("/");
  const sky = page.locator(".ols-sky");
  await expect(sky).toHaveAttribute("aria-hidden", "true");
  await expect(sky).toHaveCSS("pointer-events", "none");
  expect(await sky.boundingBox()).toEqual(await scope(page).boundingBox());
});

test("동작 줄이기에서는 아무것도 움직이지 않는다", async ({ page }) => {
  const save = await writer(page);
  await save("rain", "night");
  await page.goto("/");
  // 켜기 전에는 움직이는 것이 있어야 아래 확인에 뜻이 있다.
  expect(await skyStyles(page, "animationName")).toContain("ols-rain-near");

  await page.emulateMedia({ reducedMotion: "reduce" });
  expect([...new Set(await skyStyles(page, "animationName"))]).toEqual(["none"]);
});

test("탭이 가려지면 움직임을 멈추고, 돌아오면 다시 움직인다", async ({ page }) => {
  await page.goto("/");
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

test("대표 사진이 있으면 상자를 채우는 사진", async ({ page }) => {
  const save = await writer(page);
  const origin = new URL((await page.request.get("/api/health")).url()).origin;
  const buffer = await sharp({ create: { width: 90, height: 160, channels: 3, background: "#468" } }).jpeg().toBuffer();
  const uploaded = await page.request.post("/api/photos", {
    multipart: { file: { name: "cover.jpg", mimeType: "image/jpeg", buffer } },
    headers: { origin },
  });
  expect(uploaded.status(), await uploaded.text()).toBe(201);
  const { id } = (await uploaded.json()) as { id: string };

  await save("clear", "day", 6, id);
  await page.goto("/");
  const cover = page.locator("img.ols-cover");
  await expect(cover).toHaveAttribute("src", `/photos/${id}-view.webp`);
  await expect(cover).toHaveAttribute("alt", "");
  await expect(cover).toHaveAttribute("loading", "lazy");
  await expect(cover).toHaveCSS("object-fit", "cover");
  await expect.poll(() => cover.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  const box = (await cover.boundingBox())!;
  expect(box.width / box.height).toBeCloseTo(4 / 3, 1);
});

test("폰에서는 비와 눈이 한 겹", async ({ page }, info) => {
  const save = await writer(page);
  await save("snow", "night");
  await page.goto("/");
  const far = await page.locator(".ols-sky-snow").evaluate((element) => getComputedStyle(element, "::after").content);
  expect(far).toBe(info.project.name === "phone" ? "none" : '""');
});
