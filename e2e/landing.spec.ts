import { fileURLToPath } from "node:url";
import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import type { PostInput } from "../src/lib/types";
import { openDb } from "../src/server/db";
import { mockBrowserServices, resetData, writer } from "./helpers";

let pageErrors: Error[];
test.beforeEach(async ({ page }) => {
  await mockBrowserServices(page);
  resetData();
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error));
});
test.afterEach(() => expect(pageErrors).toEqual([]));
test.afterAll(() => resetData());

const only = (project: "pc" | "phone") =>
  test.beforeEach(({}, info) => test.skip(info.project.name !== project, `${project}만`));

// ---------- 글 ----------

const SEONGSU = { name: "어니언 성수", lat: 37.5447, lng: 127.0586 };
const FOREST = { name: "서울숲", lat: 37.5444, lng: 127.0374 };
const BUSAN = { name: "해운대 해수욕장", lat: 35.1587, lng: 129.1604 };
const JEJU = { name: "협재 해수욕장", lat: 33.3941, lng: 126.2397 };

const cafe: Partial<PostInput> = { title: "성수동 카페 데이트", date: "2026-12-20", place: SEONGSU, weather: "clear", time: "day" };
const picnic: Partial<PostInput> = { title: "가을 소풍", date: "2026-10-11", place: FOREST, weather: "partly", time: "sunset" };
const sea: Partial<PostInput> = { title: "겨울 바다", date: "2026-01-17", place: BUSAN, weather: "snow", time: "night" };

const CAFE = "성수동 카페 데이트, 2026.12.20";
const PICNIC = "가을 소풍, 2026.10.11";
const SEA = "겨울 바다, 2026.01.17";
/** 부산까지 보일 만큼 축소하면 성수와 서울숲은 한 핀이다. */
const CAFE_AND_PICNIC = "어니언 성수 외 1곳, 글 2개";

// ---------- 화면 ----------

const behind = (page: Page) => page.locator(".post-behind");
const shell = (page: Page) => page.locator(".post-shell");
const map = (page: Page) => page.locator(".map");
const canvas = (page: Page) => page.locator(".maplibregl-canvas");
const pins = (page: Page) => page.locator(".map-pin");
const pin = (page: Page, name: string) => behind(page).getByRole("button", { name, exact: true });
const card = (page: Page) => page.locator(".map-card");
const sheet = (page: Page) => page.locator(".sheet");
const summary = (page: Page) => page.locator(".sheet-summary");
const handle = (page: Page) => sheet(page).getByRole("button", { name: "소개와 최근 기록", exact: true });
const titleBar = (page: Page) => behind(page).getByRole("button", { name: "OLS 소개와 최근 기록", exact: true });
const link = (box: Locator, name: string) => box.getByRole("link", { name, exact: true });
const FAILED = "지도를 불러오지 못했어요";

async function expectPost(page: Page, title: string) {
  await expect(shell(page).getByRole("heading", { level: 1 })).toHaveText(title);
}

/** 글이 보이고 몇십 ms 뒤에야 PostShell이 키를 듣는다. 그때 방문 기록에 남기는 표시를 기다렸다가 누른다. */
async function escapePost(page: Page) {
  await expect.poll(() => page.evaluate(() => "olsOpenedInApp" in (window.history.state ?? {}))).toBe(true);
  await page.keyboard.press("Escape");
}

async function closePost(page: Page) {
  await shell(page).getByRole("button", { name: "닫기" }).click();
  await expect(shell(page)).toBeHidden();
}

async function expectSky(page: Page, weather: string, time: string) {
  const sky = page.locator(".landing .ols-scope");
  await expect(sky).toHaveAttribute("data-w", weather);
  await expect(sky).toHaveAttribute("data-t", time);
}

type Box = { x: number; y: number; width: number; height: number };
const middle = (box: Box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

/** 움직임이 멎을 때까지 기다렸다가 자리를 준다. */
async function settled(target: Locator): Promise<Box> {
  let last = "";
  await expect
    .poll(async () => {
      const now = JSON.stringify(await target.boundingBox());
      const still = now === last && now !== "null";
      last = now;
      return still;
    })
    .toBe(true);
  return JSON.parse(last);
}

function expectInside(inner: Box, outer: Box) {
  expect(inner.x).toBeGreaterThanOrEqual(outer.x);
  expect(inner.y).toBeGreaterThanOrEqual(outer.y);
  expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width);
  expect(inner.y + inner.height).toBeLessThanOrEqual(outer.y + outer.height);
}

async function drag(page: Page, from: { x: number; y: number }, by: { x: number; y: number }, holdMs = 0) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + by.x / 2, from.y + by.y / 2, { steps: 5 });
  await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 5 });
  await page.waitForTimeout(holdMs);
  await page.mouse.up();
}

/** 핀이 없는 지도의 빈 자리 */
async function emptySpot(page: Page) {
  const box = (await map(page).boundingBox())!;
  return { x: box.x + 30, y: box.y + box.height * 0.4 };
}

const refresh = (page: Page) => page.evaluate(() => (window as unknown as { next: { router: { refresh(): void } } }).next.router.refresh());

/** 다른 화면에서 글을 고친 것처럼 만든다. 고치는 화면은 아직 없다. */
function editPost(id: string, change: { title?: string; weather?: string; place?: { name: string; lat: number; lng: number } }) {
  const database = openDb(fileURLToPath(new URL("../.e2e-data/ols.db", import.meta.url)));
  const { place, ...rest } = change;
  const values = Object.entries({ ...rest, ...(place && { place_name: place.name, lat: place.lat, lng: place.lng }) });
  try {
    const { changes } = database.prepare(`UPDATE posts SET ${values.map(([name]) => `${name} = ?`).join(", ")} WHERE id = ?`).run(...values.map(([, value]) => value), id);
    expect(changes).toBe(1);
  } finally {
    database.close();
  }
}

/** 타일 주소에서 지금 확대와 보이는 곳을 알 수 있는 지도 스타일 */
async function watchTiles(page: Page): Promise<string[]> {
  const asked: string[] = [];
  await page.route("https://tiles.openfreemap.org/styles/**", (route) =>
    route.fulfill({
      json: {
        version: 8,
        sources: { test: { type: "raster", tiles: ["https://tiles.openfreemap.org/test/{z}/{x}/{y}.png"], tileSize: 512 } },
        layers: [{ id: "test", type: "raster", source: "test" }],
      },
    }),
  );
  await page.route("https://tiles.openfreemap.org/test/**", (route) => {
    asked.push(/test\/(.+)\.png/.exec(route.request().url())![1]!);
    return route.fulfill({ status: 404 });
  });
  return asked;
}

function tileAt({ lng, lat }: { lng: number; lat: number }, zoom: number): string {
  const n = 2 ** zoom;
  const y = 0.5 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI);
  return `${zoom}/${Math.floor(((lng + 180) / 360) * n)}/${Math.floor(y * n)}`;
}

// ---------- 서버가 보내는 화면 ----------

test("서버가 보낸 화면에 이미 제목, 소개, 블로그 보기, 최근 기록 3개, 로그인, 출처가 있다", async ({ page, request }) => {
  const { savePost, dailyBoard } = await writer(page);
  await savePost({ ...sea, title: "네 번째로 최근 글" });
  await savePost(picnic);
  await savePost(cafe);
  await savePost({ boardId: dailyBoard, title: "집에서 본 영화", date: "2026-12-25", place: null });
  const html = await (await request.get("/")).text();
  for (const text of ["OLS", "Our Love Story", "함께 걸은 날들을", "블로그 보기", "집에서 본 영화", "성수동 카페 데이트", "가을 소풍", "로그인", "OpenStreetMap"]) {
    expect(html).toContain(text);
  }
  expect(html.slice(0, html.indexOf("<script"))).not.toContain("네 번째로 최근 글");
  expect(html).not.toContain("e2e-one");
});

