import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import type { Block, Song } from "../src/lib/types";
import { openDb } from "../src/server/db";
import { collectPageErrors, login, mockBrowserServices, resetData, row, settled, writer } from "./helpers";

/** e2e/fake-youtube.js가 window에 두는 것 가운데 여기서 쓰는 것 */
type FakePlayer = { videoId: string; time: number; volume: number; state: number; iframe: HTMLIFrameElement; emit(name: string, data?: unknown): void };
type FakeWindow = {
  __yt?: { calls: { method: string; args: unknown[] }[]; errors: string[]; players: FakePlayer[]; blockAutoplay: boolean };
  next: { router: { refresh(): void; push(path: string): void } };
};

let pageErrors: Error[];
test.beforeEach(async ({ page }) => {
  await mockBrowserServices(page);
  resetData();
  pageErrors = collectPageErrors(page);
});
test.afterEach(async ({ page }) => {
  expect(pageErrors).toEqual([]);
  // 준비되기 전에 부르는 것처럼, 진짜 플레이어에서는 안 되는 호출이 없었는지 본다.
  expect(await page.evaluate(() => (window as unknown as FakeWindow).__yt?.errors ?? [])).toEqual([]);
});
test.afterAll(() => resetData());

const songOf = (videoId: string, change: Partial<Song> = {}): Song => ({ videoId, title: `노래 ${videoId[0]}`, artist: `가수 ${videoId[0]}`, start: null, end: null, ...change });
const [A, B, C] = ["A", "B", "C"].map((letter) => songOf(letter.repeat(11))) as [Song, Song, Song];

const text = (id: string, body: string): Block => ({ id, type: "text", runs: [{ text: body }] });
const LONG = [text("t", "긴 글\n".repeat(60))];

const shell = (page: Page) => page.locator(".post-shell");
const songBox = (page: Page) => shell(page).getByRole("region", { name: "오늘의 노래" });
const miniBar = (page: Page) => shell(page).getByRole("complementary", { name: "작은 조작 바" });
const frame = (page: Page) => page.locator(".song-player iframe");
const button = (page: Page, name: string) => songBox(page).getByRole("button", { name, exact: true });
const closeButton = (page: Page) => shell(page).getByRole("button", { name: "닫기" });
async function openFromHome(page: Page, name: string) {
  await row(page, name).click();
}
const scrollTo = (page: Page, top: number) => page.locator(".post-scroller").evaluate((el, y) => el.scrollTo({ top: y, behavior: "instant" }), top);

const calls = (page: Page) => page.evaluate(() => (window as unknown as FakeWindow).__yt?.calls ?? []);
const methods = async (page: Page) => (await calls(page)).map(({ method }) => method);
/** 부른 영상과 시작 지점 */
const loads = async (page: Page) => (await calls(page)).filter(({ method }) => /^(load|cue)Video/.test(method)).map(({ method, args }) => [method, ...args]);
/** 플레이어가 생길 때까지 기다렸다가 들여다본다. */
async function player<T>(page: Page, look: (player: FakePlayer) => T): Promise<T> {
  await expectReady(page);
  return page.evaluate(`(${look.toString()})(window.__yt.players[0])`) as Promise<T>;
}
const emit = (page: Page, name: string, data?: number) =>
  page.evaluate(([event, value]) => (window as unknown as FakeWindow).__yt!.players[0]!.emit(event as string, value), [name, data] as const);

/** 플레이어가 하나 준비될 때까지 기다린다. */
const expectReady = (page: Page) => expect.poll(() => page.evaluate(() => (window as unknown as FakeWindow).__yt?.players.length)).toBe(1);

/** 유튜브 플레이어의 상태 가운데 "재생 중" */
const PLAYING = 1;

async function expectPlaying(page: Page) {
  await expect(button(page, "일시정지")).toBeVisible();
  // 앞 글의 노래가 아직 작아지는 중일 수 있어서, 이 글의 노래인지도 본다("노래 A" ↔ AAAAAAAAAAA).
  await expect
    .poll(async () => {
      const title = await songBox(page).locator("b").innerText();
      const { state, videoId } = await player(page, (p) => ({ state: p.state, videoId: p.videoId }));
      return state === PLAYING && (!/^노래 [ABC]$/.test(title) || title.endsWith(videoId[0]!));
    })
    .toBe(true);
}

async function expectFullVolume(page: Page) {
  await expect.poll(() => player(page, (p) => p.volume)).toBe(60);
}

/** 다 켜지고 나서 더 부르는 것이 없을 때까지 기다렸다가, 지금까지 부른 횟수를 준다. 음량은 다 커진 뒤에도 한 번 더 부를 수 있다. */
async function callsWhenSettled(page: Page) {
  await expectFullVolume(page);
  let last = -1;
  await expect
    .poll(async () => {
      const [before, now] = [last, (await calls(page)).length];
      last = now;
      return now === before;
    }, { intervals: [200] })
    .toBe(true);
  return last;
}

/** 다른 탭으로 갔거나 돌아온 것처럼 만든다. */
const setHidden = (page: Page, hidden: boolean) =>
  page.evaluate((value) => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => value });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);

