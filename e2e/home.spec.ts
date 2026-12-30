import { fileURLToPath } from "node:url";
import { expect, test, type Locator, type Page } from "@playwright/test";
import type { Block } from "../src/lib/types";
import { openDb, transaction } from "../src/server/db";
import { closePost, collectPageErrors, login, mockBrowserServices, openHome, resetData, row, settle, shell, writer } from "./helpers";

let errors: Error[];
test.beforeEach(async ({ page }) => {
  await mockBrowserServices(page);
  resetData();
  errors = collectPageErrors(page);
});
test.afterEach(() => expect(errors).toEqual([]));
// 다른 시험이 빈 첫 화면에서 시작하게 한다.
test.afterAll(() => resetData());

const LONG: Block[] = [{ id: "t", type: "text", runs: [{ text: "긴 글\n".repeat(40) }] }];

const heading = (page: Page) => shell(page).getByRole("heading", { level: 1 });
const items = (page: Page) => page.locator(".rows .item");
const chosen = (page: Page) => page.locator(".rows .item[aria-current]");
const year = (page: Page) => page.locator(".year");
const day = (page: Page, name: string) => year(page).getByRole("button", { name, exact: true });
const word = (page: Page, name: string) => page.locator(".pick").getByRole("button", { name, exact: true });
const boards = (page: Page) => page.getByRole("navigation", { name: "게시판" });
const isPhone = (page: Page) => page.viewportSize()!.width < 768;

/** O, 달력, 목록에서 고른 글의 날씨가 모두 weather다. */
async function expectChosen(page: Page, title: string, weather: string) {
  await expect(chosen(page)).toHaveCount(1);
  await expect(chosen(page).locator("b")).toHaveText(title);
  for (const mark of [page.locator(".logo .mark"), year(page).locator('.day[aria-pressed="true"] .mark'), chosen(page).locator(".wx .mark")]) {
    await expect(mark).toHaveAttribute("data-weather", weather);
  }
}

/** 글을 DB에 바로 넣는다. 주소를 500번 부르지 않으려고. 사진은 없는 파일이라 요청만 센다. */
function seed(count: number, dateOf: (n: number) => string) {
  const database = openDb(fileURLToPath(new URL("../.e2e-data/ols.db", import.meta.url)));
  try {
    const board = (database.prepare("SELECT id FROM boards ORDER BY position").get() as { id: string }).id;
    const insert = database.prepare(
      "INSERT INTO posts (id, board_id, title, date, time, weather, temp, place_name, lat, lng, song, blocks, cover_photo_id, author, created_at, updated_at) VALUES (?, ?, ?, ?, 'day', ?, 12, '서울숲 가족마당', 37.5444, 127.0374, NULL, ?, NULL, 'x', ?, ?)",
    );
    transaction(database, () => {
      for (let n = 0; n < count; n++) {
        const id = `seed${String(n).padStart(18, "0")}`;
        const blocks = JSON.stringify([{ id: "p", type: "photo", photoId: id, caption: "" }]);
        const at = new Date(Date.UTC(2020, 0, 1, 0, 0, n)).toISOString();
        insert.run(id, board, `함께 걸은 날의 기록 ${n}`, dateOf(n), ["rain", "cloudy", "snow", "clear", "partly"][n % 5]!, blocks, at, at);
      }
    });
  } finally {
    database.close();
  }
}

test("가장 최근 글이 골라져 있고 O, 달력, 목록이 같은 날씨", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost({ title: "비 오는 날", date: "2026-03-02", weather: "rain", temp: 9 });
  await savePost({ title: "눈 오는 날", date: "2026-12-24", weather: "snow", temp: -2 });
  await openHome(page);
  await expectChosen(page, "눈 오는 날", "snow");
  await expect(page.getByRole("img", { name: "OLS" })).toBeVisible();
  await expect(page.locator(".rows section > h2")).toHaveText(["12월", "3월"]);
  await expect(row(page, "눈 오는 날").locator(".meta")).toHaveText("24일서울숲눈 -2°");
});

test("PC: 글에 마우스를 올리면 달력과 O가 따라 바뀐다", async ({ page }) => {
  test.skip(isPhone(page), "폰에는 마우스가 없다");
  const { savePost } = await writer(page);
  await savePost({ title: "비 오는 날", date: "2026-03-02", weather: "rain" });
  await savePost({ title: "눈 오는 날", date: "2026-12-24", weather: "snow" });
  await openHome(page);
  await row(page, "비 오는 날").hover();
  await expectChosen(page, "비 오는 날", "rain");
  await day(page, "12월 24일, 눈 오는 날").hover();
  await expectChosen(page, "눈 오는 날", "snow");
});