test("자바스크립트 없이도 같은 모양이고, 읽히는 것은 한 번씩이다", async ({ browser, page, baseURL }, info) => {
  const { savePost } = await writer(page);
  await savePost(cafe);
  const { viewport, isMobile } = info.project.use;
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL, viewport: viewport!, isMobile: isMobile ?? false });
  try {
    const still = await context.newPage();
    await mockBrowserServices(still);
    await still.goto("/");
    await expect(still.getByRole("heading", { name: "OLS" })).toBeVisible();
    await expect(link(behind(still), "성수동 카페 데이트")).toHaveCount(1);
    await expect(link(behind(still), "성수동 카페 데이트")).toBeInViewport();
    const phone = info.project.name === "phone";
    await expect(link(behind(still), "블로그 보기")).toHaveCount(phone ? 0 : 1);
    await expect(link(behind(still), "로그인")).toHaveCount(phone ? 0 : 1);
    await expect(handle(still)).toHaveCount(phone ? 1 : 0);
    await expect(titleBar(still)).toHaveCount(phone ? 1 : 0);
  } finally {
    await context.close();
  }
});

test("화면을 채우고 스크롤되지 않으며, 긴 제목도 옆으로 넘치지 않는다", async ({ page }, info) => {
  const { savePost } = await writer(page);
  await savePost({ ...sea, title: "가나다라마바사아자차".repeat(10), place: { ...BUSAN, name: "W".repeat(100) } });
  await savePost({ ...cafe, title: "w".repeat(100), place: { ...SEONGSU, name: "긴 장소 이름 ".repeat(12) } });
  await page.goto("/");
  await expect(pins(page)).toHaveCount(2);
  const expectFits = async () => {
    const size = await page.evaluate(() => {
      const { scrollWidth, scrollHeight } = document.documentElement;
      const boxes = [...document.querySelectorAll(".landing :is(a, button, p, h1, h2, small, li, .map-credits)")].filter((el) => el.checkVisibility({ visibilityProperty: true }));
      const rects = boxes.map((el) => el.getBoundingClientRect());
      return {
        across: scrollWidth - window.innerWidth,
        down: scrollHeight - window.innerHeight,
        left: Math.min(...rects.map((r) => r.left)),
        right: Math.max(...rects.map((r) => r.right)) - window.innerWidth,
      };
    });
    expect(size.across).toBeLessThanOrEqual(0);
    expect(size.down).toBeLessThanOrEqual(0);
    expect(size.left).toBeGreaterThanOrEqual(0);
    expect(size.right).toBeLessThanOrEqual(0);
    // 스크립트나 초점도 화면을 밀어 올리지 못한다. 폰에서는 시트의 숨은 부분이 아래로 넘쳐 있다.
    const pushed = await page.locator(".landing").evaluate((el) => {
      el.scrollTop = 400;
      return el.scrollTop;
    });
    expect(pushed).toBe(0);
  };
  await expectFits();
  if (info.project.name === "phone") {
    await handle(page).click();
    await expect(link(sheet(page), "블로그 보기")).toBeVisible();
    await expectFits();
  }
});

// ---------- PC: 핀과 카드 ----------

