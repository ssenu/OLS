import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import type { Board } from "../src/lib/types";
import { openDb } from "../src/server/db";
import { collectPageErrors, login, mockBrowserServices, resetData, writer } from "./helpers";

let pageErrors: Error[];
test.beforeEach(async ({ page }) => {
  await mockBrowserServices(page);
  resetData();
  pageErrors = collectPageErrors(page);
});
test.afterEach(() => expect(pageErrors).toEqual([]));
test.afterAll(() => resetData());

const behind = (page: Page) => page.locator(".post-behind");
const rows = (page: Page) => behind(page).getByRole("article");
const rowOf = (page: Page, name: string) => rows(page).filter({ has: page.getByRole("link", { name, exact: true }) });
const tabs = (page: Page) => behind(page).getByRole("navigation", { name: "게시판" }).getByRole("link");
const shell = (page: Page) => page.locator(".post-shell");
const more = (page: Page) => behind(page).getByRole("button", { name: "더 보기" });
const scrollY = (page: Page) => page.evaluate(() => window.scrollY);
const toBottom = (page: Page) => page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
const toTop = (page: Page) => page.evaluate(() => window.scrollTo(0, 0));
/** 화면이 두 번 그려질 때까지. 그 사이에 IntersectionObserver가 알린다. */
const painted = (page: Page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

/** 첫 12개의 끝이 미리 불러오는 거리보다 멀게 화면을 낮춘다. 안 그러면 높은 화면에서는 내리기 전에 다음 쪽을 부른다. */
const lowerWindow = (page: Page) => page.setViewportSize({ width: page.viewportSize()!.width, height: 500 });

const number = (n: number) => `글 ${String(n).padStart(2, "0")}`;

/** "글 01"부터 저장한다. 목록에는 번호가 큰 글이 먼저 나온다. */
async function savePosts(page: Page, count: number) {
  const writing = await writer(page);
  const ids: string[] = [];
  for (let n = 1; n <= count; n++) ids.push(await writing.savePost({ title: number(n) }));
  return { ...writing, idOf: (n: number) => ids[n - 1]! };
}

/** 이어 불러오는 요청을 세어 둔다. */
function moreRequests(page: Page) {
  const urls: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/api/posts" && request.method() === "GET") urls.push(url.search);
  });
  return urls;
}

const isMore = (url: URL) => url.pathname === "/api/posts" && url.searchParams.has("cursor");

async function apiOrigin(page: Page) {
  return new URL((await page.request.get("/api/health")).url()).origin;
}

async function createBoard(page: Page, name: string): Promise<Board> {
  await login(page);
  const res = await page.request.post("/api/boards", { data: { name, showPins: false }, headers: { origin: await apiOrigin(page) } });
  expect(res.status()).toBe(201);
  return (await res.json()) as Board;
}

function sql(statement: string, ...params: string[]) {
  const database = openDb(resolve(fileURLToPath(new URL("../.e2e-data", import.meta.url)), "ols.db"));
  try {
    return database.prepare(statement).all(...params) as { id: string }[];
  } finally {
    database.close();
  }
}

test("탭은 전체와 게시판, 관리에서 정한 순서", async ({ page }) => {
  const travel = await createBoard(page, "여행");
  const order = [travel.id, ...sql("SELECT id FROM boards WHERE id <> ? ORDER BY position", travel.id).map((row) => row.id).reverse()];
  const res = await page.request.put("/api/boards", { data: { order }, headers: { origin: await apiOrigin(page) } });
  expect(res.status()).toBe(200);
  await page.context().clearCookies();

  await page.goto("/blog");
  await expect(page).toHaveTitle("OLS · 블로그");
  await expect(tabs(page)).toHaveText(["전체", "여행", "일상", "데이트"]);
  await expect(tabs(page).first()).toHaveAttribute("aria-current", "page");
  await expect(behind(page).locator("[aria-current]")).toHaveCount(1);
});