test("달력의 날을 누르면 그 글이 골라지고 목록이 그 자리로 간다. 글은 열리지 않는다", async ({ page }) => {
  const { savePost } = await writer(page);
  for (let n = 1; n <= 12; n++) await savePost({ title: `${n}번째 글`, date: `2026-${String(n).padStart(2, "0")}-03`, weather: n === 2 ? "rain" : "clear" });
  await openHome(page);
  await expect(row(page, "2번째 글")).not.toBeInViewport();
  await day(page, "2월 3일, 2번째 글").click();
  await expect(row(page, "2번째 글")).toBeInViewport({ ratio: 1 });
  await expectChosen(page, "2번째 글", "rain");
  await expect(page).toHaveURL("/");
  await expect(heading(page)).toHaveCount(0);
});

test("폰: 달력에서 점 옆을 눌러도 가까운 날이 골라진다", async ({ page }) => {
  test.skip(!isPhone(page), "마우스는 점을 바로 누른다");
  const { savePost } = await writer(page);
  await savePost({ title: "여름 글", date: "2026-07-15", weather: "rain" });
  await savePost({ title: "겨울 글", date: "2026-12-24", weather: "snow" });
  await openHome(page);
  const box = (await day(page, "7월 15일, 여름 글").boundingBox())!;
  await page.touchscreen.tap(box.x + box.width / 2 + 18, box.y + box.height / 2 + 12);
  await expectChosen(page, "여름 글", "rain");
});

test("목록의 글을 누르면 열리고, 닫으면 스크롤, 해, 게시판이 그대로이고 그 글에 초점", async ({ page }) => {
  const { savePost, dailyBoard } = await writer(page);
  await savePost({ title: "다른 해", date: "2026-01-01", boardId: dailyBoard });
  for (let n = 1; n <= 12; n++) await savePost({ title: `${n}번째 글`, date: `2025-${String(n).padStart(2, "0")}-03`, boardId: dailyBoard, blocks: LONG });
  await openHome(page, "?board=daily&year=2025");
  const target = row(page, "3번째 글");
  await target.scrollIntoViewIfNeeded();
  const place = async () => ({ y: (await target.boundingBox())!.y, scroll: await page.evaluate(() => window.scrollY) });
  const before = await place();
  expect(before.scroll).toBeGreaterThan(100);

  for (const close of [() => closePost(page), () => page.goBack(), () => page.keyboard.press("Escape")]) {
    await target.click();
    await expect(heading(page)).toHaveText("3번째 글");
    await expect(heading(page)).toBeFocused();
    await close();
    await expect(shell(page)).toBeHidden();
    await expect(page).toHaveURL("/?board=daily&year=2025");
    expect(await place()).toEqual(before);
    await expect(target).toBeFocused();
    await expect(target).toHaveAttribute("aria-current", "true");
    await expect(items(page)).toHaveCount(12);
    await settle(page);
  }
});

test("화면 끝에 반쯤 걸친 글을 열었다 닫아도 스크롤이 그대로다", async ({ page }) => {
  const { savePost } = await writer(page);
  for (let n = 1; n <= 12; n++) await savePost({ title: `${n}번째 글`, date: `2026-${String(n).padStart(2, "0")}-03`, blocks: LONG });
  await openHome(page);
  const target = row(page, "5번째 글");
  const { height } = page.viewportSize()!;
  for (const edge of [0, height]) {
    // 글의 가운데가 화면의 위나 아래 끝에 온다.
    const box = await target.evaluate((el, at) => { const { top, height } = el.getBoundingClientRect(); window.scrollBy(0, Math.round(top + height / 2 - at)); const now = el.getBoundingClientRect(); return { x: now.x, y: now.y, height: now.height }; }, edge);
    const before = await page.evaluate(() => window.scrollY);
    await page.mouse.click(box.x + 40, edge === 0 ? box.y + box.height - 12 : box.y + 12);
    await expect(heading(page)).toHaveText("5번째 글");
    await settle(page);
    await closePost(page);
    await settle(page);
    await expect(target).toBeFocused();
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
  }
});