test.describe("PC", () => {
  only("pc");

  test("PC: 올리면 카드, 누르면 글", async ({ page }) => {
    const { savePost } = await writer(page);
    await savePost(cafe);
    await savePost(sea);
    await page.goto("/");
    await expect(card(page)).toHaveCount(0);

    await pin(page, SEA).hover();
    await expect(link(card(page), "겨울 바다")).toBeVisible();
    await expect(card(page)).toContainText("2026.01.17 · 눈");
    await expect(card(page)).toContainText("해운대 해수욕장");
    const [pinBox, cardBox] = [await settled(pin(page, SEA)), await settled(card(page))];
    expect(cardBox.y + cardBox.height).toBeLessThanOrEqual(pinBox.y + pinBox.height / 2);

    await pin(page, CAFE).hover();
    await expect(link(card(page), "성수동 카페 데이트")).toBeVisible();
    await expect(card(page)).toHaveCount(1);

    await pin(page, CAFE).click();
    await expect(page).toHaveURL(/\/post\//);
    await expectPost(page, "성수동 카페 데이트");
  });

  test("핀에서 카드로 옮겨 가는 동안 카드가 남아 있고, 카드를 눌러도 글이 열린다", async ({ page }) => {
    const { savePost } = await writer(page);
    await savePost(cafe);
    await savePost(sea);
    await page.clock.install(); // 사라질 카드라면 시계를 넘기는 순간 사라진다.
    await page.goto("/");
    await pin(page, SEA).hover();
    const from = middle(await settled(pin(page, SEA)));
    const to = middle(await settled(card(page)));
    // 핀과 카드 사이의 빈틈에서 잠깐 머물러도 사라지지 않는다.
    await page.mouse.move(from.x, from.y - 25);
    await page.clock.fastForward(1000);
    await page.mouse.move(to.x, to.y, { steps: 12 });
    await page.clock.fastForward(1000);
    await expect(card(page)).toBeVisible();
    await page.mouse.click(to.x, to.y);
    await expectPost(page, "겨울 바다");
  });

  test("핀과 카드에서 벗어나면 카드가 사라진다", async ({ page }) => {
    const { savePost } = await writer(page);
    await savePost(cafe);
    await page.goto("/");
    await pin(page, CAFE).hover();
    await expect(card(page)).toBeVisible();
    const spot = await emptySpot(page);
    await page.mouse.move(spot.x, spot.y);
    await expect(card(page)).toHaveCount(0);

    // 글을 열었다 닫아도 카드가 남지 않는다.
    await pin(page, CAFE).hover();
    await pin(page, CAFE).click();
    await expectPost(page, "성수동 카페 데이트");
    await closePost(page);
    await expect(card(page)).toHaveCount(0);
  });

  test("숫자 핀을 누르면 확대하고, 더 못 나누면 글 목록", async ({ page }) => {
    const { savePost } = await writer(page);
    await savePost(sea);
    await savePost(picnic);
    await savePost(cafe);
    await page.goto("/");
    await expect(pins(page)).toHaveCount(2);
    const group = pin(page, CAFE_AND_PICNIC);
    await expect(group.locator(".map-pin-count")).toHaveText("2");
    // 나눌 수 있는 묶음은 올려도 카드가 없다.
    await group.hover();
    await group.click();
    await expect(pin(page, CAFE)).toBeVisible();
    await expect(pin(page, PICNIC)).toBeVisible();
    await expect(page).toHaveURL("/");

    // 휠을 돌리자마자 눌러도 나뉠 때까지 확대한다.
    await page.reload();
    await group.hover();
    // MapLibre는 휠이 한 칸 돌면 트랙패드인지 보려고 40ms 기다렸다가 확대한다. 연 지 0.4초가 안 된 화면에서만 기다리지
    // 않아서, 그때 돌리면 이 시험은 늘 통과한다. 그래서 0.5초 뒤에 돌리고, 확대가 시작된 뒤에 누른다.
    await page.waitForTimeout(500);
    await page.mouse.wheel(0, -40);
    await page.waitForTimeout(100);
    await page.mouse.down();
    await page.mouse.up();
    await expect(pin(page, CAFE)).toBeVisible();
    await expect(pin(page, PICNIC)).toBeVisible();

    await savePost({ ...cafe, title: "성수에서 또 하루", date: "2026-12-24" });
    await savePost({ ...cafe, title: "성수에서 셋째 날", date: "2026-12-26" });
    await refresh(page);
    const place = pin(page, "어니언 성수, 글 3개");
    await place.click();
    await expect(card(page)).toContainText("글 3개");
    await expect(card(page).getByRole("link")).toHaveText(["성수에서 셋째 날", "성수에서 또 하루", "성수동 카페 데이트"]);
    await link(card(page), "성수에서 또 하루").click();
    await expectPost(page, "성수에서 또 하루");
    // 닫으면 보던 목록 카드가 그대로 있고 눌렀던 글로 돌아온다.
    await escapePost(page);
    await expect(shell(page)).toBeHidden();
    await expect(link(card(page), "성수에서 또 하루")).toBeFocused();
  });

  test("나눌 수 없는 묶음은 올리면 목록이 보이고, 눌러서 연 목록은 남아 있다", async ({ page }) => {
    const { savePost } = await writer(page);
    await savePost(sea);
    for (let n = 1; n <= 12; n++) await savePost({ ...cafe, title: `성수 ${n}번째`, date: `2026-11-${String(n).padStart(2, "0")}` });
    await page.clock.install(); // 사라질 카드라면 시계를 넘기는 순간 사라진다.
    await page.goto("/");
    const place = pin(page, "어니언 성수, 글 12개");
    const spot = await emptySpot(page);
    const away = () => page.mouse.move(spot.x, spot.y);

    await place.hover();
    await expect(card(page).getByRole("link")).toHaveCount(12);
    // 목록이 길면 카드 안에서 스크롤되고, 지도는 그대로다.
    expectInside(await settled(card(page)), (await map(page).boundingBox())!);
    const before = await settled(place);
    const over = middle(await settled(card(page)));
    await page.mouse.move(over.x, over.y);
    await page.mouse.wheel(0, 2000);
    await expect(link(card(page), "성수 1번째")).toBeInViewport();
    expect(await settled(place)).toEqual(before);
    await away();
    await expect(card(page)).toHaveCount(0);

    await place.click();
    await away();
    await page.clock.fastForward(1000);
    await expect(card(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(card(page)).toHaveCount(0);

    await place.click();
    await away();
    await page.mouse.click(spot.x, spot.y);
    await expect(card(page)).toHaveCount(0);

    await place.click();
    await pin(page, SEA).hover();
    await expect(card(page).getByRole("link")).toHaveText(["겨울 바다"]);
  });

  test("목록 카드의 글 하나가 지워져도, 누른 카드는 남고 올린 카드는 떠나면 사라진다", async ({ page }) => {
    const { savePost } = await writer(page);
    const ids: string[] = [];
    for (const title of ["하나", "둘", "셋", "넷"]) ids.push(await savePost({ ...cafe, title }));
    await savePost(sea);
    const origin = new URL((await page.request.get("/api/health")).url()).origin;
    const remove = async (id: string) => {
      expect((await page.request.delete(`/api/posts/${id}`, { headers: { origin } })).status()).toBe(204);
      await refresh(page);
    };
    await page.clock.install(); // 사라질 카드라면 시계를 넘기는 순간 사라진다.
    await page.goto("/");
    const spot = await emptySpot(page);
    const away = () => page.mouse.move(spot.x, spot.y);

    await pin(page, "어니언 성수, 글 4개").hover();
    await expect(card(page).getByRole("link")).toHaveCount(4);
    await remove(ids[3]!);
    await expect(card(page).getByRole("link")).toHaveText(["셋", "둘", "하나"]);
    const place = pin(page, "어니언 성수, 글 3개");
    await place.hover();
    await away();
    await expect(card(page)).toHaveCount(0);

    await place.click();
    await away();
    await remove(ids[2]!);
    await expect(card(page).getByRole("link")).toHaveText(["둘", "하나"]);
    await pin(page, "어니언 성수, 글 2개").hover();
    await away();
    await page.clock.fastForward(1000);
    await expect(card(page).getByRole("link")).toHaveText(["둘", "하나"]);
    await page.keyboard.press("Escape");
    await expect(card(page)).toHaveCount(0);
  });

  test("왼쪽 하늘은 떠 있는 카드의 날씨, 없으면 최근 글", async ({ page }) => {
    const { savePost, dailyBoard } = await writer(page);
    await savePost(sea);
    await savePost(cafe);
    await savePost({ boardId: dailyBoard, title: "비 오는 저녁", date: "2026-12-28", place: null, weather: "rain", time: "sunset" });
    await page.goto("/");
    const note = page.locator(".landing-now");
    await expectSky(page, "rain", "sunset");
    await expect(note).toHaveText("비 · 최근 글의 날씨");
    await pin(page, SEA).hover();
    await expectSky(page, "snow", "night");
    await expect(note).toHaveText("눈 · 지금 보는 글의 날씨");
    const spot = await emptySpot(page);
    await page.mouse.move(spot.x, spot.y);
    await expectSky(page, "rain", "sunset");
    await expect(note).toHaveText("비 · 최근 글의 날씨");
    // 하늘이 바뀌어도 지도는 하늘 밖에 있어서 다시 그려지지 않는다.
    await expect(page.locator(".ols-scope .map")).toHaveCount(0);

    // 날씨를 안 고른 글에는 날씨 말이 없다.
    await savePost({ ...cafe, title: "날씨 없는 글", date: "2026-12-28", weather: null });
    await page.goto("/");
    await expectSky(page, "clear", "day");
    await expect(note).toHaveCount(0);
  });

  test("키보드로 핀을 고르고 Enter로 연다", async ({ page }) => {
    const { savePost } = await writer(page);
    await savePost(sea);
    await savePost(cafe);
    await page.goto("/");
    await expect(pins(page)).toHaveCount(2);
    for (let n = 0; n < 40 && !(await pin(page, SEA).evaluate((el) => el === document.activeElement)); n++) await page.keyboard.press("Tab");
    await expect(pin(page, SEA)).toBeFocused();
    await expect(link(card(page), "겨울 바다")).toBeVisible();
    await page.keyboard.press("Enter");
    await expectPost(page, "겨울 바다");
    await escapePost(page);
    await expect(shell(page)).toBeHidden();
    await expect(pin(page, SEA)).toBeFocused();
    // 초점이 떠나면 카드도 사라진다.
    await canvas(page).focus();
    await expect(card(page)).toHaveCount(0);
  });

  test("키보드로 묶음을 나누면 나뉜 핀으로, 목록을 열면 첫 글로 초점이 간다", async ({ page }) => {
    const { savePost } = await writer(page);
    await savePost(sea);
    await savePost(picnic);
    await savePost(cafe);
    await savePost({ ...sea, title: "바다에서 또 하루", date: "2026-01-18" });
    await page.goto("/");
    await pin(page, CAFE_AND_PICNIC).focus();
    await page.keyboard.press("Enter");
    await expect(pin(page, CAFE)).toBeFocused();

    await page.reload();
    const place = pin(page, "해운대 해수욕장, 글 2개");
    await place.focus();
    await page.keyboard.press("Enter");
    await expect(link(card(page), "바다에서 또 하루")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(link(card(page), "겨울 바다")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(card(page)).toHaveCount(0);
    await expect(place).toBeFocused();
  });

  test("가장자리의 핀도 카드가 지도 안에 모두 보인다", async ({ page }) => {
    const { savePost } = await writer(page);
    await savePost(cafe);
    await page.goto("/");
    await settled(pin(page, CAFE));
    const outer = (await map(page).boundingBox())!;
    for (const [x, y] of [[24, 24], [outer.width - 24, 24], [24, outer.height - 40], [outer.width - 80, outer.height - 24], [24, outer.height / 2]] as const) {
      const now = middle(await settled(pin(page, CAFE)));
      const start = await emptySpot(page);
      const goal = { x: outer.x + x - now.x, y: outer.y + y - now.y };
      const free = { x: goal.x < 0 ? outer.x + outer.width - 60 : start.x, y: goal.y < 0 ? outer.y + outer.height - 90 : outer.y + 40 };
      // 멈췄다가 놓아야 지도가 관성으로 더 가지 않는다.
      await drag(page, free, goal, 200);
      await settled(pin(page, CAFE));
      await pin(page, CAFE).hover();
      expectInside(await settled(card(page)), outer);
      await page.mouse.move(outer.x + outer.width / 2, outer.y + (y < outer.height / 2 ? outer.height - 60 : 60));
      await expect(card(page)).toHaveCount(0);
    }
  });

  test("핀을 잡고 지도를 끌어도 글이 열리지 않는다", async ({ page }) => {
    const { savePost } = await writer(page);
    await savePost(cafe);
    await page.goto("/");
    const before = await settled(pin(page, CAFE));
    await drag(page, middle(before), { x: -120, y: 60 });
    const after = await settled(pin(page, CAFE));
    expect(after.x).toBeLessThan(before.x - 80);
    await expect(page).toHaveURL("/");
  });

  test("한국어 확대, 축소 단추가 있고, 지도는 돌아가지 않는다", async ({ page }) => {
    const { savePost } = await writer(page);
    await savePost(cafe);
    await savePost(picnic);
    await page.goto("/");
    await expect(pins(page)).toHaveCount(2);
    const gap = async () => {
      const [a, b] = [middle(await settled(pin(page, CAFE))), middle(await settled(pin(page, PICNIC)))];
      return { x: Math.round(a.x - b.x), y: Math.round(a.y - b.y) };
    };
    const before = await gap();
    const start = await settled(pin(page, CAFE));

    // 키보드와 오른쪽 단추로 돌리려 해도 그대로다. 뒤이은 화살표로 앞의 입력이 지나간 것을 안다.
    await canvas(page).focus();
    for (const key of ["Shift+ArrowRight", "Shift+ArrowUp", "ArrowRight"]) await page.keyboard.press(key);
    await expect.poll(async () => Math.round((await pin(page, CAFE).boundingBox())!.x - start.x)).toBe(-100);
    const spot = await emptySpot(page);
    await page.mouse.move(spot.x, spot.y);
    await page.mouse.down({ button: "right" });
    await page.mouse.move(spot.x + 150, spot.y + 50, { steps: 5 });
    await page.mouse.up({ button: "right" });
    expect(await gap()).toEqual(before);

    await map(page).getByRole("button", { name: "축소", exact: true }).click();
    await expect.poll(async () => Math.abs((await gap()).x - before.x / 2)).toBeLessThanOrEqual(1);
    await map(page).getByRole("button", { name: "확대", exact: true }).click();
    await expect.poll(async () => Math.abs((await gap()).x - before.x)).toBeLessThanOrEqual(1);
  });

  test("창이 낮으면 왼쪽 안에서 스크롤된다", async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 380 });
    const { savePost } = await writer(page);
    for (const post of [sea, picnic, cafe]) await savePost(post);
    await page.context().clearCookies();
    await page.goto("/");
    const login = link(behind(page), "로그인");
    await expect(login).not.toBeInViewport();
    await page.mouse.move(100, 200);
    await page.mouse.wheel(0, 2000);
    await expect(login).toBeInViewport();
    expect(await page.evaluate(() => [window.scrollY, document.documentElement.scrollHeight - window.innerHeight])).toEqual([0, 0]);
  });
});

test.describe("넓은 터치 화면", () => {
  only("pc");
  test.use({ hasTouch: true, viewport: { width: 1180, height: 820 } });

  test("처음 누르면 카드, 카드나 핀을 또 누르면 글", async ({ page }) => {
    const { savePost } = await writer(page);
    await savePost(cafe);
    await savePost(sea);
    await page.goto("/");
    await pin(page, SEA).tap();
    await expect(link(card(page), "겨울 바다")).toBeVisible();
    await expect(page).toHaveURL("/");
    await link(card(page), "겨울 바다").tap();
    await expectPost(page, "겨울 바다");
    await closePost(page);

    await pin(page, CAFE).tap();
    await expect(link(card(page), "성수동 카페 데이트")).toBeVisible();
    await expect(page).toHaveURL("/");
    await pin(page, CAFE).tap();
    await expectPost(page, "성수동 카페 데이트");
    await closePost(page);

    const spot = await emptySpot(page);
    await page.touchscreen.tap(spot.x, spot.y);
    await expect(card(page)).toHaveCount(0);
  });
});

// ---------- 폰: 시트 ----------

test.describe("폰", () => {
  only("phone");

  test("폰: 누르면 시트에 카드, 카드를 누르면 글", async ({ page }) => {
    const { savePost } = await writer(page);
    await savePost(sea);
    await savePost(cafe);
    await page.goto("/");
    // 고르기 전에는 최근 글
    await expect(link(summary(page), "성수동 카페 데이트")).toBeVisible();
    await expectSky(page, "clear", "day");
    await pin(page, SEA).tap();
    await expect(link(summary(page), "겨울 바다")).toBeVisible();
    await expect(summary(page)).toContainText("2026.01.17 · 해운대 해수욕장눈");
    await expect(summary(page).getByRole("link")).toHaveCount(1);
    await expectSky(page, "snow", "night");
    await expect(page).toHaveURL("/");
    // 지도 위에는 카드가 없다.
    await expect(card(page)).toBeHidden();

    await link(summary(page), "겨울 바다").tap();
    await expectPost(page, "겨울 바다");
    await closePost(page);
    await expect(link(summary(page), "겨울 바다")).toBeVisible();
    const spot = await emptySpot(page);
    await page.touchscreen.tap(spot.x, spot.y);
    await expect(link(summary(page), "성수동 카페 데이트")).toBeVisible();
  });

  test("숫자 핀을 누르면 확대하고, 더 못 나누면 시트에 글 목록", async ({ page }) => {
    const { savePost } = await writer(page);
    await savePost(sea);
    await savePost(picnic);
    for (let n = 1; n <= 6; n++) await savePost({ ...cafe, title: `성수 ${n}번째`, date: `2026-12-0${n}` });
    await page.goto("/");
    await pin(page, "어니언 성수 외 1곳, 글 7개").tap();
    await expect(pin(page, PICNIC)).toBeInViewport();
    await pin(page, "어니언 성수, 글 6개").tap();
    await expect(summary(page).getByRole("link")).toHaveCount(6);
    await expect(summary(page)).toContainText("어니언 성수 글 6개");
    // 목록은 시트 안에서 스크롤되고, 지도의 출처를 가리지 않는다.
    await expect(link(summary(page), "성수 1번째")).not.toBeInViewport();
    await link(summary(page), "성수 1번째").scrollIntoViewIfNeeded();
    await expect(link(summary(page), "성수 1번째")).toBeInViewport();
    const credits = await settled(page.locator(".sheet .map-credits"));
    expect(credits.y + credits.height).toBeLessThanOrEqual((await settled(summary(page))).y);
    await link(summary(page), "성수 1번째").tap();
    await expectPost(page, "성수 1번째");
  });

  test("시트가 열려 있어도, 핀을 누르면 시트가 닫히고 카드가 보인다", async ({ page }) => {
    const { savePost } = await writer(page);
    await savePost({ ...cafe, date: "2026-01-02" });
    await savePost({ ...picnic, date: "2026-01-01" });
    await savePost(sea);
    await savePost({ ...picnic, title: "안목해변", place: { name: "안목해변", lat: 37.7714, lng: 128.9477 } });
    await page.goto("/");
    const closed = await settled(sheet(page));
    await handle(page).tap();
    await expect(link(sheet(page), "블로그 보기")).toBeVisible();
    await settled(sheet(page));
    await pin(page, "안목해변, 2026.10.11").tap();
    await expect(handle(page)).toHaveAttribute("aria-expanded", "false");
    await expect(link(summary(page), "안목해변")).toBeInViewport();
    await link(summary(page), "안목해변").tap();
    await expectPost(page, "안목해변");
    await closePost(page);

    // 확대할 핀도, 나뉜 핀이 시트 뒤에 숨지 않게 한다.
    await handle(page).tap();
    await settled(sheet(page));
    await pin(page, CAFE_AND_PICNIC).tap();
    await expect(handle(page)).toHaveAttribute("aria-expanded", "false");
    await expect(pins(page)).toHaveCount(2);
    await expect.poll(async () => (await sheet(page).boundingBox())!.y).toBe(closed.y);
    for (const one of await pins(page).all()) {
      const box = await settled(one);
      expect(box.y + box.height).toBeLessThan(closed.y);
    }
  });

  test("카드를 누르다 손가락이 조금 움직여도 글이 열리고, 짧게 튕긴 것으로는 시트가 열리지 않는다", async ({ page }) => {
    const { savePost } = await writer(page);
    await savePost(cafe);
    await page.goto("/");
    const closed = await settled(sheet(page));
    const on = middle((await summary(page).boundingBox())!);
    await drag(page, on, { x: 0, y: -16 });
    await expect(handle(page)).toHaveAttribute("aria-expanded", "false");
    expect(await settled(sheet(page))).toEqual(closed);
    await expect(page).toHaveURL("/");
    await drag(page, on, { x: 0, y: -8 });
    await expectPost(page, "성수동 카페 데이트");
    await closePost(page);
    await expect(handle(page)).toHaveAttribute("aria-expanded", "false");
  });

  const pull = async (page: Page, by: number) => drag(page, middle(await settled(handle(page))), { x: 0, y: by });
  const ways: [string, (page: Page) => Promise<void>, (page: Page) => Promise<void>][] = [
    ["끌기", (page) => pull(page, -260), (page) => pull(page, 260)],
    ["단추", (page) => handle(page).tap(), (page) => handle(page).tap()],
    ["제목 바", (page) => titleBar(page).tap(), (page) => titleBar(page).tap()],
    ["Escape", (page) => handle(page).press("Enter"), (page) => page.keyboard.press("Escape")],
  ];
  for (const [way, open, close] of ways)
    test(`폰: 시트를 올리거나 제목 바를 누르면 소개, 블로그 보기, 최근 기록, 로그인 (${way})`, async ({ page }) => {
      const { savePost } = await writer(page);
      for (const post of [{ ...sea, title: "넷째 글", date: "2025-01-01" }, sea, picnic, cafe]) await savePost(post);
      await page.context().clearCookies();
      await page.goto("/");
      const inside = [
        page.getByText("함께 걸은 날들을"),
        link(sheet(page), "블로그 보기"),
        link(sheet(page), "가을 소풍"),
        link(sheet(page), "겨울 바다"),
        link(sheet(page), "로그인"),
        link(sheet(page), "Open-Meteo"),
      ];
      for (const item of inside) await expect(item).toBeHidden();
      // 닫힌 시트의 안쪽은 키보드로도 갈 수 없다.
      await expect(link(sheet(page), "블로그 보기")).toHaveCount(0);
      await expect(handle(page)).toHaveAttribute("aria-expanded", "false");
      await settled(sheet(page));

      await open(page);
      await expect(handle(page)).toHaveAttribute("aria-expanded", "true");
      await expect(titleBar(page)).toHaveAttribute("aria-expanded", "true");
      for (const item of inside) await expect(item).toBeInViewport();
      await expect(link(sheet(page), "넷째 글")).toHaveCount(0);
      await expect(link(sheet(page), "성수동 카페 데이트")).toHaveCount(1);
      // 열려도 제목 바와 지도의 출처를 덮지 않는다.
      const bar = await settled(titleBar(page));
      const credits = await settled(page.locator(".sheet .map-credits"));
      expect(bar.y + bar.height).toBeLessThanOrEqual(credits.y);

      await close(page);
      await expect(handle(page)).toHaveAttribute("aria-expanded", "false");
      await expect(link(sheet(page), "블로그 보기")).toHaveCount(0);
      await expect(link(summary(page), "성수동 카페 데이트")).toBeInViewport();
    });

  test("조금 끌다 놓으면 제자리로, 카드를 잡고 끌면 글이 아니라 시트가 열린다", async ({ page }) => {
    const { savePost } = await writer(page);
    await savePost(cafe);
    await page.goto("/");
    const closed = await settled(sheet(page));
    const on = middle((await summary(page).boundingBox())!);
    // 빠르게 밀었어도 멈췄다가 놓으면 튕긴 것이 아니다.
    await drag(page, on, { x: 0, y: -20 }, 200);
    expect(await settled(sheet(page))).toEqual(closed);
    await expect(handle(page)).toHaveAttribute("aria-expanded", "false");
    await drag(page, on, { x: 0, y: -200 });
    await expect(handle(page)).toHaveAttribute("aria-expanded", "true");
    await expect(page).toHaveURL("/");
  });

  test("시트에서 연 글을 닫으면 시트가 열린 채로 있고, Escape는 글만 닫는다", async ({ page }) => {
    const { savePost } = await writer(page);
    await savePost(sea);
    await savePost(cafe);
    await page.goto("/");
    await handle(page).tap();
    await link(sheet(page), "겨울 바다").tap();
    await expectPost(page, "겨울 바다");
    await escapePost(page);
    await expect(shell(page)).toBeHidden();
    await expect(handle(page)).toHaveAttribute("aria-expanded", "true");
    await expect(link(sheet(page), "블로그 보기")).toBeInViewport();
  });

  test("열린 시트는 고른 핀까지 덮는다", async ({ page }) => {
    const { savePost, dailyBoard } = await writer(page);
    await savePost(cafe);
    // 핀은 하나인 채로, 시트가 핀의 자리까지 올라오게 한다.
    for (const title of ["일상 하나", "일상 둘"]) await savePost({ title, boardId: dailyBoard });
    await page.goto("/");
    await pin(page, CAFE).tap();
    await expect(pin(page, CAFE)).toHaveAttribute("data-active");
    const spot = middle(await settled(pin(page, CAFE)));
    await handle(page).tap();
    expect((await settled(sheet(page))).y).toBeLessThan(spot.y);
    expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)!.closest(".sheet") !== null, spot)).toBe(true);
  });

  test("동작 줄이기에서는 시트가 바로 바뀐다", async ({ page }) => {
    await page.goto("/");
    expect(await sheet(page).evaluate((el) => getComputedStyle(el).transitionDuration)).not.toBe("0s");
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(await sheet(page).evaluate((el) => getComputedStyle(el).transitionDuration)).toBe("0s");
  });

  test("폰에는 확대, 축소 단추가 없고, 출처는 시트에 가리지 않는다", async ({ page }) => {
    const { savePost } = await writer(page);
    await savePost(cafe);
    await page.goto("/");
    await expect(pin(page, CAFE)).toBeVisible();
    await expect(page.getByRole("button", { name: /확대|축소/ })).toHaveCount(0);
    const credits = page.locator(".map-credits").filter({ visible: true });
    await expect(credits).toHaveCount(1);
    await expect(credits).toBeInViewport();
    await expect(credits).toContainText("OpenFreeMap © OpenMapTiles Data from OpenStreetMap");
    const box = await settled(credits);
    expect(box.y + box.height).toBeLessThanOrEqual((await settled(handle(page))).y);
  });

  test("서울, 파리, 뉴욕의 핀이 제목 바와 시트 사이에 모두 보인다", async ({ page }) => {
    const { savePost } = await writer(page);
    await savePost(cafe);
    await savePost({ ...cafe, title: "파리", place: { name: "에펠탑", lat: 48.8584, lng: 2.2945 } });
    await savePost({ ...cafe, title: "뉴욕", place: { name: "센트럴 파크", lat: 40.7829, lng: -73.9654 } });
    await page.goto("/");
    await expect(pins(page)).toHaveCount(3);
    const [bar, top] = [await settled(titleBar(page)), await settled(sheet(page))];
    for (const name of [CAFE, "파리, 2026.12.20", "뉴욕, 2026.12.20"]) {
      const box = await settled(pin(page, name));
      expectInside(box, { x: 0, y: bar.y + bar.height, width: 360, height: top.y - bar.y - bar.height });
    }
  });
});

