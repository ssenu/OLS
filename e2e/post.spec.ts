import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import type { Block, Song } from "../src/lib/types";
import { openDb } from "../src/server/db";
import { collectPageErrors, login, mockBrowserServices, openHome, resetData, row, settle, writer } from "./helpers";

// 스크롤바가 자리를 차지하는 PC에서도 뒤쪽 화면이 밀리지 않는지 보려고, Playwright가 숨기는 스크롤바를 보이게 둔다.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

let pageErrors: Error[];
test.beforeEach(async ({ page }) => {
  await mockBrowserServices(page);
  resetData();
  pageErrors = collectPageErrors(page);
});
test.afterEach(() => expect(pageErrors).toEqual([]));
test.afterAll(() => resetData());

const song: Song = { videoId: "abcdefghijk", title: "비도 오고 그래서", artist: "헤이즈", start: null, end: null };

const text = (id: string, ...parts: string[]): Block => ({ id, type: "text", runs: parts.map((part) => ({ text: part })) });
const photo = (id: string, photoId: string, caption = ""): Block => ({ id, type: "photo", photoId, caption });

const shell = (page: Page) => page.locator(".post-shell");
const behind = (page: Page) => page.locator(".post-behind");
const title = (page: Page) => shell(page).getByRole("heading", { level: 1 });
const closeButton = (page: Page) => shell(page).getByRole("button", { name: "닫기" });
const article = (page: Page) => shell(page).getByRole("article");
/** 글 맨 아래의 "이전 글", "다음 글" */
const neighbor = (page: Page, label: "이전 글" | "다음 글", name = "") => shell(page).getByRole("link", { name: new RegExp(`^${label}\\s*${name}`) });

async function expectOpen(page: Page, name: string) {
  await expect(title(page)).toHaveText(name);
  await expect(title(page)).toBeInViewport();
  await expect(behind(page)).toHaveJSProperty("inert", true);
}

async function expectClosed(page: Page) {
  await expect(title(page)).toHaveCount(0);
  await expect(shell(page)).toBeHidden();
  await expect(behind(page)).toHaveJSProperty("inert", false);
}

async function openFromHome(page: Page, name: string) {
  await openHome(page);
  await row(page, name).click();
  await expectOpen(page, name);
}

/** url에 맞는 요청을 release를 부를 때까지 붙들어 둔다. */
async function hold(page: Page, url: string | ((url: URL) => boolean)) {
  let release = () => {};
  const released = new Promise<void>((done) => (release = done));
  await page.route(url, async (route) => {
    await released;
    await route.fallback();
  });
  return release;
}

test.describe("공유 링크", () => {
  const kakaoTalk = "facebookexternalhit/1.1; kakaotalk-scrap/1.0; +https://devtalk.kakao.com/t/scrap/33984";

  for (const agent of [undefined, kakaoTalk])
    test(`본문이 서버에서 그려지고 미리보기 정보가 있다 (${agent ? "카카오톡" : "브라우저"})`, async ({ page, request, baseURL }) => {
      const { savePost, savePhoto } = await writer(page);
      const photoId = await savePhoto(400, 300);
      const id = await savePost({ title: "비 오는 날 전시회", blocks: [text("t", "우산 하나를 같이 쓰고\n", "걸었다."), photo("p", photoId)] });

      const res = await request.get(`/post/${id}`, agent ? { headers: { "user-agent": agent } } : {});
      expect(res.status()).toBe(200);
      const html = await res.text();
      expect(html).toContain("우산 하나를 같이 쓰고");
      const head = html.slice(0, html.indexOf("</head>"));
      expect(head).toContain("<title>비 오는 날 전시회</title>");
      for (const [name, content] of [
        ["og:title", "비 오는 날 전시회"],
        ["og:description", "우산 하나를 같이 쓰고 걸었다."],
        ["og:type", "article"],
        ["og:url", `${baseURL}/post/${id}`],
        ["og:image", `${baseURL}/photos/${photoId}-view.webp`],
        ["og:image:width", "400"],
        ["og:image:height", "300"],
      ]) {
        expect(head).toContain(`<meta property="${name}" content="${content}"/>`);
      }
      expect(head).toContain('<meta name="description" content="우산 하나를 같이 쓰고 걸었다."/>');
      // 쓴 사람의 계정은 화면에도, 화면에 딸려 오는 자료에도 없다.
      expect(html).not.toContain("e2e-one");
    });

  test("사진이 없는 글의 미리보기에는 그림이 없다", async ({ page, request }) => {
    const { savePost } = await writer(page);
    const html = await (await request.get(`/post/${await savePost()}`)).text();
    expect(html).toContain('og:title" content="함께 걸은 날"');
    expect(html).not.toContain("og:image");
  });

  test("닫으면 첫 화면. 뒤로 가서 다시 닫아도 사이트를 떠나지 않는다", async ({ page }) => {
    const { savePost } = await writer(page);
    const shared = await savePost({ title: "공유한 글" });
    await savePost({ title: "다른 글" });

    await page.goto(`/post/${shared}`);
    await expectOpen(page, "공유한 글");
    await closeButton(page).click();
    await expect(page).toHaveURL("/");
    await expectClosed(page);

    // 첫 화면에서 연 글은 첫 화면으로 닫힌다.
    await row(page, "다른 글").click();
    await expectOpen(page, "다른 글");
    await closeButton(page).click();
    await expectClosed(page);

    await page.goBack();
    await expectOpen(page, "공유한 글");
    await closeButton(page).click();
    await expect(page).toHaveURL("/");
    await expectClosed(page);
  });

  test("다음 글로 넘긴 뒤 닫아도 첫 화면", async ({ page }) => {
    const { savePost } = await writer(page);
    const shared = await savePost({ title: "공유한 글" });
    await savePost({ title: "다음 글이에요" });
    await page.goto(`/post/${shared}`);
    await neighbor(page, "다음 글").click();
    await expectOpen(page, "다음 글이에요");
    await closeButton(page).click();
    await expect(page).toHaveURL("/");
    await expectClosed(page);
  });
});