/** 유튜브 화면이 200×200 이상이고, 네 변이 모두 글이 스크롤되는 상자 안에 있는지 */
async function expectWholeVideo(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await expectInPlace(page);
  const [video, box] = [(await frame(page).boundingBox())!, (await page.locator(".post-scroller").boundingBox())!];
  expect(Math.min(video.width, video.height)).toBeGreaterThanOrEqual(200);
  expect(video.x).toBeGreaterThanOrEqual(box.x);
  expect(video.y).toBeGreaterThanOrEqual(box.y);
  expect(video.x + video.width).toBeLessThanOrEqual(box.x + box.width);
  expect(video.y + video.height).toBeLessThanOrEqual(box.y + box.height);
}

/** 유튜브 화면이 비워 둔 자리와 같은 곳에 있는지. 다음 화면이 그려진 직후에 잰다. */
async function expectInPlace(page: Page) {
  const [player, slot] = await page.evaluate(async () => {
    await new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done)));
    return [".song-player iframe", ".post .vid"].map((name) => {
      const { x, y, width, height } = document.querySelector(name)!.getBoundingClientRect();
      return { x, y, width, height };
    });
  });
  for (const side of ["x", "y", "width", "height"] as const) expect(player![side]).toBeCloseTo(slot![side], 0);
}

test("첫 화면에서는 재생을 부르지 않는다", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost({ title: "노래 글", song: A });
  await page.goto("/");
  await expectReady(page);
  await page.waitForTimeout(5000);
  expect(await calls(page)).toEqual([]);
  await expect(frame(page)).toBeHidden();
});

test("로그인, 글쓰기, 관리 화면에서는 플레이어를 준비하지 않고, 거기서 글로 옮겨 가도 노래가 켜진다", async ({ page }) => {
  const { savePost } = await writer(page);
  const id = await savePost({ title: "노래 글", song: A });
  // 노래가 있는 글을 고칠 때는 미리듣기가 제 플레이어를 받는다. 그래서 노래 없는 글로 본다.
  const silent = await savePost({ title: "조용한 글", song: null });
  // 한가할 때 하는 일을 부른 순서대로 바로 하게 한다. WebKit에는 이 함수가 없어서 앱이 1초를 기다린다.
  await page.addInitScript(() => void (window.requestIdleCallback = (callback) => window.setTimeout(callback)));
  const script = page.locator('script[src*="iframe_api"]');
  const openAndRest = async (path: string) => {
    await page.goto(path);
    // PostShell이 뒤쪽 화면의 폭을 쟀으면, 그 안의 MusicProvider도 준비를 마쳤다.
    await expect.poll(() => page.locator(".post-behind").evaluate((el: HTMLElement) => el.style.getPropertyValue("--scrollbar"))).not.toBe("");
    await page.evaluate(() => new Promise((done) => requestIdleCallback(done)));
  };
  await openAndRest("/");
  await expect(script).toHaveCount(1);

  await page.context().clearCookies();
  await openAndRest("/login");
  await expect(script).toHaveCount(0);
  await login(page);
  for (const path of ["/write", `/post/${silent}/edit`, "/manage"]) {
    await openAndRest(path);
    await expect(page).toHaveURL(path);
    await expect(script, path).toHaveCount(0);
  }

  const manage = await page.evaluateHandle(() => document);
  await page.evaluate((path) => (window as unknown as FakeWindow).next.router.push(path), `/post/${id}`);
  await expectPlaying(page);
  expect(await loads(page)).toEqual([["loadVideoById", A.videoId, 0]]);
  expect(await manage.evaluate((before) => before === document)).toBe(true);
});

test("글을 열면 정한 지점에서 시작해 서서히 커지고, 끝 지점에서 처음으로 돌아간다", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost({ title: "노래 글", song: { ...A, start: 65, end: 108 } });
  await page.goto("/");
  await openFromHome(page, "노래 글");
  await expectPlaying(page);
  expect(await loads(page)).toEqual([["loadVideoById", A.videoId, 65]]);
  // 소리를 줄여 둔 뒤에 부른다.
  expect((await methods(page)).slice(0, 3)).toEqual(["unMute", "setVolume", "loadVideoById"]);
  await expectFullVolume(page);
  const volumes = (await calls(page)).filter(({ method }) => method === "setVolume").map(({ args }) => args[0] as number);
  expect(volumes[0]).toBe(1);
  expect(volumes).toEqual([...volumes].sort((a, b) => a - b));
  expect(volumes.length).toBeGreaterThan(20);

  await player(page, (p) => void (p.time = 106.6));
  await expect.poll(() => player(page, (p) => p.volume)).toBeLessThan(30);
  await player(page, (p) => void (p.time = 108));
  await expect.poll(async () => (await calls(page)).filter(({ method }) => method === "seekTo")).toEqual([{ method: "seekTo", args: [65, true] }]);
  await expectFullVolume(page);
});