test.describe("폰 크기의 터치 화면 (Chromium)", () => {
  only("pc");
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 360, height: 664 } });

  /** 손가락 하나로 민다. */
  async function swipe(page: Page, from: { x: number; y: number }, by: number) {
    const touch = await page.context().newCDPSession(page);
    const send = (type: "touchStart" | "touchMove" | "touchEnd", y?: number) =>
      touch.send("Input.dispatchTouchEvent", { type, touchPoints: y === undefined ? [] : [{ x: from.x, y }] });
    await send("touchStart", from.y);
    for (let step = 1; step <= 10; step++) await send("touchMove", from.y + (by * step) / 10);
    await send("touchEnd");
  }

  test("손가락으로 카드를 밀어 올리고, 안쪽을 쓸어내려 닫는다. 내용이 길면 먼저 스크롤된다", async ({ page }) => {
    const { savePost } = await writer(page);
    for (const post of [sea, picnic, cafe]) await savePost(post);
    await page.setViewportSize({ width: 360, height: 420 });
    await page.goto("/");
    await settled(sheet(page));
    await swipe(page, middle((await summary(page).boundingBox())!), -220);
    await expect(handle(page)).toHaveAttribute("aria-expanded", "true");
    await expect(page).toHaveURL("/");
    await settled(sheet(page));

    const body = page.locator(".sheet-body");
    const inside = middle((await body.boundingBox())!);
    const scrolled = () => body.evaluate((el) => el.scrollTop);
    await swipe(page, { x: inside.x, y: inside.y + 60 }, -150);
    await expect.poll(scrolled).toBeGreaterThan(20);
    await expect(handle(page)).toHaveAttribute("aria-expanded", "true");
    await settled(page.locator(".landing-intro")); // 튕긴 스크롤이 멎을 때까지
    await body.evaluate((el) => (el.scrollTop = 0));
    await swipe(page, inside, 170);
    await expect(handle(page)).toHaveAttribute("aria-expanded", "false");
    await expect(page).toHaveURL("/");
  });

  test("손가락으로 시트를 연 뒤에 키보드로 손잡이를 눌러도 닫힌다", async ({ page }) => {
    const { savePost } = await writer(page);
    await savePost(cafe);
    await page.goto("/");
    await swipe(page, middle(await settled(handle(page))), -220);
    await expect(handle(page)).toHaveAttribute("aria-expanded", "true");
    await handle(page).press("Enter");
    await expect(handle(page)).toHaveAttribute("aria-expanded", "false");
  });

  test("시트를 끄는 동안 다른 손가락이 닿아도 시트는 처음 손가락만 따라간다", async ({ page }) => {
    const { savePost } = await writer(page);
    for (const post of [sea, picnic, cafe]) await savePost(post);
    await page.goto("/");
    const from = middle(await settled(handle(page)));
    const touch = await page.context().newCDPSession(page);
    const send = (type: "touchStart" | "touchMove" | "touchEnd", ...ys: number[]) =>
      touch.send("Input.dispatchTouchEvent", { type, touchPoints: ys.map((y, id) => ({ x: from.x + id * 60, y, id })) });
    const closed = (await sheet(page).boundingBox())!.y;
    const raised = async () => Math.round(closed - (await sheet(page).boundingBox())!.y);
    await send("touchStart", from.y);
    for (const moved of [20, 40, 60]) await send("touchMove", from.y - moved);
    await expect.poll(raised).toBe(60);

    await send("touchStart", from.y - 60, from.y + 40);
    for (const moved of [20, 40]) await send("touchMove", from.y - 60, from.y + 40 - moved);
    expect(await raised()).toBe(60);
    // 둘째 손가락만 뗀다.
    await send("touchMove", from.y - 60);
    expect(await raised()).toBe(60);
    await send("touchMove", from.y - 200);
    await expect.poll(raised).toBe(200);
    await send("touchEnd");
    await expect(handle(page)).toHaveAttribute("aria-expanded", "true");
  });

  test("핀을 누르면 시트에 카드가 오고, 핀을 잡고 밀면 지도만 움직인다", async ({ page }) => {
    const { savePost } = await writer(page);
    await savePost(sea);
    await savePost(cafe);
    await page.goto("/");
    const before = await settled(pin(page, SEA));
    await swipe(page, middle(before), -90);
    const after = await settled(pin(page, SEA));
    expect(after.y).toBeLessThan(before.y - 40);
    await expect(link(summary(page), "성수동 카페 데이트")).toBeVisible();
    await pin(page, SEA).tap();
    await expect(link(summary(page), "겨울 바다")).toBeVisible();
    await expect(page).toHaveURL("/");
  });
});