test("없는 글은 404이고, 닫으면 첫 화면", async ({ page, request }) => {
  expect((await request.get("/post/nothing-here")).status()).toBe(404);
  await page.goto("/post/nothing-here");
  await expectOpen(page, "찾는 글이 없어요");
  await closeButton(page).click();
  await expect(page).toHaveURL("/");
  await expectClosed(page);
});

test("그 사이 지워진 글을 목록에서 열어도 보던 목록으로 돌아온다", async ({ page }) => {
  const { savePost } = await writer(page);
  const id = await savePost({ title: "곧 지워질 글" });
  await savePost({ title: "남을 글" });
  await openHome(page, "?from=here");
  // PostShell이 새로 만들어지면 그 안의 노래가 끊긴다.
  const sameShell = await shell(page).elementHandle();
  const origin = new URL(page.url()).origin;
  expect((await page.request.delete(`/api/posts/${id}`, { headers: { origin } })).status()).toBe(204);

  await row(page, "곧 지워질 글").click();
  await expectOpen(page, "찾는 글이 없어요");
  await closeButton(page).click();
  await expect(page).toHaveURL("/?from=here");
  await expectClosed(page);
  await row(page, "남을 글").click();
  await expectOpen(page, "남을 글");
  expect(await sameShell!.evaluate((el) => el.isConnected)).toBe(true);
});

/** 글이 열린 동안 뒤쪽 문서에 거는 CSS. WebKit은 overflow가 바뀌면 화면이 옮겨 가다 죽어서(post.css) 스크롤바만 감춘다. */
const lockOf = (browser: string): [string, string] => (browser === "webkit" ? ["scrollbar-width", "none"] : ["overflow-y", "hidden"]);

test("목록에서 열고 뒤로 가면 보던 자리", async ({ page, browserName }, info) => {
  const { savePost } = await writer(page);
  for (let n = 1; n <= 12; n++) await savePost({ title: `${n}번째 글`, blocks: [text("t", "긴 글\n".repeat(60))] });
  await openHome(page);
  const link = row(page, "1번째 글");
  // 글꼴이 늦게 오면 목록의 높이가 바뀐다.
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const place = () =>
    link.evaluate((el) => {
      const { x, y, width } = el.getBoundingClientRect();
      return { x, y, width, scrollY: window.scrollY };
    });
  const before = await place();
  expect(before.scrollY).toBeGreaterThan(100);

  for (const close of [() => page.goBack(), () => closeButton(page).click(), () => page.keyboard.press("Escape")]) {
    await link.click();
    await expectOpen(page, "1번째 글");
    // 열려 있는 동안에도 뒤쪽은 옆으로도 위아래로도 움직이지 않는다.
    expect(await place()).toEqual(before);
    await expect(page.locator("html")).toHaveCSS(...lockOf(browserName));
    if (info.project.name === "pc") {
      await settle(page);
      await page.mouse.move(640, 400);
      for (const delta of [-400, 20_000, 400]) await page.mouse.wheel(0, delta);
      await expect.poll(() => shell(page).locator(".post-scroller").evaluate((el) => el.scrollTop)).toBeGreaterThan(1000);
      expect(await place()).toEqual(before);
    }
    await close();
    await expect(page).toHaveURL("/");
    await expectClosed(page);
    expect(await place()).toEqual(before);
    await settle(page);
  }
});