for (const [how, close] of [
  ["닫기 단추로", (page: Page) => closeButton(page).click()],
  ["뒤로 가기로", (page: Page) => page.goBack()],
] as const)
  test(`글을 ${how} 닫으면 화면은 바로 사라지고 소리는 마저 줄어든다`, async ({ page }) => {
    const { savePost } = await writer(page);
    await savePost({ title: "노래 글", song: A });
    await page.goto("/");
    await openFromHome(page, "노래 글");
    await expectFullVolume(page);
    const element = await frame(page).elementHandle();

    await close(page);
    await expect(shell(page)).toBeHidden();
    await expect(frame(page)).toBeHidden();
    // 화면은 사라졌지만 아직 들린다.
    expect(await methods(page)).not.toContain("pauseVideo");
    expect(await player(page, (p) => p.volume)).toBeGreaterThan(0);
    await expect.poll(() => methods(page)).toContain("pauseVideo");
    expect((await calls(page)).slice(-2)).toEqual([{ method: "setVolume", args: [0] }, { method: "pauseVideo", args: [] }]);

    // 다시 열면 같은 플레이어로 처음부터.
    await openFromHome(page, "노래 글");
    await expect.poll(async () => (await loads(page)).length).toBe(2);
    await expectPlaying(page);
    expect(await element!.evaluate((el) => el.isConnected)).toBe(true);
    await expectReady(page);
  });

for (const [width, height] of [[1366, 650], [1280, 800], [768, 1024], [360, 740], [360, 664]] as const)
  test(`${width}×${height}: 글을 열면 유튜브 화면이 200×200 이상으로 다 보인다`, async ({ page }, info) => {
    test.skip((info.project.name === "pc") !== width >= 768, "그 기기에서만");
    await page.setViewportSize({ width, height });
    const { savePost } = await writer(page);
    await savePost({ title: "겨울 바다를 보러 간 날, 바람이 많이 불었다", weather: "partly", temp: -2.5, song: A, blocks: LONG });
    await page.goto("/");
    await openFromHome(page, "겨울 바다를 보러 간 날, 바람이 많이 불었다");
    await expectPlaying(page);
    await expectWholeVideo(page);
  });

test("폰에서 제목이 100자여도 유튜브 화면이 다 보인다", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "폰만");
  await page.setViewportSize({ width: 360, height: 740 });
  const { savePost } = await writer(page);
  const id = await savePost({ title: "가나다라마바사아자차".repeat(10), weather: "partly", temp: -12.5, song: A, blocks: LONG });
  await page.goto(`/post/${id}`);
  await expectPlaying(page);
  await expectWholeVideo(page);
});

test("유튜브 화면 위에는 어디까지 스크롤해도 아무것도 없다", async ({ page }) => {
  const { savePost } = await writer(page);
  const id = await savePost({ title: "노래 글", song: A, blocks: LONG });
  await page.goto(`/post/${id}`);
  await expectPlaying(page);
  await page.evaluate(() => document.fonts.ready);

  /** 글이 스크롤되는 상자 안에 있는 9곳 가운데 유튜브 화면이 아닌 것을 준다. 상자를 벗어난 곳은 잘려서 보이지 않는다. */
  const covered = () =>
    page.evaluate(async () => {
      await new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done)));
      const iframe = document.querySelector(".song-player iframe")!;
      const { x, y, width, height } = iframe.getBoundingClientRect();
      const box = document.querySelector(".post-scroller")!.getBoundingClientRect();
      const points = [0.05, 0.5, 0.95].flatMap((dx) => [0.05, 0.5, 0.95].map((dy) => [x + width * dx, y + height * dy] as const));
      const inside = points.filter(([, py]) => py >= box.top && py < box.bottom);
      return { seen: inside.length, by: inside.map(([px, py]) => document.elementFromPoint(px, py)).filter((el) => el !== iframe).map((el) => el?.className) };
    });

  expect(await covered()).toEqual({ seen: 9, by: [] });
  // OLS와 X가 있는 줄은 스크롤되는 상자 위쪽 밖에 있어서, 영상이 올라가도 그 위를 덮지 않는다.
  const [bar, scroller] = [(await shell(page).locator(".top").boundingBox())!, (await page.locator(".post-scroller").boundingBox())!];
  expect(bar.y + bar.height).toBeLessThanOrEqual(scroller.y);
  // 화면 맨 위까지 올라가 다 사라질 때까지 조금씩 내린다.
  let seen = 9;
  for (let top = 0; seen > 0; top += 30) {
    await scrollTo(page, top);
    const now = await covered();
    expect(now.by, `scrollTop ${top}`).toEqual([]);
    seen = now.seen;
  }
  // 아홉 곳보다 바깥에 남은 가장자리까지 지나간다.
  await page.locator(".post-scroller").evaluate((el) => el.scrollBy({ top: 40, behavior: "instant" }));
  await expect(miniBar(page)).toBeVisible();
  // 다시 올라오는 동안에도 작은 조작 바가 덮지 않는다.
  for (let top = await page.locator(".post-scroller").evaluate((el) => el.scrollTop); top >= 0; top -= 30) {
    await scrollTo(page, top);
    expect((await covered()).by, `scrollTop ${top}`).toEqual([]);
  }
  await expect(miniBar(page)).toHaveCount(0);
});