// ---------- 지도 ----------

test("핀 꺼진 게시판의 글은 지도에 없다", async ({ page }, info) => {
  const { savePost, dailyBoard } = await writer(page);
  await savePost(cafe);
  await savePost({ ...sea, boardId: dailyBoard, title: "일상의 바다", date: "2026-12-27" });
  await page.goto("/");
  await expect(pin(page, CAFE)).toBeVisible();
  await expect(pins(page)).toHaveCount(1);
  // 최근 기록에는 있다.
  if (info.project.name === "phone") await handle(page).tap();
  await expect(link(behind(page), "일상의 바다")).toBeVisible();
});

test("글이 없으면 한국 전체와 맑은 낮, '아직 글이 없어요'", async ({ page }, info) => {
  const tiles = await watchTiles(page);
  await page.goto("/");
  await expect(page.getByText("아직 글이 없어요").filter({ visible: true })).toHaveCount(1);
  await expectSky(page, "clear", "day");
  await expect(page.locator(".landing-now")).toHaveCount(0);
  const zoom = info.project.name === "pc" ? 6 : 5;
  for (const corner of [{ lng: 126.2, lat: 33.4 }, { lng: 130.9, lat: 37.5 }, { lng: 127, lat: 38.3 }]) {
    await expect.poll(() => tiles).toContain(tileAt(corner, zoom));
  }
  await expect(pins(page)).toHaveCount(0);
});