test("이전/다음으로 넘기면 맨 위부터 보이고, 닫으면 처음 열었던 화면에서 마지막에 읽은 글", async ({ page }) => {
  const { savePost } = await writer(page);
  for (const name of ["첫째 글", "둘째 글", "셋째 글"]) await savePost({ title: name, blocks: [text("t", "긴 글\n".repeat(60))] });
  await openFromHome(page, "첫째 글");
  await expect(neighbor(page, "이전 글")).toHaveCount(0);

  await neighbor(page, "다음 글", "둘째 글").click();
  await expectOpen(page, "둘째 글");
  await expect(title(page)).toBeFocused();
  expect(await shell(page).locator(".post-scroller").evaluate((el) => el.scrollTop)).toBe(0);
  await expect(neighbor(page, "이전 글", "첫째 글")).toHaveCount(1);

  await neighbor(page, "다음 글", "셋째 글").click();
  await expectOpen(page, "셋째 글");
  await expect(neighbor(page, "다음 글")).toHaveCount(0);

  await closeButton(page).click();
  await expect(page).toHaveURL("/");
  await expectClosed(page);
  await expect(row(page, "셋째 글")).toBeFocused();
});

test("Escape로 닫힌다. 열리면 글로, 닫으면 눌렀던 곳으로 초점이 간다", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost({ title: "첫째 글" });
  await savePost({ title: "둘째 글" });
  await openFromHome(page, "첫째 글");
  await expect(title(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL("/");
  await expectClosed(page);
  await expect(row(page, "첫째 글")).toBeFocused();

  // 키보드로 열고, 앞으로 가기로 다시 열어도 같다.
  await row(page, "둘째 글").focus();
  await page.keyboard.press("Enter");
  await expectOpen(page, "둘째 글");
  await page.goBack();
  await expectClosed(page);
  await page.goForward();
  await expectOpen(page, "둘째 글");
  await expect(title(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL("/");
  await expect(row(page, "둘째 글")).toBeFocused();
});

test("새로고침한 뒤에 닫아도 열기 전의 화면", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost({ title: "첫째 글" });
  await openHome(page, "?from=here");
  await row(page, "첫째 글").click();
  await expectOpen(page, "첫째 글");
  await page.reload();
  await expectOpen(page, "첫째 글");
  await closeButton(page).click();
  await expect(page).toHaveURL("/?from=here");
  await expectClosed(page);
});

test("닫는 중에 앞으로 가기로 돌아온 글도 다시 닫을 수 있다", async ({ page }) => {
  const { savePost } = await writer(page);
  const id = await savePost({ title: "첫째 글" });
  await openHome(page, "?from=here");
  await row(page, "첫째 글").click();
  await expectOpen(page, "첫째 글");
  // 새로고침하면 목록을 서버에서 다시 받아야 해서, 닫는 데 시간이 걸린다.
  await page.reload();
  await expect(title(page)).toBeFocused();
  const release = await hold(page, (url) => url.searchParams.has("_rsc"));
  await closeButton(page).click();
  await expect(page).toHaveURL("/?from=here");
  await expectOpen(page, "첫째 글");
  await page.goForward();
  await expect(page).toHaveURL(`/post/${id}`);
  release();

  await closeButton(page).click();
  await expect(page).toHaveURL("/?from=here");
  await expectClosed(page);
});

test("다른 화면에 다녀와도 글이 놓이는 상자는 같은 요소다", async ({ page }) => {
  // 이 안의 노래 플레이어가 끊기지 않아야 한다. 새로고침하지 않고 앱 안에서만 옮겨 다닌다.
  const { savePost } = await writer(page);
  await savePost({ title: "첫째 글" });
  await page.context().clearCookies();
  await page.goto("/");
  const boxes = await Promise.all([".post-shell", ".post-scroller"].map((name) => page.locator(name).elementHandle()));
  const expectSame = async () => {
    for (const box of boxes) expect(await box!.evaluate((el) => document.querySelector(`.${el.className}`) === el)).toBe(true);
  };

  await behind(page).getByRole("link", { name: "로그인" }).click();
  await expect(page.getByLabel("아이디")).toBeVisible();
  await expectSame();
  await page.goBack();
  await login(page);

  await row(page, "첫째 글").click();
  await expectOpen(page, "첫째 글");
  await expectSame();
  await closeButton(page).click();
  await expectClosed(page);

  await page.evaluate(() => (window as unknown as { next: { router: { push(url: string): void } } }).next.router.push("/manage"));
  await expect(page).toHaveURL("/manage");
  await expectSame();
  await page.goBack();
  await expect(page).toHaveURL("/");
  await expectSame();
});

test("빠르게 여러 번 여닫고 넘겨도 맞는 화면이 남고 그대로 쓸 수 있다", async ({ page }) => {
  const { savePost } = await writer(page);
  for (const name of ["첫째 글", "둘째 글", "셋째 글"]) await savePost({ title: name });
  await openHome(page, "?from=here");
  for (const name of ["첫째 글", "둘째 글", "셋째 글", "첫째 글"]) {
    await row(page, name).click();
    // 두 번 눌러도 두 화면 뒤로 가지 않는다.
    await closeButton(page).evaluate((button: HTMLElement) => {
      button.click();
      button.click();
    });
  }
  await expect(page).toHaveURL("/?from=here");
  await expectClosed(page);

  await row(page, "첫째 글").click();
  await neighbor(page, "다음 글").click();
  await neighbor(page, "다음 글", "셋째 글").click();
  await expectOpen(page, "셋째 글");
  for (let n = 0; n < 3; n++) await page.keyboard.press("Escape");
  await expect(page).toHaveURL("/?from=here");
  await expectClosed(page);

  await row(page, "둘째 글").click();
  await expectOpen(page, "둘째 글");
});

test("위에서부터 날짜, 해와 요일, 장소, 날씨, 노래, 제목, 본문. 지도는 없다", async ({ page }) => {
  const { savePost } = await writer(page);
  const id = await savePost({ title: "비 오는 날 전시회", weather: "rain", temp: 6.4, time: "night", date: "2026-11-23", song, blocks: [text("t", "우산 하나를 같이 쓰고 걸었다.")] });
  await page.goto(`/post/${id}`);
  await expect(article(page).getByRole("img", { name: "11월 23일, 비" })).toBeVisible();
  await expect(article(page).locator(".date .mark")).toHaveAttribute("data-weather", "rain");

  // 읽는 순서. 시간대는 저장만 하고 보여 주지 않는다.
  const shown = await article(page).locator(".col").innerText();
  const order = ["11", "23", "2026년 월요일", "서울숲", "비 6°", "비도 오고 그래서", "헤이즈", "비 오는 날 전시회", "우산 하나를", "Open-Meteo"].map((part) => shown.indexOf(part));
  expect(order).not.toContain(-1);
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(shown).not.toContain("밤");

  await expect(article(page).locator("canvas")).toHaveCount(0);
  await expect(article(page).getByRole("link", { name: "OpenFreeMap" })).toHaveCount(0);
  await expect(article(page).getByRole("link", { name: "Open-Meteo" })).toHaveAttribute("href", "https://open-meteo.com/");
});

test("가운데 한 줄: PC는 화면의 절반이고 560~760px, 폰은 좌우에 20px만 남긴다", async ({ page }, info) => {
  const { savePost } = await writer(page);
  await page.goto(`/post/${await savePost({ title: "짧은 글" })}`);
  const column = async () => {
    const { x, width } = (await article(page).locator(".col h1").boundingBox())!;
    return [Math.round(x), Math.round(width)];
  };
  if (info.project.name === "pc") {
    for (const [width, half] of [[768, 560], [1280, 640], [1366, 683], [1920, 760]] as const) {
      await page.setViewportSize({ width, height: 800 });
      const [x, w] = await column();
      expect(w).toBeCloseTo(half, -0.5);
      expect(Math.abs(x! - (width - half) / 2)).toBeLessThan(12);
    }
    return;
  }
  expect(await column()).toEqual([20, 320]);
  // 짧은 글도 조금은 스크롤된다. 그래야 iOS에서 뒤쪽 화면이 대신 끌려가지 않는다.
  expect(await shell(page).locator(".post-scroller").evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0);
});

test("굵게, 줄바꿈, 소제목, 구분선, 사진 설명, 사진 나란히", async ({ page }, info) => {
  const { savePost, savePhoto } = await writer(page);
  const [wide, tall, square] = [await savePhoto(640, 400), await savePhoto(300, 500), await savePhoto(200, 200)];
  const id = await savePost({
    title: "조각 모음",
    blocks: [
      { id: "a", type: "text", runs: [{ text: "첫 줄은 " }, { text: "굵은 글", bold: true }, { text: "\n둘째 줄" }] },
      photo("b", wide, "창가 자리에서"),
      { id: "c", type: "pair", photoIds: [tall, square] },
      { id: "d", type: "divider" },
      { id: "e", type: "heading", text: "돌아오는 길" },
      { id: "f", type: "text", runs: [] },
      photo("g", tall),
    ],
  });
  await page.goto(`/post/${id}`);
  const body = article(page).locator(".body");
  const shown = await body.innerText();
  const order = ["첫 줄은 굵은 글\n둘째 줄", "창가 자리에서", "돌아오는 길"].map((part) => shown.indexOf(part));
  expect(order).not.toContain(-1);
  expect(order).toEqual([...order].sort((a, b) => a - b));

  await expect(body.locator("strong")).toHaveText("굵은 글");
  await expect(body.getByRole("heading", { level: 2 })).toHaveText("돌아오는 길");
  await expect(body.getByRole("separator")).toBeVisible();
  // 빈 글 조각은 자리를 차지하지 않는다.
  await expect(body.locator(".text")).toHaveCount(1);

  const images = body.getByRole("img");
  await expect(images).toHaveCount(4);
  expect(await images.evaluateAll((all: HTMLImageElement[]) => all.map((img) => [img.alt, img.loading]))).toEqual([
    ["창가 자리에서", "lazy"],
    ["사진", "lazy"],
    ["사진", "lazy"],
    ["사진", "lazy"],
  ]);
  const box = async (n: number) => (await images.nth(n).boundingBox())!;
  const column = (await article(page).locator("h1").boundingBox())!;
  const first = await box(0);
  expect(first.width / first.height).toBeCloseTo(640 / 400, 1);
  // 폰에서는 사진이 화면 끝까지 닿는다.
  if (info.project.name === "phone") expect([first.x, first.width]).toEqual([0, 360]);
  else expect([first.x, first.width]).toEqual([column.x, column.width]);

  // 나란히 놓인 두 장은 너비도 높이도 같고, 긴 쪽에 맞춘다.
  const [left, right] = [await box(1), await box(2)];
  expect(left.y).toBeCloseTo(right.y, 0);
  expect(left.width).toBeCloseTo(right.width, 0);
  expect(left.height).toBeCloseTo(right.height, 0);
  expect(left.width / left.height).toBeCloseTo(300 / 500, 1);
  expect(left.x + left.width).toBeLessThan(right.x);

  // 세로 사진은 한 화면에 다 들어오고 가운데에 놓인다.
  const portrait = await box(3);
  expect(portrait.width / portrait.height).toBeCloseTo(300 / 500, 1);
  expect(portrait.height).toBeLessThanOrEqual(page.viewportSize()!.height * 0.85);
  expect(portrait.x + portrait.width / 2).toBeCloseTo(column.x + column.width / 2, 0);
});

test("사진이 늦게 와도 글이 밀리지 않는다. 사라진 사진은 조용히 빠진다", async ({ page }) => {
  const { savePost, savePhoto } = await writer(page);
  const [kept, lost] = [await savePhoto(640, 400), await savePhoto(300, 300)];
  const id = await savePost({
    title: "사진 글",
    blocks: [photo("a", kept), photo("b", lost, "사라진 사진의 설명"), { id: "c", type: "pair", photoIds: [lost, kept] }, text("t", "사진 아래의 글")],
  });
  const database = openDb(fileURLToPath(new URL("../.e2e-data/ols.db", import.meta.url)));
  database.prepare("DELETE FROM photos WHERE id = ?").run(lost);
  database.close();

  const release = await hold(page, "**/photos/*");
  await page.goto(`/post/${id}`, { waitUntil: "domcontentloaded" });
  const images = article(page).locator(".body").getByRole("img");
  await expect(images).toHaveCount(2);
  await expect(shell(page).getByText("사라진 사진의 설명")).toHaveCount(0);
  const below = shell(page).getByText("사진 아래의 글");
  const before = await below.boundingBox();
  expect(before!.y).toBeGreaterThan(400);
  release();
  for (const image of await images.all()) {
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(640);
  }
  expect(await below.boundingBox()).toEqual(before);
});

test("노래, 장소, 날씨가 없으면 그 자리도 없다. 기온만 없으면 날씨 이름만 나온다", async ({ page }) => {
  const { savePost, dailyBoard } = await writer(page);
  const id = await savePost({ title: "아무것도 없는 글", boardId: dailyBoard, place: null });
  await page.goto(`/post/${id}`);
  await expect(article(page).locator(".where > *")).toHaveText(["2024년 일요일"]);
  await expect(article(page).getByRole("img", { name: "5월 5일", exact: true })).toBeVisible();
  await expect(article(page).locator(".date .mark")).toHaveAttribute("data-weather", "none");
  await expect(article(page).locator(".song, .vid")).toHaveCount(0);
  await expect(neighbor(page, "이전 글")).toHaveCount(0);
  await expect(neighbor(page, "다음 글")).toHaveCount(0);

  await page.goto(`/post/${await savePost({ title: "기온 없는 글", weather: "snow" })}`);
  await expect(article(page).locator(".where > *")).toHaveText(["2024년 일요일", "서울숲", "눈"]);
});

test("이전 글과 다음 글은 사진, 제목, 날짜, 날씨와 함께 나오고 해를 넘어서도 이어진다", async ({ page }) => {
  const { savePost, savePhoto } = await writer(page);
  const cover = await savePhoto(400, 300);
  await savePost({ title: "섣달그믐", date: "2023-12-31", weather: "snow", temp: -3, blocks: [photo("p", cover)] });
  await savePost({ title: "가운데 글", date: "2024-05-05" });
  await savePost({ title: "이듬해 첫날", date: "2025-01-01", weather: "clear", temp: 2 });
  await openHome(page, "?year=2024");
  await row(page, "가운데 글").click();
  await expectOpen(page, "가운데 글");

  const [prev, next] = [neighbor(page, "이전 글", "섣달그믐"), neighbor(page, "다음 글", "이듬해 첫날")];
  await expect(prev.locator("img")).toHaveAttribute("src", `/photos/${cover}-thumb.webp`);
  await expect(prev.locator(".meta")).toHaveText("12월 31일눈 -3°");
  await expect(next.locator(".meta")).toHaveText("1월 1일맑음 2°");
  // 사진이 없으면 그날의 날씨 표시가 대신한다.
  await expect(next.locator(".none .mark")).toHaveAttribute("data-weather", "clear");
  const [left, right] = [(await prev.boundingBox())!, (await next.boundingBox())!];
  expect(left.y).toBeCloseTo(right.y, 0);
  expect(left.x + left.width).toBeLessThan(right.x);

  await prev.click();
  await expectOpen(page, "섣달그믐");
  // 하나만 있어도 다음 글은 오른쪽이다.
  await expect(neighbor(page, "이전 글")).toHaveCount(0);
  expect((await neighbor(page, "다음 글", "가운데 글").boundingBox())!.x).toBeCloseTo(right.x, 0);
});

test("X와 OLS는 보던 목록으로, 게시판은 그 게시판의 목록으로 간다", async ({ page }, info) => {
  const { savePost, dailyBoard } = await writer(page);
  await savePost({ title: "데이트 글", weather: "rain" });
  await savePost({ title: "일상 글", boardId: dailyBoard, place: null });
  for (const leave of [closeButton(page), shell(page).getByRole("link", { name: "첫 화면으로" })]) {
    await openHome(page, "?year=2024");
    await row(page, "데이트 글").click();
    await expectOpen(page, "데이트 글");
    // OLS의 O는 이 글의 날씨다.
    await expect(shell(page).locator(".logo .mark")).toHaveAttribute("data-weather", "rain");
    await leave.click();
    await expect(page).toHaveURL("/?year=2024");
    await expectClosed(page);
  }

  await row(page, "데이트 글").click();
  await expectOpen(page, "데이트 글");
  const boards = shell(page).getByRole("navigation", { name: "게시판" });
  if (info.project.name === "phone") {
    // 폰의 글 화면은 좁아서 OLS와 X만 있다.
    await expect(boards).toBeHidden();
    return;
  }
  await expect(boards.locator("[aria-current]")).toHaveText("데이트");
  await expect(boards.getByRole("link")).toHaveText(["전체", "데이트", "일상"]);
  await boards.getByRole("link", { name: "일상" }).click();
  await expect(page).toHaveURL(/\/\?board=daily/);
  await expectClosed(page);
  await expect(page.locator(".rows .item b")).toHaveText(["일상 글"]);
});

test("사진을 누르면 크게 보이고 다시 누르면 닫힌다. 옆으로 넘기는 버튼은 없다", async ({ page }) => {
  const { savePost, savePhoto } = await writer(page);
  const [first, second] = [await savePhoto(1600, 1000), await savePhoto(300, 500)];
  await savePost({ title: "사진 글", blocks: [photo("a", first, "창가 자리에서"), { id: "b", type: "pair", photoIds: [second, first] }] });
  await openFromHome(page, "사진 글");

  const thumb = shell(page).getByRole("img", { name: "창가 자리에서" });
  const view = page.getByRole("dialog", { name: "창가 자리에서" });
  await thumb.click();
  await expect(view).toBeVisible();
  const { width, height } = page.viewportSize()!;
  expect(await view.boundingBox()).toEqual({ x: 0, y: 0, width, height });
  await expect(view.locator("img")).toHaveAttribute("src", `/photos/${first}-view.webp`);
  await expect(view.getByRole("button")).toHaveCount(1);
  // X에 초점이 가면 누르지도 않은 X에 굵은 테두리가 생긴다.
  await expect(view).toBeFocused();
  await expect(view).toContainText("창가 자리에서");

  await view.locator("img").click();
  await expect(view).toHaveCount(0);

  await thumb.click();
  await view.getByRole("button", { name: "닫기" }).click();
  await expect(view).toHaveCount(0);

  // 나란히 놓여 잘려 보이던 사진도 크게 볼 때는 전체가 보인다.
  await shell(page).getByRole("img", { name: "사진", exact: true }).first().click();
  await expect(page.getByRole("dialog", { name: "사진", exact: true }).locator("img")).toHaveCSS("object-fit", "contain");
  await page.keyboard.down("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // 계속 누르고 있어도 사진만 닫히고 글은 그대로다.
  await page.keyboard.down("Escape");
  await page.keyboard.up("Escape");
  await expect(title(page)).toHaveText("사진 글");
  await expect(behind(page)).toHaveJSProperty("inert", true);
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL("/");
  await expectClosed(page);
});

test("로그인했을 때만 수정, 삭제가 보인다. 삭제는 한 번 더 묻는다", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost({ title: "남을 글" });
  const id = await savePost({ title: "지울 글" });
  await openFromHome(page, "지울 글");
  await expect(shell(page).getByRole("link", { name: "수정" })).toHaveAttribute("href", `/post/${id}/edit`);
  const remove = shell(page).getByRole("button", { name: "삭제" }).first();
  const dialog = page.getByRole("dialog");

  await remove.click();
  await expect(dialog).toContainText("되돌릴 수 없어요");
  await dialog.getByRole("button", { name: "취소" }).click();
  await expect(dialog).toHaveCount(0);

  await remove.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(title(page)).toHaveText("지울 글");

  // 실패하면 서버가 준 이유를 보여주고, 다시 할 수 있다.
  await page.route(`**/api/posts/${id}`, (route) => route.fulfill({ status: 500, json: { error: "문제가 생겼어요. 잠시 뒤에 다시 해 주세요." } }));
  await remove.click();
  await dialog.getByRole("button", { name: "삭제" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("문제가 생겼어요. 잠시 뒤에 다시 해 주세요.");
  await page.unroute(`**/api/posts/${id}`);
  await page.route(`**/api/posts/${id}`, (route) => route.abort());
  await dialog.getByRole("button", { name: "삭제" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("지우지 못했어요. 잠시 뒤에 다시 해 주세요.");
  await page.unroute(`**/api/posts/${id}`);

  await dialog.getByRole("button", { name: "삭제" }).click();
  await expect(page).toHaveURL("/");
  await expectClosed(page);
  await expect(row(page, "지울 글")).toHaveCount(0);
  await expect(row(page, "남을 글")).toBeVisible();
  expect((await page.request.get(`/post/${id}`)).status()).toBe(404);

  await page.context().clearCookies();
  await openFromHome(page, "남을 글");
  await expect(shell(page).getByRole("link", { name: "수정" })).toHaveCount(0);
  await expect(shell(page).getByRole("button", { name: "삭제" })).toHaveCount(0);
});

test("지우는 동안에는 확인 창을 닫을 수 없고, 못 지우면 그 이유가 보인다", async ({ page }) => {
  const { savePost } = await writer(page);
  const id = await savePost({ title: "지울 글" });
  await savePost({ title: "남는 글" });
  await openFromHome(page, "지울 글");
  await shell(page).getByRole("button", { name: "삭제" }).click();
  const dialog = page.getByRole("dialog");
  const expectLocked = async () => {
    await expect(dialog.getByRole("button", { name: "지우는 중…" })).toBeDisabled();
    await expect(dialog.getByRole("button", { name: "취소" })).toBeDisabled();
    // cancel만 막으면 세 번째에는 닫힌다.
    for (let n = 0; n < 3; n++) await page.keyboard.press("Escape");
    await expect(dialog).toBeVisible();
    await expect(title(page)).toHaveText("지울 글");
  };

  await page.route(`**/api/posts/${id}`, (route) => route.fulfill({ status: 500, json: { error: "문제가 생겼어요. 잠시 뒤에 다시 해 주세요." } }));
  let release = await hold(page, `**/api/posts/${id}`);
  await dialog.getByRole("button", { name: "삭제" }).click();
  await expectLocked();
  release();
  await expect(dialog.getByRole("alert")).toHaveText("문제가 생겼어요. 잠시 뒤에 다시 해 주세요.");
  await expect(dialog.getByRole("button", { name: "취소" })).toBeEnabled();
  await page.unroute(`**/api/posts/${id}`);

  release = await hold(page, `**/api/posts/${id}`);
  await dialog.getByRole("button", { name: "삭제" }).click();
  await expectLocked();
  release();
  await expect(page).toHaveURL("/");
  await expectClosed(page);
  await expect(row(page, "지울 글")).toHaveCount(0);
});

test("지우라고 했는데 답이 오지 않으면, 기다리다 알려주고 창을 놓아준다", async ({ page }) => {
  const { savePost } = await writer(page);
  const id = await savePost({ title: "지울 글" });
  // 그해에 글이 하나도 남지 않으면 주소가 다른 해로 바뀐다.
  await savePost({ title: "남는 글" });
  await page.clock.install();
  await openFromHome(page, "지울 글");
  await page.route(`**/api/posts/${id}`, () => {});
  const dialog = page.getByRole("dialog");
  const cancel = dialog.getByRole("button", { name: "취소" });
  await shell(page).getByRole("button", { name: "삭제" }).click();
  await dialog.getByRole("button", { name: "삭제" }).click();
  await expect(cancel).toBeDisabled();
  await page.clock.fastForward(30_000);
  await expect(dialog.getByRole("alert")).toHaveText("답이 오지 않아서 글이 지워졌는지 알 수 없어요. 이 화면을 새로고침해서 글이 남아 있는지 확인해 주세요.");
  await cancel.click();
  await expect(dialog).toHaveCount(0);
  await expect(title(page)).toHaveText("지울 글");

  await page.unroute(`**/api/posts/${id}`);
  await shell(page).getByRole("button", { name: "삭제" }).click();
  await dialog.getByRole("button", { name: "삭제" }).click();
  await expect(page).toHaveURL("/");
  await expectClosed(page);
});

test("지우는 사이 뒤로 가서 다른 글을 열면, 그 글은 그대로 열려 있다", async ({ page }) => {
  const { savePost } = await writer(page);
  const id = await savePost({ title: "지울 글" });
  await savePost({ title: "다른 글" });
  await openFromHome(page, "지울 글");
  await shell(page).getByRole("button", { name: "삭제" }).click();
  const release = await hold(page, `**/api/posts/${id}`);
  const sent = page.waitForRequest((request) => request.method() === "DELETE");
  await page.getByRole("dialog").getByRole("button", { name: "삭제" }).click();
  await sent;
  await page.goBack();
  await expectClosed(page);
  await row(page, "다른 글").click();
  await expectOpen(page, "다른 글");
  await expect(row(page, "지울 글")).toHaveCount(1);

  release();
  // 뒤쪽 목록에서는 빠지고, 보던 글은 그대로다.
  await expect(row(page, "지울 글")).toHaveCount(0);
  await expectOpen(page, "다른 글");
  await expect(neighbor(page, "이전 글")).toHaveCount(0);
  await closeButton(page).click();
  await expect(page).toHaveURL("/");
  await expectClosed(page);
});

test("뒤로 가는 중에 지우기가 끝나도 한 번만 뒤로 간다", async ({ page }) => {
  const { savePost } = await writer(page);
  const id = await savePost({ title: "지울 글" });
  await openHome(page, "?from=here");
  await row(page, "지울 글").click();
  await expectOpen(page, "지울 글");
  // 새로고침하면 목록을 서버에서 다시 받아야 해서, 뒤로 가는 데 시간이 걸린다.
  await page.reload();
  await shell(page).getByRole("button", { name: "삭제" }).click();
  const finishDelete = await hold(page, `**/api/posts/${id}`);
  const deleted = page.waitForResponse((response) => response.request().method() === "DELETE");
  await page.getByRole("dialog").getByRole("button", { name: "삭제" }).click();
  const sendList = await hold(page, (url) => url.searchParams.has("_rsc"));
  await page.goBack();
  await expect(page).toHaveURL("/?from=here");
  finishDelete();
  await (await deleted).finished();
  sendList();

  await expectClosed(page);
  await expect(row(page, "지울 글")).toHaveCount(0);
  await expect(page).toHaveURL("/?from=here");
});

test("공유 링크로 연 글을 지우면 첫 화면이고, 목록에 없다", async ({ page }) => {
  const { savePost } = await writer(page);
  await page.goto(`/post/${await savePost({ title: "지울 글" })}`);
  await shell(page).getByRole("button", { name: "삭제" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "삭제" }).click();
  await expect(page).toHaveURL("/");
  await expectClosed(page);
  await expect(row(page, "지울 글")).toHaveCount(0);
});

test("제목과 본문의 HTML은 글자 그대로 보인다", async ({ page }) => {
  const { savePost } = await writer(page);
  const html = '<img src=x onerror="window.hacked=1"><b>굵게</b>&amp;</style></script>';
  const id = await savePost({
    title: html,
    place: { name: html, lat: 0, lng: 0 },
    blocks: [text("t", html), { id: "h", type: "heading", text: html }],
  });
  await page.goto(`/post/${id}`);
  await expect(title(page)).toHaveText(html);
  await expect(shell(page).locator(".text")).toHaveText(html);
  await expect(shell(page).getByRole("heading", { level: 2 })).toHaveText(html);
  await expect(page).toHaveTitle(html);
  await expect(article(page).locator("img, .body b, h1 b")).toHaveCount(0);
  expect(await page.evaluate(() => "hacked" in window)).toBe(false);
});

test("제목 100자와 띄어쓰기 없는 긴 낱말도 옆으로 넘치지 않는다", async ({ page }) => {
  const { savePost } = await writer(page);
  const long = "가나다라마바사아자차".repeat(10);
  const word = "https://example.com/" + "a".repeat(200);
  await savePost({ title: "w".repeat(100) });
  const id = await savePost({
    title: long,
    place: { name: "W".repeat(100), lat: 0, lng: 0 },
    song: { ...song, title: "W".repeat(200), artist: "M".repeat(200) },
    blocks: [text("t", word), { id: "h", type: "heading", text: "W".repeat(100) }],
  });
  await savePost({ title: long });
  await page.goto(`/post/${id}`);
  await expectOpen(page, long);
  const column = (await article(page).locator(".col").boundingBox())!;
  // 한 줄로 줄여 보이는 노래 제목은 칸 밖을 잘라 낸다.
  const right = await article(page).locator(".col :not(.tune *)").evaluateAll((all) => Math.max(...all.map((el) => el.getBoundingClientRect().right)));
  expect(right).toBeLessThanOrEqual(column.x + column.width);
  const overflow = await shell(page).locator(".post-scroller").evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBe(0);
});

test("자바스크립트가 오기 전에도 글이 보이고 뒤쪽은 잠겨 있다", async ({ browser, browserName, page, baseURL }) => {
  const { savePost } = await writer(page);
  const id = await savePost({ title: "비 오는 밤", weather: "rain" });
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
  try {
    const still = await context.newPage();
    await still.goto(`/post/${id}`);
    await expect(title(still)).toBeVisible();
    await expect(still.locator(".post-behind")).toHaveAttribute("inert", "");
    await expect(still.locator("html")).toHaveCSS(...lockOf(browserName));
  } finally {
    await context.close();
  }
});
