import { expect, test, type Page } from "@playwright/test";
import { closePost, collectPageErrors, drag, expectPost, middle, mockBrowserServices, openHome, resetData, row, settled, writer } from "./helpers";

let errors: Error[];
test.beforeEach(async ({ page }) => {
  await mockBrowserServices(page);
  resetData();
  errors = collectPageErrors(page);
});
test.afterEach(() => expect(errors).toEqual([]));
test.afterAll(() => resetData());

const SEONGSU = { name: "성수동", lat: 37.5446, lng: 127.0557 };
const FOREST = { name: "서울숲", lat: 37.5444, lng: 127.0374 };
const DAMYANG = { name: "담양", lat: 35.325, lng: 126.985 };
const JEJU = { name: "제주 구좌읍", lat: 33.5, lng: 126.83 };
/** 지도의 가운데쯤이라, 확대해도 화면 안에 있다. */
const DAEJEON = { name: "대전", lat: 36.35, lng: 127.38 };
const ANDONG = { name: "안동", lat: 36.57, lng: 128.73 };
const FUKUOKA = { name: "후쿠오카", lat: 33.59, lng: 130.4 };

const map = (page: Page) => page.locator(".home .map");
const pins = (page: Page) => page.locator(".map .pin");
const pin = (page: Page, name: string) => map(page).getByRole("button", { name, exact: true });
const words = (page: Page) => page.locator(".pick .word");
const chosen = (page: Page) => page.locator(".rows .item[aria-current] b");
const isPhone = (page: Page) => page.viewportSize()!.width < 768;
const toMap = (page: Page) => page.getByRole("button", { name: "지도로 바꾸기" });
const toCalendar = (page: Page) => page.getByRole("button", { name: "달력으로 바꾸기" });

/** 지도로 바꾸고, 핀이 나와서 멎을 때까지 기다린다. */
async function flip(page: Page) {
  await toMap(page).click();
  await ready(page);
}
async function ready(page: Page) {
  await expect(pins(page).first()).toBeVisible();
  await settled(pins(page).first());
}
const place = async (page: Page, name: string) => middle(await settled(pin(page, name)));

/** 가운데의 두 핀과 그 사이의 거리. 확대한 만큼 멀어진다. */
const [LEFT, RIGHT] = ["대전, 대전 글", "안동, 안동 글"];
async function twoPins(page: Page) {
  const { savePost } = await writer(page);
  await savePost({ title: "대전 글", date: "2026-01-01", place: DAEJEON });
  await savePost({ title: "안동 글", date: "2026-02-01", place: ANDONG });
}
async function spread(page: Page): Promise<number> {
  const [a, b] = [await place(page, LEFT), await place(page, RIGHT)];
  return Math.hypot(a.x - b.x, a.y - b.y);
}

test("아이콘을 누르면 지도, 다시 누르면 달력. 다음에 와도 고른 쪽이고 깜박이지 않는다", async ({ page, browser, baseURL }) => {
  const { savePost } = await writer(page);
  await savePost({ title: "성수에서", date: "2026-05-05", place: SEONGSU });
  await openHome(page);
  await expect(page.locator(".year")).toBeVisible();
  await expect(map(page)).toHaveCount(0);

  await flip(page);
  await expect(page).toHaveURL("/?country=kr");
  await expect(page.locator(".year")).toBeHidden();
  // Safari는 누른 단추에 초점을 주지 않는다.
  if (!isPhone(page)) await expect(toCalendar(page)).toBeFocused();

  // 자바스크립트가 오기 전의 화면부터 지도 쪽이다.
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL, storageState: await page.context().storageState() });
  try {
    const still = await context.newPage();
    await still.goto("/");
    await expect(map(still)).toBeVisible();
    await expect(still.locator(".year")).toHaveCount(0);
    await expect(words(still)).toHaveText(["한국"]);
  } finally {
    await context.close();
  }

  await openHome(page);
  await ready(page);
  await toCalendar(page).click();
  await expect(page.locator(".year")).toBeVisible();
  await expect(map(page)).toBeHidden();
  await openHome(page);
  await expect(page.locator(".year")).toBeVisible();
});

test("달력 옆에는 해만, 지도 옆에는 한국만", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost({ title: "올해 글", date: "2026-05-05" });
  await savePost({ title: "작년 글", date: "2025-05-05" });
  await openHome(page);
  await expect(words(page)).toHaveText(["2026", "2025"]);
  await expect(page.locator(".pick")).toHaveAttribute("aria-label", "연도");
  await flip(page);
  await expect(words(page)).toHaveText(["한국"]);
  await expect(page.locator(".pick")).toHaveAttribute("aria-label", "나라");
  await expect(page).toHaveURL("/?country=kr");
});