test("핀이 하나면 그곳을 확대 14로 보여준다", async ({ page }) => {
  const tiles = await watchTiles(page);
  const { savePost } = await writer(page);
  await savePost({ ...cafe, place: JEJU });
  await page.goto("/");
  // 타일이 안 오면 더 축소한 타일로 메우려 하므로, 가장 크게 확대한 것을 본다.
  await expect.poll(() => tiles).toContain(tileAt(JEJU, 14));
  expect(Math.max(...tiles.map((tile) => Number(tile.split("/")[0])))).toBe(14);
  await expect(pin(page, CAFE)).toBeInViewport();
});

test("처음에는 모든 핀이 보인다", async ({ page }, info) => {
  const { savePost } = await writer(page);
  const places = [BUSAN, JEJU, SEONGSU, { name: "안목해변", lat: 37.7714, lng: 128.9477 }, { name: "전주 한옥마을", lat: 35.815, lng: 127.153 }];
  for (const place of places) await savePost({ title: place.name, place, date: "2026-12-20" });
  await page.goto("/");
  await expect(pins(page)).toHaveCount(5);
  const outer = (await map(page).boundingBox())!;
  for (const { name } of places) {
    expectInside(await settled(pin(page, `${name}, 2026.12.20`)), outer);
    if (info.project.name === "phone") await pin(page, `${name}, 2026.12.20`).tap();
    else {
      // 카드가 뒤집히거나 밀리지 않고 핀의 바로 위에 뜬다.
      await pin(page, `${name}, 2026.12.20`).hover();
      await expect(link(card(page), name)).toBeVisible();
      const [a, b] = [await settled(pin(page, `${name}, 2026.12.20`)), await settled(card(page))];
      expect(b.y + b.height).toBeLessThanOrEqual(a.y + a.height / 2);
      expect(Math.abs(middle(a).x - middle(b).x)).toBeLessThanOrEqual(2);
    }
  }
});