test("게시판을 누르면 그 글만", async ({ page }) => {
  const { savePost, dailyBoard } = await writer(page);
  await savePost({ title: "데이트 글" });
  await savePost({ title: "일상 글", boardId: dailyBoard, place: null });

  await page.goto("/blog");
  await expect(rows(page)).toHaveCount(2);
  await expect(rowOf(page, "데이트 글")).toContainText("2024.05.05 · 서울숲 · 데이트");
  // 장소가 없으면 그 칸을 뺀다.
  await expect(rowOf(page, "일상 글")).toContainText("2024.05.05 · 일상");

  await tabs(page).getByText("데이트", { exact: true }).click();
  await expect(page).toHaveURL("/blog/date");
  await expect(page).toHaveTitle("OLS · 데이트");
  await expect(rows(page).getByRole("link")).toHaveText(["데이트 글"]);
  await expect(tabs(page).getByText("데이트", { exact: true })).toHaveAttribute("aria-current", "page");
  await expect(behind(page).locator("[aria-current]")).toHaveCount(1);

  await tabs(page).getByText("전체", { exact: true }).click();
  await expect(page).toHaveURL("/blog");
  await expect(rows(page)).toHaveCount(2);
});

test("게시판의 글도 끝까지 내리면 그 게시판 글만 이어서 불러온다", async ({ page }) => {
  const { savePost, dailyBoard } = await savePosts(page, 13);
  await savePost({ title: "일상 글", boardId: dailyBoard });

  await page.goto("/blog/date");
  await expect(rows(page)).toHaveCount(12);
  await toBottom(page);
  await expect(rows(page)).toHaveCount(13);
  await expect(rowOf(page, "일상 글")).toHaveCount(0);
});

test("없는 게시판은 404", async ({ page }) => {
  const res = await page.goto("/blog/nothing");
  expect(res!.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "찾는 화면이 없어요" })).toBeVisible();
});

test("끝까지 내리면 이어서 불러온다", async ({ page, request }) => {
  await savePosts(page, 14);

  // 첫 12개는 서버가 보낸 HTML에 있다.
  const html = await (await request.get("/blog")).text();
  for (let n = 3; n <= 14; n++) expect(html).toContain(number(n));
  expect(html).not.toContain(number(2));

  await lowerWindow(page);
  const requests = moreRequests(page);
  await page.goto("/blog");
  await expect(rows(page)).toHaveCount(12);
  await painted(page);
  expect(requests).toEqual([]);

  await toBottom(page);
  await expect(rows(page)).toHaveCount(14);
  await expect(rows(page).getByRole("link")).toHaveText(Array.from({ length: 14 }, (_, i) => number(14 - i)));

  // 마지막 쪽 뒤에는 더 부르지 않는다.
  await toTop(page);
  await painted(page);
  await toBottom(page);
  await painted(page);
  expect(requests).toHaveLength(1);
  await expect(more(page)).toHaveCount(0);
});

test("불러오는 동안에는 알리고, 두 번 부르지 않는다", async ({ page }) => {
  await savePosts(page, 14);
  let release = () => {};
  const released = new Promise<void>((done) => (release = done));
  await page.route(isMore, async (route) => {
    await released;
    await route.fallback();
  });
  const requests = moreRequests(page);
  await lowerWindow(page);
  await page.goto("/blog");
  const status = behind(page).getByRole("status");
  await expect(status).toHaveText("");

  await toBottom(page);
  await expect(status).toHaveText("불러오는 중");
  await toTop(page);
  await painted(page);
  await toBottom(page);
  await painted(page);
  expect(requests).toHaveLength(1);

  release();
  await expect(rows(page)).toHaveCount(14);
  await expect(status).toHaveText("");
});

test("불러오지 못하면 '더 보기'를 누르면 이어진다", async ({ page }) => {
  await savePosts(page, 14);
  await page.route(isMore, (route) => route.fulfill({ status: 500, json: { error: "시험" } }));
  const requests = moreRequests(page);
  await page.goto("/blog");
  await toBottom(page);

  await expect(more(page)).toBeVisible();
  await expect(behind(page).getByRole("alert")).toHaveText("글을 더 불러오지 못했어요.");
  await expect(rows(page)).toHaveCount(12);
  // 실패한 뒤에는 저절로 다시 부르지 않는다.
  await toTop(page);
  await painted(page);
  await toBottom(page);
  await painted(page);
  expect(requests).toHaveLength(1);

  await page.unroute(isMore);
  await more(page).click();
  await expect(rows(page)).toHaveCount(14);
  await expect(more(page)).toHaveCount(0);
  await expect(behind(page).getByRole("alert")).toHaveCount(0);
});