test("지도에서는 모든 해의 글이 해마다 굵은 줄로 나뉘고, 바꿔도 보던 글의 자리가 움직이지 않는다", async ({ page }) => {
  const { savePost } = await writer(page);
  for (let n = 1; n <= 9; n++) {
    await savePost({ title: `올해 ${n}월`, date: `2026-0${n}-10` });
    await savePost({ title: `작년 ${n}월`, date: `2025-0${n}-10` });
  }
  await openHome(page);
  await expect(page.locator(".rows .yr")).toHaveCount(0);
  await flip(page);
  await expect(page.locator(".rows .yr")).toHaveText(["2026", "2025"]);
  await expect(page.locator(".rows .item")).toHaveCount(18);

  if (isPhone(page)) return;
  await toCalendar(page).click();
  const item = row(page, "올해 4월");
  await item.scrollIntoViewIfNeeded();
  await item.hover();
  await expect(chosen(page)).toHaveText("올해 4월");
  const before = (await item.boundingBox())!.y;
  for (const [button, lines] of [[toMap(page), 2], [toCalendar(page), 0], [toMap(page), 2]] as const) {
    await button.click();
    await expect(page.locator(".rows .yr")).toHaveCount(lines);
    await expect(chosen(page)).toHaveText("올해 4월");
    expect(Math.abs((await settled(item)).y - before)).toBeLessThanOrEqual(1);
  }
});

test("지도에서 2025년 글을 고르고 달력으로 가면 2025년", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost({ title: "올해 글", date: "2026-05-05", place: SEONGSU });
  await savePost({ title: "작년 글", date: "2025-08-16", place: JEJU });
  await openHome(page);
  await flip(page);
  await pin(page, "제주 구좌읍, 작년 글").click();
  await expect(chosen(page)).toHaveText("작년 글");
  await toCalendar(page).click();
  await expect(words(page).and(page.locator("[aria-pressed=true]"))).toHaveText("2025");
  await expect(page).toHaveURL("/?year=2025");
  await expect(chosen(page)).toHaveText("작년 글");
});

test("핀은 핀을 켠 게시판의 장소 있는 글만. 나머지 글은 목록에만", async ({ page }) => {
  const { savePost, dailyBoard } = await writer(page);
  await savePost({ title: "담양 글", place: DAMYANG });
  await savePost({ title: "핀을 끈 글", boardId: dailyBoard, place: JEJU });
  await savePost({ title: "장소 없는 글", boardId: dailyBoard, place: null });
  await savePost({ title: "아직 지도가 없는 나라의 글", place: FUKUOKA });
  await openHome(page);
  await flip(page);
  await expect(pins(page)).toHaveCount(1);
  await expect(pin(page, "담양, 담양 글")).toBeVisible();
  await expect(page.locator(".rows .item")).toHaveCount(4);
  // 게시판으로 거르면 핀도 그 게시판의 것만
  await page.getByRole("navigation", { name: "게시판" }).getByRole("link", { name: "일상" }).click();
  await expect(pins(page)).toHaveCount(0);
  await expect(page.locator(".rows .item")).toHaveCount(2);
  await expect(page).toHaveURL("/?board=daily&country=kr");
});

test("핀 하나를 누르면 골라지고 목록이 그 자리로 간다. 글은 열리지 않는다", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost({ title: "담양 글", date: "2026-01-01", weather: "snow", place: DAMYANG });
  for (let n = 2; n <= 9; n++) await savePost({ title: `성수 ${n}`, date: `2026-0${n}-03`, weather: "rain", place: SEONGSU });
  await openHome(page);
  await flip(page);
  await expect(row(page, "담양 글")).not.toBeInViewport();
  await pin(page, "담양, 담양 글").click();
  await expect(chosen(page)).toHaveText("담양 글");
  await expect(row(page, "담양 글")).toBeInViewport({ ratio: 0.9 });
  await expect(pin(page, "담양, 담양 글")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".logo .mark")).toHaveAttribute("data-weather", "snow");
  await expect(page).toHaveURL("/?country=kr");
  await expect(page.locator(".post-shell")).toBeHidden();
});