test("2025년에서 열어 다음 글로 2026년까지 넘기고 닫으면 2026년이 펼쳐지고 그 글이 보인다", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost({ title: "작년 마지막", date: "2025-12-31", weather: "clear" });
  await savePost({ title: "올해 처음", date: "2026-01-01", weather: "rain" });
  for (let n = 2; n <= 12; n++) await savePost({ title: `올해 ${n}월`, date: `2026-${String(n).padStart(2, "0")}-03`, weather: "clear" });
  await openHome(page, "?year=2025");
  await row(page, "작년 마지막").click();
  await expect(heading(page)).toHaveText("작년 마지막");
  await shell(page).getByRole("link", { name: /^다음 글/ }).click();
  await expect(heading(page)).toHaveText("올해 처음");
  await closePost(page);
  await expect(word(page, "2026")).toHaveAttribute("aria-pressed", "true");
  await expectChosen(page, "올해 처음", "rain");
  await expect(row(page, "올해 처음")).toBeInViewport();
  await expect(row(page, "올해 처음")).toBeFocused();
  await expect(page).toHaveURL("/?year=2026");
});

test("공유 링크로 연 글을 닫으면 그 글이 있는 해와 글이 골라져 있다", async ({ page }) => {
  const { savePost } = await writer(page);
  const shared = await savePost({ title: "공유한 글", date: "2025-02-14", weather: "rain" });
  await savePost({ title: "작년 다른 글", date: "2025-06-14", weather: "clear" });
  await savePost({ title: "올해 글", date: "2026-05-05", weather: "snow" });
  await page.goto(`/post/${shared}`);
  await expect(heading(page)).toBeFocused();
  await closePost(page);
  await expect(word(page, "2025")).toHaveAttribute("aria-pressed", "true");
  await expectChosen(page, "공유한 글", "rain");
  await expect(row(page, "공유한 글")).toBeFocused();
});

test("해 버튼은 새로운 해가 왼쪽, 누르면 달력과 목록이 그 해로. 새로고침해도 그대로", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost({ title: "작년 글", date: "2025-07-07", weather: "rain" });
  await savePost({ title: "올해 글", date: "2026-05-05", weather: "snow" });
  await openHome(page);
  await expect(page.locator(".pick .word")).toHaveText(["2026", "2025"]);
  await expect(word(page, "2026")).toHaveAttribute("aria-pressed", "true");
  const steps = await page.evaluate(() => history.length);
  await word(page, "2025").click();
  await expect(page).toHaveURL("/?year=2025");
  // 뒤로 가기를 누를 때마다 해가 하나씩 돌아가면 사이트를 나가기 어렵다.
  expect(await page.evaluate(() => history.length)).toBe(steps);
  await expectChosen(page, "작년 글", "rain");
  await expect(items(page)).toHaveCount(1);
  await expect(year(page).locator(".day.has")).toHaveCount(1);
  await page.reload();
  await expect(word(page, "2025")).toHaveAttribute("aria-pressed", "true");
  await expectChosen(page, "작년 글", "rain");
});

test("게시판을 고르면 주소에 남고, 글을 여닫아도 그 게시판이다. 새 탭으로도 열린다", async ({ page, context }) => {
  const { savePost, dailyBoard } = await writer(page);
  await savePost({ title: "데이트 글", date: "2026-05-05" });
  await savePost({ title: "일상 글", date: "2026-04-04", boardId: dailyBoard });
  await openHome(page);
  const daily = boards(page).getByRole("link", { name: "일상" });
  await expect(daily).toHaveAttribute("href", "/?board=daily");
  await daily.click();
  await expect(page).toHaveURL(/\?board=daily/);
  await expect(daily).toHaveAttribute("aria-current", "true");
  await expect(items(page)).toHaveCount(1);
  await row(page, "일상 글").click();
  await expect(heading(page)).toHaveText("일상 글");
  await closePost(page);
  await expect(page).toHaveURL(/\?board=daily/);
  await expect(items(page)).toHaveCount(1);
  await page.reload();
  await expect(items(page)).toHaveCount(1);

  const other = await context.newPage();
  await mockBrowserServices(other);
  await other.goto((await daily.getAttribute("href"))!);
  await expect(other.locator(".rows .item b")).toHaveText(["일상 글"]);
  await other.close();

  await boards(page).getByRole("link", { name: "전체" }).click();
  await expect(items(page)).toHaveCount(2);
});