test("노래 자리가 화면 아래에 있을 때도 작은 조작 바가 유튜브 화면을 덮지 않는다", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "PC에서는 유튜브 화면이 글의 맨 위에 있다");
  const { savePost } = await writer(page);
  const id = await savePost({ title: "가로로 눕힌 폰에서 보는 긴 제목 ".repeat(5), song: A, blocks: LONG });
  const { width } = page.viewportSize()!;
  await page.setViewportSize({ width, height: 160 });
  await page.goto(`/post/${id}`);
  await expect(miniBar(page)).toBeVisible();
  // 한 화면에 40px씩, 손으로 휙 넘기는 속도로 내린다.
  const overlaps = await page.evaluate(async () => {
    const seen: number[] = [];
    for (let top = 0; top <= 400; top += 40) {
      document.querySelector(".post-scroller")!.scrollTop = top;
      await new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done)));
      const bar = document.querySelector(".mini")?.getBoundingClientRect();
      const iframe = document.querySelector(".song-player iframe")!.getBoundingClientRect();
      seen.push(bar ? Math.max(0, bar.bottom - iframe.top) : 0);
    }
    return seen;
  });
  expect(overlaps).toEqual(overlaps.map(() => 0));
  await expect(miniBar(page)).toHaveCount(0);
});

test("재생을 시작할 때 유튜브 화면이 절반 넘게 보인다", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost({
    title: "가나다라마바사아자차".repeat(10),
    temp: -12.5,
    weather: "partly",
    place: { name: "국립아시아문화전당 어린이문화원", lat: 35.1, lng: 126.9 },
    song: A,
    blocks: LONG,
  });
  // 재생을 부르는 순간의 화면을 적어 둔다.
  await page.addInitScript(() => {
    const seen = window as unknown as { shown?: number };
    const timer = setInterval(() => {
      const iframe = document.querySelector(".song-player iframe");
      if (!(window as unknown as FakeWindow).__yt?.calls.some(({ method }) => method === "loadVideoById") || !iframe) return;
      clearInterval(timer);
      const { top, bottom, height } = iframe.getBoundingClientRect();
      seen.shown = (Math.min(bottom, window.innerHeight) - Math.max(top, 0)) / height;
    });
  });
  await page.goto("/");
  await openFromHome(page, "가나다라마바사아자차".repeat(10));
  await expectPlaying(page);
  expect(await page.evaluate(() => (window as unknown as { shown: number }).shown)).toBeGreaterThan(0.5);
  await page.evaluate(() => document.fonts.ready);
  const box = (await frame(page).boundingBox())!;
  expect(page.viewportSize()!.height - box.y).toBeGreaterThan(box.height / 2);
});

test("유튜브 화면이 지나가면 작은 조작 바가 나온다. PC는 오른쪽 아래, 폰은 맨 아래", async ({ page }) => {
  const { savePost } = await writer(page);
  const id = await savePost({ title: "노래 글", song: A, blocks: LONG });
  await page.goto(`/post/${id}`);
  await expectPlaying(page);
  await expect(miniBar(page)).toHaveCount(0);

  // 조금이라도 보이면 나오지 않는다.
  const bottom = await page.locator(".post .vid").evaluate((el) => el.getBoundingClientRect().bottom - document.querySelector(".post-scroller")!.getBoundingClientRect().top);
  await scrollTo(page, bottom - 10);
  await expect(frame(page)).toBeInViewport();
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done)))));
  await expect(miniBar(page)).toHaveCount(0);

  await scrollTo(page, 100_000);
  await expect(miniBar(page)).toBeVisible();
  await expect(miniBar(page)).toContainText("노래 A");
  expect((await methods(page)).at(-1)).not.toBe("pauseVideo");
  const bar = await settled(miniBar(page));
  const { width, height } = page.viewportSize()!;
  if (width < 768) expect([bar.x, bar.width, Math.round(bar.y + bar.height)]).toEqual([0, width, height]);
  else expect([bar.x + bar.width, bar.y + bar.height]).toEqual([width - 40, height - 24]);
  // 맨 끝까지 내려도 글을 덮지 않는다.
  const foot = (await shell(page).locator(".foot").boundingBox())!;
  expect(bar.y).toBeGreaterThanOrEqual(foot.y + foot.height);

  // 막대가 노래와 함께 간다.
  const share = () => miniBar(page).locator("i").evaluate((el) => Number(getComputedStyle(el).getPropertyValue("--at")));
  await player(page, (p) => void Object.assign(p, { time: 60 }));
  await expect.poll(share).toBeCloseTo(0.25, 1);

  await miniBar(page).getByRole("button", { name: "일시정지" }).click();
  await expect.poll(async () => (await methods(page)).at(-1)).toBe("pauseVideo");
  await miniBar(page).getByRole("button", { name: "재생" }).click();
  await expectPlaying(page);

  await miniBar(page).getByRole("button", { name: "노래 A" }).click();
  await expect(miniBar(page)).toHaveCount(0);
  await expect(frame(page)).toBeInViewport({ ratio: 1 });
  await expect(songBox(page)).toBeFocused();
  await expectPlaying(page);
});

test("동작 줄이기: 노래 칸으로 바로 가고, 작은 조작 바는 미끄러지지 않고 나온다", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { savePost } = await writer(page);
  const id = await savePost({ title: "노래 글", song: A, blocks: LONG });
  await page.goto(`/post/${id}`);
  await expectPlaying(page);
  await scrollTo(page, 100_000);
  await expect(miniBar(page)).toHaveCSS("animation-name", "none");
  const jumped = await miniBar(page)
    .getByRole("button", { name: "노래 A" })
    .evaluate((title: HTMLElement) => {
      title.click();
      const { top, bottom } = document.querySelector(".post .vid")!.getBoundingClientRect();
      return top >= 0 && bottom <= window.innerHeight;
    });
  expect(jumped).toBe(true);
});