test("PC: 핀에 마우스를 올리면 골라지고, 목록에 올리면 핀이 따라간다", async ({ page }) => {
  test.skip(isPhone(page), "마우스");
  const { savePost } = await writer(page);
  await savePost({ title: "담양 글", date: "2026-01-01", place: DAMYANG });
  await savePost({ title: "성수 글", date: "2026-02-01", place: SEONGSU });
  await openHome(page);
  await flip(page);
  await expect(pin(page, "성수동, 성수 글")).toHaveAttribute("aria-pressed", "true");
  await pin(page, "담양, 담양 글").hover();
  await expect(chosen(page)).toHaveText("담양 글");
  await row(page, "성수 글").hover();
  await expect(pin(page, "성수동, 성수 글")).toHaveAttribute("aria-pressed", "true");
  await expect(pin(page, "담양, 담양 글")).toHaveAttribute("aria-pressed", "false");
});

test("숫자 핀을 누르면 다가가며 나뉘고, 같은 장소의 글은 누를 때마다 다음 글", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost({ title: "담양 글", date: "2026-01-01", place: DAMYANG });
  for (const [n, title] of ["첫째", "둘째", "셋째"].entries()) await savePost({ title, date: `2026-02-0${n + 1}`, place: SEONGSU });
  await savePost({ title: "숲", date: "2026-03-01", place: FOREST });
  await openHome(page);
  await flip(page);
  await expect(pins(page)).toHaveCount(2);
  await pin(page, "성수동 외 1곳, 글 4개, 누르면 확대").click();
  const three = pin(page, "성수동, 글 3개, 누르면 다음 글");
  await expect(three).toBeVisible();
  await expect(pin(page, "서울숲, 숲")).toBeVisible();
  await expect(chosen(page)).toHaveText("숲");

  const at = await place(page, "성수동, 글 3개, 누르면 다음 글");
  for (const title of ["셋째", "둘째", "첫째", "셋째"]) {
    if (isPhone(page)) await page.evaluate(() => window.scrollTo(0, 0));
    await three.click();
    await expect(chosen(page)).toHaveText(title);
  }
  if (isPhone(page)) await page.evaluate(() => window.scrollTo(0, 0));
  const after = await place(page, "성수동, 글 3개, 누르면 다음 글");
  expect(Math.hypot(after.x - at.x, after.y - at.y)).toBeLessThan(2);

  // 핀을 잡고 끈 것은 누른 것이 아니다.
  if (isPhone(page)) return;
  await drag(page, at, { x: 40, y: 0 });
  await expect.poll(async () => Math.round((await place(page, "성수동, 글 3개, 누르면 다음 글")).x - at.x)).toBe(40);
  await expect(chosen(page)).toHaveText("셋째");
});

test("한국을 다시 누르면 처음 크기", async ({ page }) => {
  await twoPins(page);
  await openHome(page);
  await flip(page);
  const [at, first] = [await place(page, LEFT), await spread(page)];
  await expect(page.getByRole("button", { name: "축소" })).toBeDisabled();
  await page.getByRole("button", { name: "확대" }).click();
  await expect.poll(() => spread(page)).toBeCloseTo(first * 2.1, 0);
  await page.getByRole("button", { name: "한국" }).click();
  await expect.poll(() => spread(page)).toBeCloseTo(first, 0);
  const back = await place(page, LEFT);
  expect(Math.hypot(back.x - at.x, back.y - at.y)).toBeLessThan(1);
  await expect(page.getByRole("button", { name: "축소" })).toBeDisabled();
});

test("끌기, 휠, + - 버튼, 화살표와 + - 글쇠로 움직인다", async ({ page }, info) => {
  test.skip(info.project.name !== "pc", "마우스와 글쇠");
  await twoPins(page);
  await openHome(page);
  await flip(page);
  const first = await spread(page);
  const start = await place(page, LEFT);

  // 핀을 잡고 끌어도 지도가 손을 따라온다.
  await drag(page, start, { x: 60, y: -40 });
  const dragged = await place(page, LEFT);
  expect(dragged.x - start.x).toBeCloseTo(60, 0);
  expect(dragged.y - start.y).toBeCloseTo(-40, 0);
  await page.getByRole("button", { name: "한국" }).click();
  await settled(pin(page, LEFT));

  // 휠은 마우스가 있는 곳을 잡고 확대한다.
  await page.mouse.move(start.x, start.y);
  await page.mouse.wheel(0, -200);
  await expect.poll(() => spread(page)).toBeGreaterThan(first * 1.2);
  const held = await place(page, LEFT);
  expect(Math.hypot(held.x - start.x, held.y - start.y)).toBeLessThan(2);
  await page.getByRole("button", { name: "한국" }).click();
  await expect.poll(() => spread(page)).toBeCloseTo(first, 0);

  await page.getByRole("button", { name: "확대" }).click();
  await expect.poll(() => spread(page)).toBeGreaterThan(first * 1.9);
  await page.getByRole("button", { name: "축소" }).click();
  await expect.poll(() => spread(page)).toBeCloseTo(first, 0);

  await map(page).focus();
  await page.keyboard.press("+");
  await expect.poll(() => spread(page)).toBeGreaterThan(first * 1.6);
  const before = await place(page, LEFT);
  await page.keyboard.press("ArrowDown");
  await expect.poll(async () => (await place(page, LEFT)).y).toBeLessThan(before.y - 100);
  await page.keyboard.press("-");
  await page.keyboard.press("-");
  await expect.poll(() => spread(page)).toBeCloseTo(first, 0);
});