test("핀은 누르는 자리가 44px이고 서로 겹치지 않는다", async ({ page }) => {
  const { savePost } = await writer(page);
  for (let n = 0; n < 16; n++) await savePost({ title: `글 ${n}`, date: "2026-12-20", place: { name: `곳 ${n}`, lat: 37.4 + (n % 4) * 0.045, lng: 126.8 + Math.floor(n / 4) * 0.05 } });
  await page.goto("/");
  await expect(pins(page).first()).toBeVisible();
  await settled(pins(page).first());
  const boxes = await pins(page).evaluateAll((all) => all.map((el) => el.getBoundingClientRect().toJSON() as Box));
  expect(boxes.length).toBeGreaterThan(1);
  for (const [i, a] of boxes.entries()) {
    expect(Math.min(a.width, a.height)).toBeGreaterThanOrEqual(44);
    for (const b of boxes.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(43);
  }
});

test("글을 닫고 돌아오면 지도 위치가 그대로", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost(sea);
  await savePost(cafe);
  await page.goto("/");
  await settled(pin(page, SEA));
  const spot = await emptySpot(page);
  // 멈췄다가 놓는다. 관성으로 더 가면 폰에서는 핀이 화면 밖으로 나갈 수 있다.
  await drag(page, spot, { x: 40, y: -50 }, 200);
  const before = await settled(pin(page, SEA));
  const same = await canvas(page).elementHandle();

  for (const close of [() => closePost(page), () => page.goBack(), () => escapePost(page)]) {
    await behind(page).getByRole("link", { name: "성수동 카페 데이트", exact: true }).click();
    await expectPost(page, "성수동 카페 데이트");
    await close();
    await expect(page).toHaveURL("/");
    await expect(shell(page)).toBeHidden();
    expect(await settled(pin(page, SEA))).toEqual(before);
    expect(await same!.evaluate((el) => el.isConnected)).toBe(true);
  }
});

test("글을 지우거나 고치면 핀이 바뀌고, 보던 자리는 그대로", async ({ page }) => {
  const { savePost } = await writer(page);
  const seaId = await savePost(sea);
  await savePost(cafe);
  const jejuId = await savePost({ ...picnic, title: "제주 첫 여행", place: JEJU, date: "2026-12-25" });
  await page.goto("/");
  await settled(pin(page, SEA));
  await drag(page, await emptySpot(page), { x: 30, y: -40 }, 200);
  const cafeBox = await settled(pin(page, CAFE));
  const seaBox = await settled(pin(page, SEA));

  await behind(page).getByRole("link", { name: "제주 첫 여행", exact: true }).click();
  await expectPost(page, "제주 첫 여행");
  await shell(page).getByRole("button", { name: "삭제" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "삭제" }).click();
  await expect(shell(page)).toBeHidden();
  await expect(pins(page)).toHaveCount(2);
  expect((await page.request.get(`/post/${jejuId}`)).status()).toBe(404);
  expect(await settled(pin(page, CAFE))).toEqual(cafeBox);

  editPost(seaId, { title: "고친 제목", weather: "rain" });
  await refresh(page);
  await expect(pin(page, "고친 제목, 2026.01.17")).toBeVisible();
  expect(await settled(pin(page, "고친 제목, 2026.01.17"))).toEqual(seaBox);

  editPost(seaId, { place: { name: "서면", lat: 36.2, lng: 128.6 } });
  await refresh(page);
  await expect.poll(async () => (await pin(page, "고친 제목, 2026.01.17").boundingBox())!.y).toBeLessThan(seaBox.y - 10);
  expect(await settled(pin(page, CAFE))).toEqual(cafeBox);
});

test("떠 있는 카드의 글을 지우면 카드도 사라지고, 고치면 카드도 바뀐다", async ({ page }, info) => {
  const phone = info.project.name === "phone";
  const { savePost } = await writer(page);
  await savePost({ ...sea, title: "바다 하나" });
  const id = await savePost({ ...sea, title: "바다 둘" });
  await savePost({ ...cafe, date: "2026-12-28" });
  const origin = new URL((await page.request.get("/api/health")).url()).origin;
  await page.goto("/");
  await pin(page, "해운대 해수욕장, 글 2개").click();
  const shown = phone ? summary(page) : card(page);
  await expect(shown.getByRole("link")).toHaveText(["바다 둘", "바다 하나"]);
  editPost(id, { title: "바다 둘째" });
  await refresh(page);
  await expect(shown.getByRole("link")).toHaveText(["바다 둘째", "바다 하나"]);
  expect((await page.request.delete(`/api/posts/${id}`, { headers: { origin } })).status()).toBe(204);
  await refresh(page);
  await expect(shown.getByRole("link")).toHaveText(["바다 하나"]);
  await expectSky(page, "snow", "night");
});

test("날짜 변경선 양쪽의 글이 한 번씩 나오고 열 수 있다", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost({ ...cafe, title: "피지", place: { name: "수바", lat: -18.14, lng: 178.44 } });
  await savePost({ ...cafe, title: "사모아", place: { name: "아피아", lat: -13.83, lng: -171.77 } });
  await page.goto("/");
  await expect(pins(page)).toHaveCount(2);
  const fiji = await settled(pin(page, "피지, 2026.12.20"));
  const samoa = await settled(pin(page, "사모아, 2026.12.20"));
  const outer = (await map(page).boundingBox())!;
  for (const box of [fiji, samoa]) expectInside(box, outer);
  // 피지가 왼쪽이다. 지구를 한 바퀴 돌아서 담지 않는다.
  expect(fiji.x).toBeLessThan(samoa.x);

  for (const title of ["피지", "사모아"]) {
    await pin(page, `${title}, 2026.12.20`).click();
    // 폰에서는 시트의 카드로 연다.
    if (new URL(page.url()).pathname === "/") {
      const inSheet = link(summary(page), title);
      if (await inSheet.isVisible()) await inSheet.click();
    }
    await expectPost(page, title);
    await closePost(page);
  }
});

test("제목의 HTML은 카드, 목록 카드, 핀 이름에 글자 그대로", async ({ page }, info) => {
  const phone = info.project.name === "phone";
  const { savePost } = await writer(page);
  const html = '<img src=x onerror="window.hacked=1"><b>굵게</b>&amp;';
  await savePost({ ...sea, title: html, place: { ...BUSAN, name: html } });
  await savePost({ ...cafe, title: html });
  await savePost({ ...cafe, title: html });
  await page.goto("/");
  const shown = phone ? summary(page) : card(page);
  const single = pin(page, `${html}, 2026.01.17`);
  if (phone) await single.click();
  else await single.hover();
  await expect(shown.getByRole("link")).toHaveText([html]);
  await expect(shown).toContainText(`${html}${phone ? "" : "2026.01.17"}`);
  await pin(page, "어니언 성수, 글 2개").click();
  await expect(shown.getByRole("link")).toHaveText([html, html]);
  await expect(behind(page).locator("b", { hasText: /^굵게$/ })).toHaveCount(0);
  await expect(behind(page).locator('img[src="x"]')).toHaveCount(0);
  expect(await page.evaluate(() => "hacked" in window)).toBe(false);
});