test("예전 주소: /blog는 /, /blog/date는 /?board=date, 없는 게시판은 전체", async ({ page, request }) => {
  const { savePost, dailyBoard } = await writer(page);
  await savePost({ title: "데이트 글" });
  await savePost({ title: "일상 글", boardId: dailyBoard });
  for (const [from, to, titles] of [
    ["/blog", "/", ["일상 글", "데이트 글"]],
    ["/blog/date", "/?board=date", ["데이트 글"]],
    ["/blog/nope", "/?board=nope", ["일상 글", "데이트 글"]],
  ] as const) {
    const res = await request.get(from, { maxRedirects: 0 });
    expect([res.status(), res.headers()["location"]]).toEqual([308, to]);
    await page.goto(from);
    await expect(page.locator(".rows .item b")).toHaveText([...titles]);
  }
});

test("하루에 글이 둘이면 나중에 쓴 글의 표시", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost({ title: "아침 글", date: "2026-05-05", weather: "rain" });
  await savePost({ title: "저녁 글", date: "2026-05-05", weather: "snow" });
  await openHome(page);
  await expect(year(page).locator(".day.has")).toHaveCount(1);
  await expect(day(page, "5월 5일, 저녁 글").locator(".mark")).toHaveAttribute("data-weather", "snow");
  // 같은 날의 다른 글을 골라도 달력의 그날이 골라진 채로 있다.
  await row(page, "아침 글").focus();
  await expect(chosen(page).locator("b")).toHaveText("아침 글");
  await expect(day(page, "5월 5일, 저녁 글")).toHaveAttribute("aria-pressed", "true");
});

test("사진이 있으면 상자를 채우는 사진, 없으면 큰 날씨 표시, 날씨도 없으면 빈 동그라미", async ({ page }) => {
  const { savePost, savePhoto } = await writer(page);
  await savePost({ title: "날씨 없는 글", place: { name: "서울숲", lat: 37.5444, lng: 127.0374 } });
  await savePost({ title: "흐린 글", weather: "cloudy" });
  const photo = await savePhoto(90, 160);
  await savePost({ title: "사진 글", weather: "clear", blocks: [{ id: "p1", type: "photo", photoId: photo, caption: "" }] });
  await openHome(page);
  await expect(row(page, "날씨 없는 글").locator(".none .mark")).toHaveAttribute("data-weather", "none");
  await expect(row(page, "날씨 없는 글").locator(".wx")).toHaveCount(0);
  await expect(row(page, "흐린 글").locator(".none .mark rect")).toHaveCount(7);
  const cover = row(page, "사진 글").locator("img");
  await expect(cover).toHaveAttribute("src", `/photos/${photo}-thumb.webp`);
  await expect(cover).toHaveAttribute("alt", "");
  await expect.poll(() => cover.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  const [img, frame] = [await cover.boundingBox(), await row(page, "사진 글").locator(".frame").boundingBox()];
  expect(img).toEqual(frame);
  expect(frame!.width / frame!.height).toBeCloseTo(1.5, 1);
});

test("글이 하나도 없으면 '아직 글이 없어요'. 로그인했으면 글쓰기 버튼", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".rows")).toHaveText("아직 글이 없어요");
  await expect(page.getByRole("link", { name: "글쓰기" })).toHaveCount(0);
  await expect(page.locator(".pick .word")).toHaveCount(1);
  await expect(page.locator(".logo .mark")).toHaveAttribute("data-weather", "none");
  await login(page);
  await page.reload();
  await page.locator(".rows").getByRole("link", { name: "글쓰기" }).click();
  await expect(page).toHaveURL("/write");
});

test("로그인 전에는 로그인만, 뒤에는 글쓰기, 관리, 로그아웃", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost();
  const links = boards(page).getByRole("link");
  await openHome(page);
  await expect(links).toHaveText(["전체", "데이트", "일상", "글쓰기", "관리"]);
  await page.getByRole("button", { name: "로그아웃" }).click();
  await expect(links).toHaveText(["전체", "데이트", "일상", "로그인"]);
  await links.last().click();
  await expect(page).toHaveURL("/login");
});