test("폰: 확대하기 전에는 지도 위에서도 페이지가 스크롤되고, 확대한 뒤에는 지도가 움직인다", async ({ page }) => {
  test.skip(!isPhone(page), "폰");
  const { savePost } = await writer(page);
  await savePost({ title: "담양 글", place: DAMYANG });
  await savePost({ title: "성수 글", place: SEONGSU });
  await openHome(page);
  await flip(page);
  await expect(map(page)).toHaveCSS("touch-action", "pan-y");
  await page.getByRole("button", { name: "확대" }).tap();
  await expect(map(page)).toHaveCSS("touch-action", "none");
  await page.getByRole("button", { name: "한국" }).tap();
  await expect(map(page)).toHaveCSS("touch-action", "pan-y");
  // 지도가 화면보다 넓어도 옆으로 넘치지 않는다.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test("폰: 숫자 핀을 눌러 다가가는 동안 페이지는 그대로 있다", async ({ page }) => {
  test.skip(!isPhone(page), "폰");
  const { savePost } = await writer(page);
  for (let n = 1; n <= 9; n++) await savePost({ title: `담양 ${n}`, date: `2026-0${n}-01`, place: DAMYANG });
  await savePost({ title: "숲", date: "2025-03-01", place: FOREST });
  await savePost({ title: "성수", date: "2025-02-01", place: SEONGSU });
  await openHome(page);
  await flip(page);
  await pin(page, "서울숲 외 1곳, 글 2개, 누르면 확대").tap();
  await expect(pin(page, "성수동, 성수")).toBeVisible();
  await expect(chosen(page)).toHaveText("숲");
  await expect(map(page)).toBeInViewport({ ratio: 0.9 });
});

test("지도 자료를 못 받으면 '지도를 불러오지 못했어요'와 다시 시도", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost({ title: "담양 글", place: DAMYANG });
  await openHome(page);
  let cut = true;
  await page.route("**/_next/static/**", (route) => (cut ? route.abort() : route.fallback()));
  await toMap(page).click();
  await expect(page.locator(".panel").getByText("지도를 불러오지 못했어요")).toBeVisible();
  // 목록은 그대로 쓸 수 있다.
  await expect(row(page, "담양 글")).toBeVisible();
  cut = false;
  await page.locator(".panel").getByRole("button", { name: "다시 시도" }).click();
  await ready(page);
  await expect(page.getByText("지도를 불러오지 못했어요")).toHaveCount(0);
});

test("지도를 안 보면 지도 자료를 받지 않는다", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost({ title: "담양 글", place: DAMYANG });
  const scripts = new Set<string>();
  page.on("request", (request) => request.url().includes("/_next/static/") && scripts.add(request.url()));
  await openHome(page);
  await page.waitForLoadState("networkidle");
  const before = new Set(scripts);
  await flip(page);
  const added = [...scripts].filter((url) => !before.has(url) && url.endsWith(".js"));
  expect(added.length).toBeGreaterThan(0);
  const sizes = await Promise.all(added.map(async (url) => (await (await page.request.get(url)).body()).length));
  expect(Math.max(...sizes)).toBeGreaterThan(90_000);
});