test("지도 코드는 이 화면에서만 불러오고, 공유 링크로 글을 열면 지도는 닫은 뒤에 불러온다", async ({ page }) => {
  const { savePost } = await writer(page);
  const id = await savePost(cafe);
  const asked: string[] = [];
  page.on("response", async (res) => {
    if (/openfreemap|maplibre/.test(res.url())) asked.push(res.url());
    else if (/\.js(\?|$)/.test(res.url()) && (await res.text().catch(() => "")).includes("maplibregl-canvas-container")) asked.push(res.url());
  });
  await page.goto("/blog");
  await expect(page.getByRole("link", { name: "성수동 카페 데이트" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(asked).toEqual([]);

  await page.goto(`/post/${id}`);
  await expectPost(page, "성수동 카페 데이트");
  await page.waitForLoadState("networkidle");
  expect(asked).toEqual([]);
  await expect(canvas(page)).toHaveCount(0);

  await closePost(page);
  await expect(page).toHaveURL("/");
  await expect(pin(page, CAFE)).toBeVisible();
  // 지도 코드, 스타일, 일하는 파일
  await expect.poll(() => asked.length).toBeGreaterThanOrEqual(3);
});

test("다른 화면에 열 번 다녀와도 지도는 하나", async ({ page }, info) => {
  await page.addInitScript(() => {
    const contexts: WebGL2RenderingContext[] = ((window as unknown as { contexts: unknown }).contexts = []) as never;
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
      const context = Reflect.apply(original, this, args);
      if (args[0] === "webgl2" && context && !contexts.includes(context)) contexts.push(context);
      return context;
    } as never;
  });
  const { savePost } = await writer(page);
  await savePost(cafe);
  await page.goto("/");
  await expect(pin(page, CAFE)).toBeVisible();
  await expect.poll(() => page.workers().length).toBeGreaterThan(0);
  const workers = page.workers().length;
  for (let n = 0; n < 10; n++) {
    if (info.project.name === "phone") await handle(page).tap();
    await link(behind(page), "블로그 보기").click();
    await expect(page).toHaveURL("/blog");
    await expect(canvas(page)).toHaveCount(0);
    await page.getByRole("link", { name: "지도로" }).click();
    await expect(pin(page, CAFE)).toBeVisible();
  }
  await expect(canvas(page)).toHaveCount(1);
  await expect.poll(() => page.workers().length).toBe(workers);
  const live = () =>
    page.evaluate(() => (window as unknown as { contexts: WebGL2RenderingContext[] }).contexts.filter((context) => !context.isContextLost()).length);
  await expect.poll(live).toBe(1);
});

// ---------- 지도를 못 불러올 때 ----------

test("지도를 못 불러와도 최근 기록과 블로그 보기는 되고, 다시 불러오면 지도가 뜬다", async ({ page }, info) => {
  const phone = info.project.name === "phone";
  const { savePost } = await writer(page);
  await savePost(sea);
  await savePost(cafe);
  const blocked = (url: URL) => url.host === "tiles.openfreemap.org";
  await page.route(blocked, (route) => route.abort());
  await page.goto("/");
  await expect(page.getByText(FAILED)).toBeInViewport();
  await expect(canvas(page)).toHaveCount(0);

  if (phone) await handle(page).tap();
  await link(behind(page), "겨울 바다").click();
  await expectPost(page, "겨울 바다");
  await closePost(page);
  await link(behind(page), "블로그 보기").click();
  await expect(page).toHaveURL("/blog");
  await page.goBack();
  await expect(page.getByText(FAILED)).toBeVisible();

  await page.unroute(blocked);
  await page.getByRole("button", { name: "다시 불러오기" }).click();
  await expect(pin(page, CAFE)).toBeVisible();
  await expect(page.getByText(FAILED)).toHaveCount(0);
  await expect(canvas(page)).toHaveCount(1);
});

for (const [what, answer] of [
  ["404", { status: 404, body: "" }],
  ["JSON이 아닌 답", { status: 200, body: "<html>점검 중</html>" }],
] as const)
  test(`스타일이 ${what}이면 못 불러온 것`, async ({ page }) => {
    await page.route("https://tiles.openfreemap.org/styles/**", (route) => route.fulfill(answer));
    await page.goto("/");
    await expect(page.getByText(FAILED)).toBeVisible();
  });

test("15초 안에 답이 없으면 못 불러온 것", async ({ page }) => {
  await page.clock.install();
  let asked = () => {};
  const waiting = new Promise<void>((done) => (asked = done));
  await page.route("https://tiles.openfreemap.org/styles/**", () => asked());
  await page.goto("/");
  await waiting;
  await page.clock.runFor(13_000);
  await expect(page.getByText(FAILED)).toHaveCount(0);
  await page.clock.runFor(2_500);
  await expect(page.getByText(FAILED)).toBeVisible();
});

test("WebGL이 없는 브라우저", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost(cafe);
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
      return String(args[0]).includes("webgl") ? null : Reflect.apply(original, this, args);
    } as never;
  });
  await page.goto("/");
  await expect(page.getByText(FAILED)).toBeVisible();
  await expect(link(behind(page), "성수동 카페 데이트")).toBeVisible();
});

test("타일 몇 장이 안 와도 지도는 그대로 쓰고, 타일 정보가 아예 없으면 못 불러온 것", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost(cafe);
  const tiles = await watchTiles(page);
  await page.goto("/");
  await expect.poll(() => tiles.length).toBeGreaterThan(1);
  await expect(pin(page, CAFE)).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(page.getByText(FAILED)).toHaveCount(0);
  await expect(canvas(page)).toBeVisible();

  await page.route("https://tiles.openfreemap.org/styles/**", (route) =>
    route.fulfill({
      json: {
        version: 8,
        sources: { openmaptiles: { type: "vector", url: "https://tiles.openfreemap.org/planet" } },
        layers: [{ id: "water", type: "fill", source: "openmaptiles", "source-layer": "water" }],
      },
    }),
  );
  const refuse = (route: Route) => route.fulfill({ status: 503 });
  await page.route("https://tiles.openfreemap.org/planet", refuse);
  // 지도를 만든 뒤의 실패다. 지도를 치울 때마다 그래픽 메모리를 놓으므로, 몇 번 치웠는지 센다.
  await page.addInitScript(() => {
    const counter = window as unknown as { cleared: number };
    counter.cleared = 0;
    const original = WebGL2RenderingContext.prototype.getExtension as (name: string) => unknown;
    WebGL2RenderingContext.prototype.getExtension = function (this: WebGL2RenderingContext, name: string) {
      if (name !== "WEBGL_lose_context") return original.call(this, name);
      return { loseContext: () => void counter.cleared++ };
    } as typeof WebGL2RenderingContext.prototype.getExtension;
  });
  await page.goto("/");
  await expect(page.getByText(FAILED)).toBeVisible();
  await page.unroute("https://tiles.openfreemap.org/planet", refuse);
  await page.route("https://tiles.openfreemap.org/planet", (route) => route.fulfill({ json: { tilejson: "3.0.0", tiles: ["https://tiles.openfreemap.org/test/{z}/{x}/{y}.png"], maxzoom: 14 } }));
  await page.getByRole("button", { name: "다시 불러오기" }).click();
  await expect(pin(page, CAFE)).toBeVisible();
  await expect(page.getByText(FAILED)).toHaveCount(0);
  await expect(canvas(page)).toHaveCount(1);
  expect(await page.evaluate(() => (window as unknown as { cleared: number }).cleared)).toBe(1);
});