test("답이 오지 않으면 기다리다 그만두고, '더 보기'로 다시 받을 수 있다", async ({ page }) => {
  await savePosts(page, 14);
  await page.route(isMore, () => {});
  const requests = moreRequests(page);
  await page.clock.install();
  await page.goto("/blog");
  await toBottom(page);
  await expect(behind(page).getByRole("status")).toHaveText("불러오는 중");
  await expect.poll(() => requests.length).toBe(1);
  await page.clock.fastForward(15_000);
  await expect(more(page)).toBeVisible();
  await expect(behind(page).getByRole("status")).toHaveText("");

  await page.unroute(isMore);
  await more(page).click();
  await expect(rows(page)).toHaveCount(14);
  await expect(more(page)).toHaveCount(0);
});

test("글을 열었다 닫아도 불러온 만큼과 위치가 그대로", async ({ page }) => {
  await savePosts(page, 14);
  await page.goto("/blog");
  await toBottom(page);
  await expect(rows(page)).toHaveCount(14);
  const requests = moreRequests(page);

  // 줄 어디를 눌러도 열린다.
  const row = rowOf(page, number(1));
  await row.scrollIntoViewIfNeeded();
  const before = await scrollY(page);
  expect(before).toBeGreaterThan(0);
  await row.click({ position: { x: 20, y: 20 } });
  await expect(shell(page).getByRole("heading", { level: 1 })).toHaveText(number(1));

  await shell(page).getByRole("button", { name: "닫기" }).click();
  await expect(shell(page)).toBeHidden();
  await expect(page).toHaveURL("/blog");
  await expect(rows(page)).toHaveCount(14);
  expect(await scrollY(page)).toBe(before);
  await expect(row.getByRole("link")).toBeFocused();
  expect(requests).toEqual([]);
});

test("내려서 불러온 글을 지우면 목록에서 빠지고 위치는 그대로", async ({ page }) => {
  const { idOf } = await savePosts(page, 30);
  await lowerWindow(page);
  await page.goto("/blog");
  await toBottom(page);
  await expect(rows(page)).toHaveCount(24);

  const link = rowOf(page, number(17)).getByRole("link");
  await link.scrollIntoViewIfNeeded();
  const before = await scrollY(page);
  await link.click();
  await expect(shell(page).getByRole("heading", { level: 1 })).toHaveText(number(17));

  // 그 사이에 불러온 글 하나가 고쳐졌다.
  sql("UPDATE posts SET title = ? WHERE id = ?", "고친 글", idOf(18));
  const requests = moreRequests(page);
  await shell(page).getByRole("button", { name: "삭제" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "삭제" }).click();

  await expect(shell(page)).toBeHidden();
  await expect(rowOf(page, number(17))).toHaveCount(0);
  await expect(rowOf(page, "고친 글")).toHaveCount(1);
  // 보이던 만큼 다시 채운다: 지운 자리에 다음 글이 하나 올라온다.
  await expect(rows(page)).toHaveCount(24);
  await expect(rows(page).last().getByRole("link")).toHaveText(number(6));
  expect(await scrollY(page)).toBe(before);
  expect(requests).toHaveLength(1);
});

test("지운 뒤에 다시 불러오지 못하면 '더 보기'로 다시 맞춘다", async ({ page }) => {
  await savePosts(page, 14);
  await page.goto("/blog");
  await toBottom(page);
  await expect(rows(page)).toHaveCount(14);
  await rowOf(page, number(1)).getByRole("link").click();
  await expect(shell(page).getByRole("heading", { level: 1 })).toHaveText(number(1));

  await page.route(isMore, (route) => route.abort());
  await shell(page).getByRole("button", { name: "삭제" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "삭제" }).click();
  await expect(shell(page)).toBeHidden();
  // 첫 쪽만으로 줄어들어 위치를 잃지 않게, 보이던 목록을 둔다.
  await expect(more(page)).toBeVisible();
  await expect(rows(page)).toHaveCount(14);

  await page.unroute(isMore);
  await more(page).click();
  await expect(rows(page)).toHaveCount(13);
  await expect(rowOf(page, number(1))).toHaveCount(0);
  await expect(more(page)).toHaveCount(0);
});

test("날씨를 안 고른 글은 칩이 없다", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost({ title: "맑지 않은 글", weather: "rain", temp: 6.4, time: "night" });
  await savePost({ title: "온도 없는 글", weather: "snow", time: "day" });
  await savePost({ title: "날씨 없는 글" });

  await page.goto("/blog");
  const chip = (name: string) => rowOf(page, name).locator(".ols-chip");
  await expect(chip("날씨 없는 글")).toHaveCount(0);
  await expect(chip("맑지 않은 글")).toHaveText("비 · 밤 6°");
  await expect(chip("맑지 않은 글").getByText("비 · 밤")).toHaveClass("ols-sr");
  await expect(chip("온도 없는 글")).toHaveText("눈 · 낮");
});