test("노래 없는 글은 유튜브를 부르지 않는다", async ({ page }) => {
  const { savePost } = await writer(page);
  const id = await savePost({ title: "조용한 글", blocks: LONG });
  await page.goto(`/post/${id}`);
  await expectReady(page);
  await scrollTo(page, 100_000);
  expect(await calls(page)).toEqual([]);
  await expect(frame(page)).toBeHidden();
  await expect(songBox(page)).toHaveCount(0);
  await expect(miniBar(page)).toHaveCount(0);
});

test("노래 있는 글과 없는 글을 오가도 플레이어는 하나이고, 없는 글에서는 숨는다", async ({ page }) => {
  const { savePost } = await writer(page);
  // 제목이 길어서 유튜브 화면이 둘째 글의 끝보다 아래에 놓인다.
  const first = "첫째 글의 아주 긴 제목 ".repeat(7).trim();
  await savePost({ title: first, song: A, blocks: LONG });
  await savePost({ title: "둘째 글" });
  await savePost({ title: "셋째 글", song: C });
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 400 });
  await page.goto("/");
  await openFromHome(page, first);
  await expectPlaying(page);
  const element = await frame(page).elementHandle();

  await shell(page).getByRole("link", { name: /^다음 글/ }).click();
  await expect(shell(page).getByRole("heading", { level: 1 })).toHaveText("둘째 글");
  await expect(frame(page)).toBeHidden();
  await expect.poll(async () => (await methods(page)).at(-1)).toBe("pauseVideo");
  // 숨은 플레이어 때문에 짧은 글이 길어지지 않는다.
  const heights = await page.locator(".post-scroller").evaluate((el) => {
    const withPlayer = el.scrollHeight;
    const host = el.querySelector<HTMLElement>(".song-player")!;
    host.style.display = "none";
    const without = el.scrollHeight;
    host.style.display = "";
    return { withPlayer, without };
  });
  expect(heights.withPlayer).toBe(heights.without);

  await shell(page).getByRole("link", { name: /^다음 글/ }).click();
  await expectPlaying(page);
  await expect(frame(page)).toBeVisible();
  await expectInPlace(page);
  await shell(page).getByRole("link", { name: /^이전 글/ }).click();
  await expect(frame(page)).toBeHidden();
  await shell(page).getByRole("link", { name: /^이전 글/ }).click();
  await expectPlaying(page);
  expect((await loads(page)).map(([, videoId]) => videoId)).toEqual([A.videoId, C.videoId, A.videoId]);
  expect(await element!.evaluate((el) => el.isConnected)).toBe(true);
  await expectReady(page);
});

test("이전/다음을 연달아 누르면 앞 노래가 줄어든 뒤 마지막 노래만 켜진다", async ({ page }) => {
  const { savePost } = await writer(page);
  for (const [n, song] of [A, B, C].entries()) await savePost({ title: `${n + 1}번째 글`, song });
  await page.goto("/");
  await openFromHome(page, "1번째 글");
  await expectFullVolume(page);
  await shell(page).getByRole("link", { name: /^다음 글\s*2번째 글/ }).click();
  await shell(page).getByRole("link", { name: /^다음 글\s*3번째 글/ }).click();
  await expect(songBox(page)).toContainText("노래 C");
  await expect.poll(async () => (await loads(page)).length).toBe(2);
  expect((await loads(page)).map(([, videoId]) => videoId)).toEqual([A.videoId, C.videoId]);
  const all = await calls(page);
  const load = all.findIndex(({ args }) => args[0] === C.videoId);
  expect(all.slice(load - 2, load).map(({ method, args }) => [method, ...args])).toEqual([["setVolume", 0], ["setVolume", 1]]);
  await expectFullVolume(page);
});

test("열린 글을 새로 고쳐 받아도 노래는 끊기지 않는다", async ({ page }) => {
  const { savePost } = await writer(page);
  const id = await savePost({ title: "노래 글", song: A });
  await page.goto(`/post/${id}`);
  const before = await callsWhenSettled(page);
  const refreshed = page.waitForResponse((response) => response.url().includes("_rsc") && response.url().includes(id));
  await page.evaluate(() => (window as unknown as FakeWindow).next.router.refresh());
  await (await refreshed).finished();
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done))));
  await expectPlaying(page);
  expect(await calls(page)).toHaveLength(before);
});

test("노래의 제목과 가수만 바뀌었으면, 끊지 않고 작은 조작 바의 글자도 바꾼다", async ({ page }) => {
  const { savePost } = await writer(page);
  const id = await savePost({ title: "노래 글", song: A, blocks: LONG });
  await page.goto(`/post/${id}`);
  await scrollTo(page, 100_000);
  await expect(miniBar(page)).toContainText("노래 A");
  const before = await callsWhenSettled(page);

  const database = openDb(fileURLToPath(new URL("../.e2e-data/ols.db", import.meta.url)));
  database.prepare("UPDATE posts SET song = ? WHERE id = ?").run(JSON.stringify({ ...A, title: "고친 제목", artist: "고친 가수" }), id);
  database.close();
  await page.evaluate(() => (window as unknown as FakeWindow).next.router.refresh());
  await expect(songBox(page)).toContainText("고친 제목");
  await expect(miniBar(page).getByRole("button", { name: "고친 제목" })).toContainText("고친 가수");
  expect(await calls(page)).toHaveLength(before);
});