test("핀은 Tab으로 다니고 이름을 읽어 준다", async ({ page }) => {
  test.skip(isPhone(page), "키보드");
  const { savePost } = await writer(page);
  await savePost({ title: "담양 글", date: "2026-01-01", place: DAMYANG });
  await savePost({ title: "숲", date: "2026-02-01", place: FOREST });
  await savePost({ title: "성수 글", date: "2026-03-01", place: SEONGSU });
  await openHome(page);
  await flip(page);
  await words(page).first().focus();
  await page.keyboard.press("Tab");
  await expect(map(page)).toBeFocused();
  await expect(map(page)).toHaveAccessibleName("한국 지도");
  await page.keyboard.press("Tab");
  const two = pin(page, "성수동 외 1곳, 글 2개, 누르면 확대");
  await expect(two).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(pin(page, "담양, 담양 글")).toBeFocused();
  // 초점이 가면 그 글이 골라진다.
  await expect(chosen(page)).toHaveText("담양 글");
  await page.keyboard.press("Shift+Tab");
  await expect(chosen(page)).toHaveText("성수 글");
  // 나뉜 뒤에는 고른 글의 핀에 초점이 있다.
  await page.keyboard.press("Enter");
  await expect(pin(page, "성수동, 성수 글")).toBeFocused();
  await expect(pin(page, "서울숲, 숲")).toBeVisible();
});

test("글을 열었다 닫아도 지도와 보던 자리가 그대로", async ({ page }) => {
  await twoPins(page);
  await openHome(page);
  await flip(page);
  const first = await spread(page);
  await page.getByRole("button", { name: "확대" }).click();
  await expect.poll(() => spread(page)).toBeGreaterThan(first * 2);
  await page.evaluate(() => window.scrollTo(0, 0));
  const at = await place(page, LEFT);
  await row(page, "안동 글").click();
  await expectPost(page, "안동 글");
  await closePost(page);
  await expect(page).toHaveURL("/?country=kr");
  await page.evaluate(() => window.scrollTo(0, 0));
  const back = await place(page, LEFT);
  expect(Math.hypot(back.x - at.x, back.y - at.y)).toBeLessThan(1);
});

test("출처가 있고, 폭이 바뀌어도 온 나라가 다시 맞춰진다", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost({ title: "담양 글", place: DAMYANG });
  await openHome(page, "?country=kr");
  await ready(page);
  await expect(page.locator(".credit")).toHaveText("지도 © OpenStreetMap 기여자, OpenMapTiles, OpenFreeMap");
  await expect(page.locator(".foot")).toHaveText("날씨 Open-Meteo");
  const { height } = page.viewportSize()!;
  for (const width of [360, 1000, 700]) {
    await page.setViewportSize({ width, height });
    const at = await place(page, "담양, 담양 글");
    const box = (await map(page).boundingBox())!;
    // 담양은 언제나 지도의 왼쪽 아래에 있다.
    expect((at.x - box.x) / box.width).toBeGreaterThan(0.2);
    expect((at.x - box.x) / box.width).toBeLessThan(0.5);
    expect((at.y - box.y) / box.height).toBeGreaterThan(0.5);
    expect((at.y - box.y) / box.height).toBeLessThan(0.8);
  }
});

test("달력이 지도로 변하는 도중에 다른 화면으로 가도 오류가 나지 않는다", async ({ page }) => {
  await openHome(page);
  for (const wait of [0, 40, 120]) {
    await page.evaluate(async (ms) => {
      document.querySelector<HTMLElement>(".flip")!.click();
      await new Promise((done) => setTimeout(done, ms));
      document.querySelector<HTMLElement>('a[href="/login"]')!.click();
    }, wait);
    await expect(page.getByLabel("비밀번호")).toBeVisible();
    await page.waitForTimeout(500);
    await page.goBack();
    await expect(page.locator(".flip")).toBeVisible();
  }
  // 오류가 없었는지는 afterEach가 본다.
});

test("지도가 다가가는 도중에 달력으로 바꾸면, 고른 글이 저절로 바뀌지 않고 오류도 없다", async ({ page }, info) => {
  test.skip(info.project.name !== "pc", "폰은 다가간 지도가 목록을 움직이지 않는다");
  const { savePost } = await writer(page);
  await savePost({ title: "올해 제주", date: "2026-05-05", place: JEJU });
  await savePost({ title: "작년 대전", date: "2025-05-05", place: DAEJEON });
  await openHome(page);
  await flip(page);
  await expect(chosen(page)).toHaveText("올해 제주");
  // 다가가면 제주가 화면 밖으로 나가고 대전만 남는다.
  await page.getByRole("button", { name: "확대" }).click();
  await page.waitForTimeout(60);
  await toCalendar(page).click();
  await page.waitForTimeout(1500);
  await expect(chosen(page)).toHaveText("올해 제주");
});