test("다섯 해에 걸친 글 500개여도 달력으로 연 HTML이 500KB를 넘지 않고, 아래쪽 사진은 받지 않는다", async ({ page, request }) => {
  await page.goto("/");
  seed(500, (n) => new Date(Date.UTC(2022, 0, 1 + Math.floor(n * 3.6))).toISOString().slice(0, 10));
  const html = await (await request.get("/")).body();
  expect(html.byteLength).toBeLessThan(500_000);

  const photos: string[] = [];
  page.on("request", (req) => req.url().includes("/photos/") && photos.push(req.url()));
  await openHome(page);
  expect(await items(page).count()).toBeGreaterThan(80);
  await page.waitForLoadState("networkidle");
  expect(photos.length).toBeGreaterThan(0);
  expect(photos.length).toBeLessThan(40);
  await expect(page.locator(".pick .word")).toHaveText(["2026", "2025", "2024", "2023", "2022"]);
});

test("키보드: 달력의 날과 목록을 Tab으로 다니고 Enter로 연다", async ({ page }) => {
  test.skip(isPhone(page), "iOS의 Safari는 Tab으로 링크를 다니지 않는다");
  const { savePost } = await writer(page);
  await savePost({ title: "비 오는 날", date: "2026-03-02", weather: "rain" });
  await savePost({ title: "눈 오는 날", date: "2026-12-24", weather: "snow" });
  await openHome(page);
  await word(page, "2026").focus();
  await page.keyboard.press("Tab");
  await expect(day(page, "3월 2일, 비 오는 날")).toBeFocused();
  await expectChosen(page, "비 오는 날", "rain");
  const outline = (target: Locator) => target.evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(await outline(day(page, "3월 2일, 비 오는 날"))).not.toBe("none");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expectChosen(page, "눈 오는 날", "snow");
  await expect(heading(page)).toHaveCount(0);

  await boards(page).getByRole("link", { name: "일상" }).focus();
  for (let n = 0; n < 10 && !(await row(page, "눈 오는 날").evaluate((el) => el === document.activeElement)); n++) await page.keyboard.press("Tab");
  await expect(row(page, "눈 오는 날")).toBeFocused();
  expect(await outline(row(page, "눈 오는 날"))).not.toBe("none");
  await page.keyboard.press("Enter");
  await expect(heading(page)).toHaveText("눈 오는 날");
});

test("게시판이 여덟 개여도 폭 360px에서 옆으로 넘치지 않고, 그 줄만 옆으로 밀린다", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost({ title: "제목이".repeat(30) });
  const origin = new URL((await page.request.get("/api/health")).url()).origin;
  for (const name of ["여행 기록", "맛집 탐방", "영화와 전시", "기념일", "우리 집", "운동"]) {
    expect((await page.request.post("/api/boards", { data: { name, showPins: false }, headers: { origin } })).status()).toBe(201);
  }
  await page.setViewportSize({ width: 360, height: 740 });
  await openHome(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  const nav = boards(page);
  expect(await nav.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeGreaterThan(0);
  await nav.getByRole("link", { name: "운동" }).click();
  await expect(page).toHaveURL(/board=/);
  await expect(nav.getByRole("link", { name: "운동" })).toBeInViewport({ ratio: 1 });
  await expect(page.locator(".rows")).toContainText("아직 글이 없어요");
});

test("자바스크립트가 오기 전에도 주소대로 그려져 있다", async ({ page, browser, baseURL }) => {
  const { savePost, dailyBoard } = await writer(page);
  await savePost({ title: "올해 일상", date: "2026-05-05", boardId: dailyBoard });
  await savePost({ title: "작년 일상", date: "2025-05-05", boardId: dailyBoard, weather: "rain" });
  await savePost({ title: "작년 데이트", date: "2025-06-05" });
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
  const still = await context.newPage();
  await still.goto("/?board=daily&year=2025");
  await expect(still.locator(".rows .item b")).toHaveText(["작년 일상"]);
  await expect(still.locator('.pick .word[aria-pressed="true"]')).toHaveText("2025");
  await expect(still.locator(".logo .mark")).toHaveAttribute("data-weather", "rain");
  await context.close();
});

test("글을 지우면 목록과 달력에서 사라지고 다음 글이 골라진다", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost({ title: "남을 글", date: "2026-03-02", weather: "rain" });
  const id = await savePost({ title: "지울 글", date: "2026-12-24", weather: "snow" });
  await openHome(page);
  const origin = new URL(page.url()).origin;
  expect((await page.request.delete(`/api/posts/${id}`, { headers: { origin } })).status()).toBe(204);
  await page.evaluate(() => (window as unknown as { next: { router: { refresh(): void } } }).next.router.refresh());
  await expectChosen(page, "남을 글", "rain");
  await expect(items(page)).toHaveCount(1);
});