test("일시정지는 다음 글과 새로고침 뒤에도 이어진다", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost({ title: "첫째 글", song: A });
  const second = await savePost({ title: "둘째 글", song: B });
  await page.goto("/");
  await openFromHome(page, "첫째 글");
  await expectPlaying(page);
  // Safari는 누른 단추에 초점을 주지 않아서 키보드로 누른다.
  await button(page, "일시정지").press("Enter");
  await expect(button(page, "재생")).toBeFocused();

  await shell(page).getByRole("link", { name: /^다음 글/ }).click();
  await expect(songBox(page)).toContainText("노래 B");
  expect((await loads(page)).at(-1)).toEqual(["cueVideoById", B.videoId, 0]);
  await expect(button(page, "재생")).toBeVisible();

  await page.reload();
  await expect.poll(() => loads(page)).toEqual([["cueVideoById", B.videoId, 0]]);
  expect(page.url()).toContain(second);
  expect(await methods(page)).not.toContain("playVideo");
  await button(page, "재생").click();
  await expectPlaying(page);
});

test("막대를 끌거나 화살표로 옮긴다", async ({ page }) => {
  const { savePost } = await writer(page);
  await page.goto(`/post/${await savePost({ title: "노래 글", song: { ...A, start: 40, end: 140 } })}`);
  await expectPlaying(page);
  const bar = songBox(page).getByRole("slider", { name: "재생 위치" });
  const sought = async () => (await calls(page)).filter(({ method }) => method === "seekTo").map(({ args }) => args[0] as number);
  await expect(bar).toHaveAttribute("aria-valuetext", "0:00 / 1:40");

  await bar.focus();
  await page.keyboard.press("ArrowRight");
  await expect(bar).toHaveAttribute("aria-valuetext", "0:05 / 1:40");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Home");
  expect(await sought()).toEqual([45, 50, 45, 40]);
  await expect(bar).toHaveAttribute("aria-valuenow", "0");

  // 끄는 동안에는 막대만 움직이고, 놓을 때 한 번 옮긴다. 폰의 막대는 짧아서 1px이 1초를 넘는다.
  const half = /^0:(49|50|51) \/ 1:40$/;
  const box = (await bar.boundingBox())!;
  const at = (share: number) => [box.x + box.width * share, box.y + box.height / 2] as const;
  await page.mouse.move(...at(0.2));
  await page.mouse.down();
  await page.mouse.move(...at(0.3), { steps: 4 });
  await page.mouse.move(...at(0.5), { steps: 4 });
  await expect(bar).toHaveAttribute("aria-valuetext", half);
  expect(await sought()).toHaveLength(4);
  await page.mouse.up();
  await expect.poll(sought).toHaveLength(5);
  expect(Math.abs((await sought())[4]! - 90)).toBeLessThan(1.5);
  await expect(bar).toHaveAttribute("aria-valuetext", half);
  // 막대 밖에서 놓아도 끝까지만 간다.
  await page.mouse.move(...at(0.5));
  await page.mouse.down();
  await page.mouse.move(box.x - 200, box.y + 80, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await sought()).at(-1)).toBe(40);

  // 멈춘 채로 옮기면 멈춘 채로 있다.
  await button(page, "일시정지").click();
  await bar.press("ArrowRight");
  await expect(bar).toHaveAttribute("aria-valuetext", "0:05 / 1:40");
  await expect(button(page, "재생")).toBeVisible();
  expect(await methods(page)).not.toContain("playVideo");
});

test("유튜브 화면에서 직접 멈추고 켜도 단추가 따라간다", async ({ page }) => {
  const { savePost } = await writer(page);
  await page.goto(`/post/${await savePost({ title: "노래 글", song: A })}`);
  await expectFullVolume(page);
  await emit(page, "onStateChange", 2);
  await expect(button(page, "재생")).toBeVisible();
  await emit(page, "onStateChange", 1);
  await expectPlaying(page);
  // 잠깐 끊겨서 다시 받는 것은 멈춘 것이 아니다.
  await emit(page, "onStateChange", 3);
  await expect(button(page, "일시정지")).toBeVisible();
  await expect(button(page, "재생")).toHaveCount(0);
});

test("다른 탭으로 가면 멈추고, 돌아오면 이어진다", async ({ page }) => {
  const { savePost } = await writer(page);
  await page.goto(`/post/${await savePost({ title: "노래 글", song: A })}`);
  await expectPlaying(page);
  await setHidden(page, true);
  await expect.poll(async () => (await methods(page)).at(-1)).toBe("pauseVideo");
  await setHidden(page, false);
  await expectPlaying(page);
  await expectFullVolume(page);
  expect((await methods(page)).filter((method) => method === "playVideo")).toHaveLength(1);
});