test("글쓰기와 관리는 로그인했을 때만", async ({ page }) => {
  await page.goto("/blog");
  const header = behind(page).getByRole("banner");
  await expect(header.getByRole("link", { name: "OLS" })).toHaveAttribute("href", "/");
  await expect(header.getByRole("link", { name: "지도로" })).toHaveAttribute("href", "/");
  await expect(header.getByRole("link", { name: "글쓰기" })).toHaveCount(0);
  await expect(header.getByRole("link", { name: "관리" })).toHaveCount(0);
  await expect(behind(page).getByRole("link", { name: "로그인" })).toBeVisible();
  await expect(behind(page).getByRole("link", { name: "Open-Meteo" })).toBeVisible();

  await login(page);
  await page.reload();
  await expect(header.getByRole("link", { name: "글쓰기" })).toHaveAttribute("href", "/write");
  await expect(header.getByRole("link", { name: "관리" })).toHaveAttribute("href", "/manage");

  await behind(page).getByRole("button", { name: "로그아웃" }).click();
  await expect(header.getByRole("link", { name: "글쓰기" })).toHaveCount(0);
});

test("글이 없으면 '아직 글이 없어요'", async ({ page }) => {
  const requests = moreRequests(page);
  for (const path of ["/blog", "/blog/date"]) {
    await page.goto(path);
    await expect(behind(page).getByText("아직 글이 없어요")).toBeVisible();
    await expect(rows(page)).toHaveCount(0);
  }
  await painted(page);
  expect(requests).toEqual([]);
});

/** 문서가 옆으로 넘치지 않고, 상자들이 화면 안에 있다. */
async function expectNoOverflow(page: Page) {
  const outside = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const boxes = [...document.querySelectorAll(".post-behind article, .post-behind article *, .post-behind header")];
    return {
      document: document.documentElement.scrollWidth - width,
      boxes: boxes.filter((box) => !box.closest("nav, .ols-sr") && box.getBoundingClientRect().right > width + 0.5).map((box) => box.outerHTML.slice(0, 80)),
    };
  });
  expect(outside).toEqual({ document: 0, boxes: [] });
}

test("탭이 많아도 가로로 넘치지 않는다", async ({ page }) => {
  let last: Board | undefined;
  for (let n = 1; n <= 8; n++) last = await createBoard(page, `게시판 이름 ${n}`);

  // 넓은 화면에서도 제목과 링크는 찌그러지지 않는다.
  await page.goto("/blog");
  const height = async (name: string) => (await behind(page).getByRole("banner").getByRole("link", { name }).boundingBox())!.height;
  expect(await height("OLS")).toBeLessThan(45);
  expect(await height("지도로")).toBeLessThan(45);

  await page.setViewportSize({ width: 360, height: 664 });
  await page.goto(`/blog/${last!.slug}`);
  await expect(tabs(page)).toHaveCount(11);
  const row = behind(page).getByRole("navigation", { name: "게시판" });
  expect(await row.evaluate((nav) => nav.scrollWidth > nav.clientWidth)).toBe(true);
  // 지금 탭은 밀어서 보이게 한다.
  await expect(row.locator("[aria-current=page]")).toBeInViewport({ ratio: 1 });
  expect(await scrollY(page)).toBe(0);
  await expectNoOverflow(page);
});

test("긴 제목과 긴 낱말도 360px에서 넘치지 않는다", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 664 });
  const { savePost } = await writer(page);
  const board = await createBoard(page, "아주긴게시판이름".repeat(3).slice(0, 20));
  const long = "supercalifragilisticexpialidocious".repeat(3);
  await savePost({
    boardId: board.id,
    title: long.slice(0, 100),
    weather: "partly",
    temp: -12,
    time: "sunset",
    place: { name: long.slice(0, 100), lat: 37, lng: 127 },
    blocks: [{ id: "t", type: "text", runs: [{ text: long }] }],
  });
  await savePost({ title: "가".repeat(100), weather: "cloudy" });

  await page.goto("/blog");
  await expect(rows(page)).toHaveCount(2);
  await expectNoOverflow(page);
  for (const row of await rows(page).all()) expect((await row.boundingBox())!.height).toBeLessThan(150);
});