test.describe("브라우저가 소리를 막으면", () => {
  test.beforeEach(({ page }) =>
    page.addInitScript(() => {
      (window as unknown as { __yt: object }).__yt = { blockAutoplay: true };
    }),
  );

  test("노래 켜기 단추가 나오고, 누르면 켜진다", async ({ page }) => {
    const { savePost } = await writer(page);
    await page.goto(`/post/${await savePost({ title: "노래 글", song: A, blocks: LONG })}`);
    await expect(button(page, "노래 켜기")).toBeVisible();
    await expect(button(page, "재생")).toHaveCount(0);
      await button(page, "노래 켜기").focus();
    await page.keyboard.press("Enter");
    await expectPlaying(page);
    await expect(button(page, "일시정지")).toBeFocused();
    await expectFullVolume(page);
  });

  test("360px에서 두 자리 날짜 옆의 노래 켜기 단추가 본문의 폭을 넘지 않는다", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 664 });
    const { savePost } = await writer(page);
    for (const date of ["2025-10-20", "2025-10-30", "2025-12-24"]) {
      await page.goto(`/post/${await savePost({ title: "노래 글", song: A, date })}`);
      await expect(button(page, "노래 켜기")).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const box = (await button(page, "노래 켜기").boundingBox())!;
      expect(box.x + box.width, date).toBeLessThanOrEqual(340);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(await shell(page).locator(".post-scroller").evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    }
  });

  test("공유 링크로 온 사람이 다음 글을 누르면 그 글의 노래는 저절로 켜진다", async ({ page }) => {
    const { savePost } = await writer(page);
    const id = await savePost({ title: "첫째 글", song: A });
    await savePost({ title: "둘째 글", song: { ...B, start: 30 } });
    await page.goto(`/post/${id}`);
    await expect(button(page, "노래 켜기")).toBeVisible();
    await shell(page).getByRole("link", { name: /^다음 글/ }).click();
    await expect(songBox(page)).toContainText("노래 B");
    await expectPlaying(page);
    expect(await loads(page)).toEqual([["loadVideoById", A.videoId, 0], ["loadVideoById", B.videoId, 30]]);
    await expectFullVolume(page);
  });

  test("가려진 탭에서 열린 글도, 보일 때 노래 켜기 단추가 나온다", async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(document, "hidden", { configurable: true, get: () => true }));
    const { savePost } = await writer(page);
    const id = await savePost({ title: "첫째 글", song: A });
    await savePost({ title: "둘째 글", song: B });
    await page.goto(`/post/${id}`);
    await expect.poll(() => loads(page)).toEqual([["cueVideoById", A.videoId, 0]]);
    await setHidden(page, false);
    await expect(button(page, "노래 켜기")).toBeVisible();
    expect((await methods(page)).at(-1)).toBe("playVideo");
    await shell(page).getByRole("link", { name: /^다음 글/ }).click();
    await expect(songBox(page)).toContainText("노래 B");
    await expectPlaying(page);
  });

  test("작은 조작 바에서도 켤 수 있다. 제목이 길어도 넘치지 않는다", async ({ page }) => {
    const { savePost } = await writer(page);
    const song = { ...A, title: "W".repeat(200), artist: "M".repeat(200) };
    await page.goto(`/post/${await savePost({ title: "노래 글", song, blocks: LONG })}`);
    await expect(button(page, "노래 켜기")).toBeVisible();
    await scrollTo(page, 100_000);
    const [bar, start] = [(await miniBar(page).boundingBox())!, (await miniBar(page).getByRole("button", { name: "노래 켜기" }).boundingBox())!];
    expect(bar.x).toBeGreaterThanOrEqual(0);
    expect(bar.x + bar.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    expect(start.x + start.width).toBeLessThanOrEqual(bar.x + bar.width);
    await miniBar(page).getByRole("button", { name: "노래 켜기" }).click();
    await expect(miniBar(page).getByRole("button", { name: "일시정지" })).toBeVisible();
    await expectFullVolume(page);
  });
});

test("재생할 수 없는 영상이면 제목과 유튜브 링크만 남는다", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost({ title: "첫째 글", song: { ...A, start: 65 }, blocks: LONG });
  await savePost({ title: "둘째 글", song: B });
  await page.goto("/");
  await openFromHome(page, "첫째 글");
  await expectPlaying(page);
  await emit(page, "onError", 150);
  const link = songBox(page).getByRole("link", { name: "유튜브에서 듣기" });
  await expect(link).toHaveAttribute("href", `https://www.youtube.com/watch?v=${A.videoId}&t=65s`);
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", "noopener");
  expect((await songBox(page).innerText()).split(/\s*\n\s*/)).toEqual(["노래 A", "유튜브에서 듣기"]);
  await expect(songBox(page).getByRole("button")).toHaveCount(0);
  await expect(frame(page)).toBeHidden();
  await expect(shell(page).locator(".vid")).toHaveCount(0);
  await scrollTo(page, 100_000);
  await expect(songBox(page)).not.toBeInViewport();
  await expect(miniBar(page)).toHaveCount(0);

  // 다음 글의 노래는 평소대로.
  await shell(page).getByRole("link", { name: /^다음 글/ }).click();
  await expectPlaying(page);
  await expect(frame(page)).toBeVisible();
  await expectInPlace(page);
});

test.describe("유튜브 스크립트", () => {
  const API = "https://www.youtube.com/iframe_api*";

  test("받지 못하면 제목과 링크만 남고, 다음 글에서 다시 받는다", async ({ page }) => {
    const { savePost } = await writer(page);
    await savePost({ title: "첫째 글", song: A });
    await savePost({ title: "둘째 글", song: B });
    const refuse = (route: { abort(): Promise<void> }) => route.abort();
    await page.route(API, refuse);
    await page.goto("/");
    await openFromHome(page, "첫째 글");
    await expect(songBox(page).getByRole("link", { name: "유튜브에서 듣기" })).toBeVisible();
    await page.unroute(API, refuse);
    await shell(page).getByRole("link", { name: /^다음 글/ }).click();
    await expectPlaying(page);
    expect(await loads(page)).toEqual([["loadVideoById", B.videoId, 0]]);
    await expectInPlace(page);
  });

  test("와도 플레이어가 준비되지 않으면 결국 제목과 링크만 남는다", async ({ page }) => {
    const { savePost } = await writer(page);
    await page.clock.install();
    await page.route(API, (route) => route.fulfill({ contentType: "text/javascript", body: "" }));
    await page.goto(`/post/${await savePost({ title: "노래 글", song: A })}`);
    await expect(button(page, "일시정지")).toBeVisible();
    await page.clock.fastForward(4500);
    await expect(button(page, "노래 켜기")).toBeVisible();
    await page.clock.fastForward(20_000);
    await expect(songBox(page).getByRole("link", { name: "유튜브에서 듣기" })).toBeVisible();
  });

  /** 스크립트를 release를 부를 때까지 붙들어 둔다. */
  async function holdApi(page: Page) {
    let release = () => {};
    const released = new Promise<void>((done) => (release = done));
    await page.route(API, async (route) => {
      await released;
      await route.fallback();
    });
    return release;
  }

  test("늦게 와도 마지막 글의 노래만 켜진다", async ({ page }) => {
    const { savePost } = await writer(page);
    await savePost({ title: "첫째 글", song: A });
    await savePost({ title: "둘째 글", song: { ...B, start: 30 } });
    const release = await holdApi(page);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await openFromHome(page, "첫째 글");
    await expect(songBox(page)).toContainText("노래 A");
    await shell(page).getByRole("link", { name: /^다음 글/ }).click();
    await expect(songBox(page)).toContainText("노래 B");
    release();
    await expectPlaying(page);
    expect((await calls(page)).slice(0, 3)).toEqual([
      { method: "unMute", args: [] },
      { method: "setVolume", args: [1] },
      { method: "loadVideoById", args: [B.videoId, 30] },
    ]);
    expect(await loads(page)).toHaveLength(1);
    await expectFullVolume(page);
  });

  test("오기 전에 글을 닫으면 켜지지 않는다", async ({ page }) => {
    const { savePost } = await writer(page);
    await savePost({ title: "첫째 글", song: A });
    const release = await holdApi(page);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await openFromHome(page, "첫째 글");
    await expect(songBox(page)).toBeVisible();
    await closeButton(page).click();
    await expect(shell(page)).toBeHidden();
    release();
    await expectReady(page);
    await page.waitForLoadState("load");
    await expect.poll(() => player(page, (p) => p.state)).toBe(5);
    expect(await methods(page)).not.toContain("loadVideoById");
    expect(await methods(page)).not.toContain("playVideo");
  });
});

test("위의 사진이나 창 크기가 바뀌어도 유튜브 화면은 제자리를 지킨다", async ({ page }, info) => {
  const { savePost, savePhoto } = await writer(page);
  const photoId = await savePhoto(640, 400);
  const id = await savePost({ title: "제목이 조금 길어서 폭이 바뀌면 줄 수가 달라지는 글이에요. ".repeat(2), song: A, blocks: [{ id: "p", type: "photo", photoId, caption: "" }, ...LONG] });
  await page.goto(`/post/${id}`);
  await expectPlaying(page);
  await expectInPlace(page);

  // 글 위쪽의 높이가 늦게 온 사진 때문에 바뀐다.
  const start = (await frame(page).boundingBox())!;
  const before = start.y + start.height;
  await page.evaluate(async (src) => {
    const image = new Image();
    image.style.cssText = "display:block;width:100%;height:auto";
    document.querySelector(".post .where")!.append(image);
    image.src = src;
    await image.decode();
  }, `/photos/${photoId}-view.webp`);
  await expectInPlace(page);
  // 폰에서는 영상이 아래로 밀리고, PC에서는 왼쪽 단이 길어진 만큼 커진다.
  const after = (await frame(page).boundingBox())!;
  expect(after.y + after.height).toBeGreaterThan(before + 60);

  for (const width of info.project.name === "pc" ? [1000, 780, 700, 360, 1280] : [320, 430, 844, 360]) {
    await page.setViewportSize({ width, height: 700 });
    await expectInPlace(page);
    await scrollTo(page, 57);
    await expectInPlace(page);
  }
  // 옮겨 다니는 동안 다시 불러오지 않았다.
  expect(await loads(page)).toHaveLength(1);
});
