import { fileURLToPath } from "node:url";
import { expect, test, type Browser, type Locator, type Page, type Route } from "@playwright/test";
import sharp from "sharp";
import type { Draft } from "../src/editor/draft";
import type { Place, Post, PostInput, Song } from "../src/lib/types";
import { openDb } from "../src/server/db";
import { blockPhotoIds } from "../src/server/posts";
import { boardButton, desk, expectDate, expectMark, fold, opener, panel, pickBoard, pickDate, pickWeather, unfold } from "./desk";
import { collectPageErrors, drag, e2eAccount, login, middle, mockBrowserServices, resetData, row, settled, writer } from "./helpers";

let pageErrors: Error[];
test.beforeEach(async ({ page }) => {
  await mockBrowserServices(page);
  resetData();
  pageErrors = collectPageErrors(page);
  page.on("console", (message) => {
    if (message.type() === "error" && /hydrat|React error/i.test(message.text())) pageErrors.push(new Error(message.text()));
  });
});
test.afterEach(async ({ page }) => {
  expect(pageErrors).toEqual([]);
  // 준비되기 전이나 없앤 뒤의 플레이어를 부르지 않았는지
  expect(await page.evaluate(() => (window as unknown as FakeWindow).__yt?.errors ?? [])).toEqual([]);
});
test.afterAll(() => resetData());

/* ---------- 화면의 부분들 ---------- */

const info = desk;
const field = (page: Page, name: string) => page.locator(".write").getByLabel(name, { exact: true });
const pick = (page: Page, name: string) => info(page).getByRole("radio", { name, exact: true });
const button = (page: Page, name: string) => info(page).getByRole("button", { name, exact: true });
const publish = (page: Page) => info(page).getByRole("button", { name: /^(올리기|올리는 중…)$/ });
const title = (page: Page) => field(page, "제목");
const body = (page: Page) => page.getByRole("textbox", { name: "글", exact: true });
const results = (page: Page) => info(page).getByRole("list", { name: "찾은 곳" });
const map = (page: Page) => page.locator(".write-map canvas");
const pin = (page: Page) => page.locator(".write-map .maplibregl-marker");
/** 날짜 아래에 적힌 날씨. "비 12°" */
const sky = (page: Page) => opener(page, "sky");
const post = (page: Page) => page.locator(".post-shell");

async function open(page: Page, path = "/write") {
  await page.goto(path);
  await expect(title(page)).toBeVisible();
}

async function search(page: Page, query: string) {
  await unfold(page, "place");
  await field(page, "장소 검색").fill(query);
  await button(page, "검색").click();
}

/** "서울숲"을 찾아 고른다. */
async function choosePlace(page: Page) {
  await search(page, "서울숲");
  await results(page).getByRole("button", { name: /^서울숲 / }).click();
  await expect(field(page, "글에 보일 이름")).toHaveValue("서울숲");
}

/** 장소를 안 적어도 되는 글 */
async function openDaily(page: Page) {
  await open(page);
  await pickBoard(page, "일상");
  await title(page).fill("집에서 보낸 날");
}

async function expectPublished(page: Page, name: string) {
  await expect(page).toHaveURL(/\/post\/[^/]+$/);
  await expect(post(page).getByRole("heading", { level: 1 })).toHaveText(name);
}

/** 저장된 글을 새 글부터. cover는 안 골랐으면 첫 사진이다. */
const saved = () =>
  withDb((database) => database.prepare("SELECT id, title, date, time, weather, temp, song, blocks, cover_photo_id FROM posts ORDER BY date DESC, created_at DESC, id DESC").all()).map(({ song, blocks, cover_photo_id: chosen, ...post }) => ({
    ...(post as Pick<Post, "id" | "title" | "date" | "time" | "weather" | "temp">),
    song: song === null ? null : (JSON.parse(song as string) as Song),
    cover: (chosen as string | null) ?? blockPhotoIds(JSON.parse(blocks as string))[0] ?? null,
  }));

const readDraft = (page: Page, key = "new") => page.evaluate((name): Draft | null => JSON.parse(localStorage.getItem(`ols-draft:${name}`) ?? "null"), key);
const keptPlace = async (page: Page) => (await readDraft(page))?.input.place ?? null;

const draftOf = (input: Partial<Draft["input"]>, rest: Partial<Draft> = {}): Draft => ({
  input: { boardId: "", title: "", date: "2026-12-29", time: "day", weather: null, temp: null, place: null, song: null, blocks: [], coverPhotoId: null, ...input },
  baseUpdatedAt: null,
  weatherMode: "auto",
  savedAt: "2026-12-29T00:00:00.000Z",
  ...rest,
});

/** 화면을 열기 전에 보관본을 넣어 둔다. */
const plantDraft = (page: Page, draft: Draft, key = "new") =>
  page.addInitScript(
    ([name, value]) => {
      if (sessionStorage.getItem("planted")) return;
      sessionStorage.setItem("planted", "yes");
      localStorage.setItem(name!, value!);
    },
    [`ols-draft:${key}`, JSON.stringify(draft)],
  );

/** 요청을 붙들어 두고 시험이 하나씩 답하게 한다. 화면이 그만둔 요청에 답해도 된다. */
async function hold(page: Page, url: string) {
  const waiting: Route[] = [];
  await page.route(url, (route) => void waiting.push(route));
  const reply = async (index: number, json: unknown, status = 200) => {
    await expect.poll(() => waiting.length).toBeGreaterThan(index);
    await waiting[index]!.fulfill({ status, json }).catch(() => {});
  };
  return { waiting, reply, query: (index: number) => new URL(waiting[index]!.request().url()).searchParams };
}

/** 화면이 보낸 요청을 센다. */
function countRequests(page: Page, path: string) {
  const urls: URL[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname === path) urls.push(url);
  });
  return urls;
}

function withDb<T>(work: (database: ReturnType<typeof openDb>) => T): T {
  const database = openDb(fileURLToPath(new URL("../.e2e-data/ols.db", import.meta.url)));
  try {
    return work(database);
  } finally {
    database.close();
  }
}

/** 다른 사람이 그 사이 고친 것처럼 */
const editElsewhere = (id: string, name: string) =>
  withDb((database) => database.prepare("UPDATE posts SET title = ?, updated_at = ? WHERE id = ?").run(name, new Date(Date.now() + 1000).toISOString(), id));

/** 하나뿐인 글의 장소. 목록은 좌표를 주지 않는다. */
const savedPlace = () => ({ ...withDb((database) => database.prepare("SELECT place_name AS name, lat, lng FROM posts").get()) }) as Place;

/** 떠나려 하면 브라우저가 묻는다. 남기로 한다. */
async function expectAsksBeforeLeaving(page: Page) {
  const asked = page.waitForEvent("dialog");
  // page.reload()는 취소된 새로고침을 끝까지 기다린다.
  await page.evaluate(() => void setTimeout(() => location.reload()));
  const dialog = await asked;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
}

const SAFE = "이미 올라갔을 수 있는데, 다시 눌러도 두 번 올라가지 않아요.";
/** 조금 고친 같은 글이어도, 아주 다른 글이어도 맞는 말 */
const ALREADY = "여기서 쓴 글이 이미 올라가 있는데, 지금 내용과 달라요. 쓴 것은 그대로 있어요.";

/* ---------- 유튜브 ---------- */

type FakePlayer = { time: number; volume: number; state: number; iframe: HTMLIFrameElement; emit(name: string, data?: unknown): void };
type FakeWindow = { __yt?: { calls: { method: string; args: unknown[] }[]; errors: string[]; players: FakePlayer[] } };

const LINK = "https://youtu.be/dQw4w9WgXcQ";
const VIDEO = "dQw4w9WgXcQ";

/** 글쓰기 화면 안의 플레이어. 글 화면의 플레이어는 따로 있고, 글을 열어야 생긴다. */
async function preview<T>(page: Page, look: (player: FakePlayer) => T): Promise<T> {
  await expect(page.locator(".write-player iframe")).toBeVisible();
  return page.evaluate(`(${look.toString()})(window.__yt.players.find((player) => player.iframe.closest(".write-player")))`) as Promise<T>;
}
const calls = (page: Page) => page.evaluate(() => (window as unknown as FakeWindow).__yt?.calls ?? []);
const lastLoad = async (page: Page) => {
  const { method, args } = (await calls(page)).findLast(({ method: name }) => /^(load|cue)Video/.test(name)) ?? { method: "", args: [] };
  return [method, ...args];
};
const setTime = (page: Page, seconds: number) => page.evaluate((time) => void ((window as unknown as FakeWindow).__yt!.players.find((player) => player.iframe.closest(".write-player"))!.time = time), seconds);
const fail = (page: Page, code: number) => page.evaluate((data) => (window as unknown as FakeWindow).__yt!.players.find((player) => player.iframe.closest(".write-player"))!.emit("onError", data), code);

/** 막대의 손잡이. "시작", "끝" */
const handle = (page: Page, name: string) => info(page).getByRole("slider", { name, exact: true });
/** 막대에서 seconds초인 곳의 화면 위치 */
const onBar = async (page: Page, seconds: number) => {
  const { x, y, width, height } = (await info(page).locator(".cut").boundingBox())!;
  return [x + (width * seconds) / 240, y + height / 2] as const;
};
const seeks = async (page: Page) => (await calls(page)).filter(({ method }) => method === "seekTo").map(({ args }) => args[0]);

/** 링크를 적고 칸을 떠난다. */
async function giveLink(page: Page, link: string) {
  await field(page, "유튜브 링크").fill(link);
  await field(page, "유튜브 링크").blur();
}

/* ---------- 장소 ---------- */

test.describe("장소", () => {
  test.beforeEach(async ({ page }) => {
    await login(page);
    await open(page);
    await title(page).fill("서울숲 산책");
  });

  test("장소를 검색해 고르고, 핀을 옮기고, 이름을 고쳐 저장한다", async ({ page }) => {
    await expect(map(page)).toHaveCount(0);
    await search(page, "서울숲");
    await expect(results(page).getByRole("button")).toHaveCount(2);
    await expect(results(page)).toContainText("성동구, 서울특별시");
    await expect(info(page).getByRole("link", { name: "© OpenStreetMap", exact: true })).toHaveAttribute("href", "https://www.openstreetmap.org/copyright");
    await results(page).getByRole("button", { name: /^서울숲 / }).click();
    await expect(results(page)).toHaveCount(0);
    await expect.poll(() => keptPlace(page)).toEqual({ name: "서울숲", lat: 37.5443878, lng: 127.0374424 });

    // 지도를 누른 곳으로 핀이 간다. 이름은 그대로다.
    await map(page).scrollIntoViewIfNeeded();
    const box = await settled(map(page));
    await map(page).click({ position: { x: box.width / 2 + 40, y: box.height / 2 + 30 } });
    await expect.poll(async () => (await keptPlace(page))?.lng).toBeGreaterThan(127.0375);
    const clicked = (await keptPlace(page))!;
    expect(clicked.lat).toBeLessThan(37.5443);
    expect(clicked.name).toBe("서울숲");

    // 핀을 끈다.
    const from = middle(await settled(pin(page)));
    await drag(page, from, { x: -60, y: -40 });
    await expect.poll(async () => (await keptPlace(page))?.lng).toBeLessThan(clicked.lng);
    const dragged = (await keptPlace(page))!;
    expect(dragged.lat).toBeGreaterThan(clicked.lat);
    expect(dragged.name).toBe("서울숲");

    await field(page, "글에 보일 이름").fill("서울숲 호숫가");
    await publish(page).click();
    await expectPublished(page, "서울숲 산책");
    await expect(post(page).locator(".where")).toContainText("서울숲 호숫가");
    expect(savedPlace()).toEqual({ ...dragged, name: "서울숲 호숫가" });
  });

  test("입력 중에는 검색하지 않는다. 버튼이나 Enter로만", async ({ page }) => {
    const asked = countRequests(page, "/api/places");
    await unfold(page, "place");
    const box = field(page, "장소 검색");
    await box.click();
    await page.keyboard.type("서울숲", { delay: 120 });
    // 글자를 조합하던 것을 끝내는 Enter. 사파리는 조합이 끝난 뒤에 keyCode 229로 알린다.
    await box.dispatchEvent("keydown", { key: "Enter", isComposing: true, bubbles: true, cancelable: true });
    await box.dispatchEvent("keydown", { key: "Enter", keyCode: 229, bubbles: true, cancelable: true });
    expect(asked).toHaveLength(0);
    await page.keyboard.press("Enter");
    await expect(results(page)).toBeVisible();
    expect(asked.map((url) => url.searchParams.get("q"))).toEqual(["서울숲"]);
    await button(page, "검색").click();
    await expect.poll(() => asked.length).toBe(2);
    // 빈 칸으로는 묻지 않는다.
    await box.fill("  ");
    await button(page, "검색").click();
    await expect(info(page).getByText("찾을 곳을 적어 주세요")).toBeVisible();
    await expect(box).toBeFocused();
    expect(asked).toHaveLength(2);
  });

  test("다른 칸의 Enter로는 올라가지 않는다", async ({ page }) => {
    const sent = countRequests(page, "/api/posts");
    await choosePlace(page);
    await field(page, "유튜브 링크").press("Enter");
    await giveLink(page, LINK);
    await pickWeather(page, "눈");
    await field(page, "기온").press("Enter");
    await unfold(page, "place");
    for (const name of ["제목", "장소 검색", "글에 보일 이름", "곡 제목", "가수", "시작 시간", "끝 시간"]) await field(page, name).press("Enter");
    await expect(page).toHaveURL("/write");
    expect(sent).toHaveLength(0);
  });

  test("다시 검색하면 앞의 검색을 대신하고, 늦게 온 앞의 답은 버린다", async ({ page }) => {
    const { waiting, reply, query } = await hold(page, "**/api/places*");
    const found = (name: string) => ({ places: [{ name, address: `${name}, 대한민국`, lat: 37, lng: 127 }] });
    await search(page, "먼저");
    await expect(info(page).getByText("찾는 중…")).toBeVisible();
    await search(page, "나중");
    await expect.poll(() => waiting.length).toBe(2);
    expect(query(1).get("q")).toBe("나중");
    await reply(1, found("나중"));
    await expect(results(page)).toContainText("나중");
    await reply(0, found("먼저"));
    await expect(results(page).getByRole("button")).toHaveCount(1);
    await expect(results(page)).toContainText("나중");
  });

  test("검색이 안 되면 지도를 눌러 찍는다", async ({ page }) => {
    await search(page, "없는 곳");
    await expect(info(page).getByText("찾은 곳이 없어요. 지도를 눌러 직접 찍을 수 있어요")).toBeVisible();
    const { reply } = await hold(page, "**/api/places*");
    await search(page, "서울숲");
    await reply(0, { error: "장소 검색이 잠시 안 돼요. 지도를 눌러 직접 찍어 주세요." }, 502);
    await expect(info(page).getByText("장소 검색이 잠시 안 돼요. 지도를 눌러 직접 찍어 주세요.")).toBeVisible();

    await button(page, "지도에서 찍기").click();
    await expect(pin(page)).toHaveCount(0);
    await map(page).scrollIntoViewIfNeeded();
    await settled(map(page));
    await map(page).click({ position: { x: 100, y: 90 } });
    await expect(pin(page)).toHaveCount(1);
    // 이름이 없으면 바로 적게 한다.
    await expect(field(page, "글에 보일 이름")).toBeFocused();
    await publish(page).click();
    await expect(info(page).getByText("장소 이름을 적어 주세요")).toBeVisible();
    await expect(field(page, "글에 보일 이름")).toBeFocused();
    await page.keyboard.type("우리만 아는 벤치");
    await expect(info(page).getByText("장소 이름을 적어 주세요")).toHaveCount(0);
    await publish(page).click();
    await expectPublished(page, "서울숲 산책");
    const place = savedPlace();
    expect(place.name).toBe("우리만 아는 벤치");
    // 처음 보이는 것은 한국이다.
    expect(place.lat).toBeGreaterThan(30);
    expect(place.lat).toBeLessThan(42);
  });

  test("장소를 지우고 다시 고를 수 있다", async ({ page }) => {
    await choosePlace(page);
    await expect(map(page)).toBeVisible();
    await button(page, "장소 빼기").click();
    await expect(field(page, "글에 보일 이름")).toHaveCount(0);
    await expect(map(page)).toHaveCount(0);
    await expect(button(page, "지도에서 찍기")).toBeVisible();
    await expect.poll(() => keptPlace(page)).toBeNull();
    await choosePlace(page);
    await expect(pin(page)).toHaveCount(1);
  });

  test("지도가 안 떠도 검색과 나머지는 그대로 된다", async ({ page }) => {
    const refuse = (route: Route) => route.abort();
    await page.route("https://tiles.openfreemap.org/**", refuse);
    await unfold(page, "place");
    await button(page, "지도에서 찍기").click();
    await expect(info(page).getByText("지도를 불러오지 못했어요")).toBeVisible();
    await choosePlace(page);
    await page.unroute("https://tiles.openfreemap.org/**", refuse);
    await button(page, "다시 불러오기").click();
    await expect(pin(page)).toHaveCount(1);
    await publish(page).click();
    await expectPublished(page, "서울숲 산책");
  });

  test("지도 코드는 장소가 있거나 지도에서 찍을 때만 불러온다", async ({ page }) => {
    const asked: string[] = [];
    page.on("request", (request) => /openfreemap|maplibre/.test(request.url()) && asked.push(request.url()));
    await search(page, "서울숲");
    await expect(results(page)).toBeVisible();
    expect(asked).toEqual([]);
    await button(page, "지도에서 찍기").click();
    await expect(map(page)).toBeVisible();
    expect(asked.length).toBeGreaterThan(0);
  });
});

test("폰에서 한 손가락으로 지도 위를 밀면 화면이 스크롤되고, 핀은 한 손가락으로 끈다", async ({ browser, baseURL, browserName }) => {
  test.skip(browserName !== "chromium", "손가락 신호는 Chromium에만 보낼 수 있다");
  const context = await browser.newContext({ baseURL, viewport: { width: 360, height: 664 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3, locale: "ko-KR", timezoneId: "Asia/Seoul" });
  try {
    const page = await context.newPage();
    page.on("pageerror", (error) => pageErrors.push(error));
    await mockBrowserServices(page);
    await login(page);
    await open(page);
    await search(page, "서울숲");
    await results(page).getByRole("button", { name: /^서울숲 / }).tap();
    await expect(pin(page)).toHaveCount(1);
    await expect.poll(() => keptPlace(page)).not.toBeNull();
    await map(page).evaluate((el) => el.scrollIntoView({ block: "center" }));
    const box = await settled(map(page));
    const before = await keptPlace(page);

    const touch = await context.newCDPSession(page);
    const swipe = async (from: { x: number; y: number }, by: { x: number; y: number }) => {
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
      for (let step = 1; step <= 12; step++)
        await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from.x + (by.x * step) / 12, y: from.y + (by.y * step) / 12 }] });
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    const scrolled = () => page.evaluate(() => window.scrollY);
    const start = await scrolled();
    await swipe({ x: box.x + 40, y: box.y + box.height - 20 }, { x: 0, y: -120 });
    await expect.poll(scrolled).toBeGreaterThan(start + 60);
    expect(await keptPlace(page)).toEqual(before);

    // 흘러가던 것이 멎은 뒤에 핀을 끈다.
    const at = middle(await settled(pin(page)));
    const rest = await scrolled();
    await swipe(at, { x: 50, y: 40 });
    await expect.poll(async () => (await keptPlace(page))?.lng).toBeGreaterThan(before!.lng);
    expect((await keptPlace(page))!.lat).toBeLessThan(before!.lat);
    expect(await scrolled()).toBe(rest);

    // 한 번 누르면 그 자리로 간다.
    const moved = await keptPlace(page);
    await map(page).tap({ position: { x: 30, y: 30 } });
    await expect.poll(async () => (await keptPlace(page))?.lng).toBeLessThan(moved!.lng);
  } finally {
    await context.close();
  }
});

/* ---------- 날씨 ---------- */

test.describe("날씨", () => {
  test.beforeEach(({ page }) => login(page));

  test("장소와 날짜를 정하면 날씨와 기온이 채워지고 O도 바뀐다. 날짜를 바꾸면 다시 채운다", async ({ page }) => {
    const asked = countRequests(page, "/api/weather");
    await open(page);
    await title(page).fill("비 오는 날");
    await expectMark(page, "none");
    // 장소가 없으면 찾지 않는다.
    await pickDate(page, "2026-12-01");
    await unfold(page, "sky");
    await expect(info(page).getByText("장소를 정하면 자동으로 채워요")).toBeVisible();
    await choosePlace(page);
    await expect(sky(page)).toHaveText("비 12°");
    await expectMark(page, "rain");
    expect(asked).toHaveLength(1);
    expect(Object.fromEntries(asked[0]!.searchParams)).toEqual({ lat: "37.54", lng: "127.04", date: "2026-12-01", time: "day" });
    await unfold(page, "sky");
    await expect(pick(page, "비")).toBeChecked();
    await expect(info(page).getByText("12월 1일 서울숲 날씨로 채웠어요")).toBeVisible();

    const { reply, query } = await hold(page, "**/api/weather*");
    await pickDate(page, "2026-12-02");
    await expect(info(page).getByText("날씨를 찾는 중이에요").first()).toBeVisible();
    // 앞의 날씨가 새 날짜의 날씨인 것처럼 올라가지 않는다. 곧 바뀔 날씨의 기온은 고칠 수 없다.
    await expect(publish(page)).toBeDisabled();
    await unfold(page, "sky");
    await expect(field(page, "기온")).toBeDisabled();
    await reply(0, { weather: "snow", temp: -3 });
    expect(query(0).get("date")).toBe("2026-12-02");
    await expect(pick(page, "눈")).toBeChecked();
    await expect(field(page, "기온")).toHaveValue("-3");
    await expectMark(page, "snow");
    await publish(page).click();
    await expectPublished(page, "비 오는 날");
    await expect(post(page).locator(".where")).toContainText("눈 -3°");
    expect(saved()[0]!.time).toBe("day");
  });

  test("시간대를 고르는 곳이 없다", async ({ page }) => {
    await open(page);
    for (const which of ["day", "sky"] as const) {
      await unfold(page, which);
      await expect(info(page)).not.toContainText(/노을|밤|시간대/);
    }
  });

  test("잇달아 바꾸면 마지막 것만 찾고, 늦게 온 앞의 답은 버린다", async ({ page }) => {
    const { waiting, reply, query } = await hold(page, "**/api/weather*");
    await open(page);
    await choosePlace(page);
    await expect.poll(() => waiting.length).toBe(1);
    await reply(0, { weather: "rain", temp: 20 });
    await expect(sky(page)).toHaveText("비 20°");
    await pickDate(page, "2026-12-01");
    await expect.poll(() => waiting.length).toBe(2);
    await pickDate(page, "2026-12-03");
    await expect.poll(() => waiting.length).toBe(3);
    expect(query(2).get("date")).toBe("2026-12-03");
    await reply(2, { weather: "partly", temp: 5 });
    await expect(sky(page)).toHaveText("구름 조금 5°");
    await reply(1, { weather: "rain", temp: 20 });
    await expect(sky(page)).toHaveText("구름 조금 5°");

    // 찾는 동안 직접 고르면 그것이 이긴다. 앞의 날짜에서 찾은 기온은 함께 남지 않는다.
    await pickDate(page, "2026-12-04");
    await expect.poll(() => waiting.length).toBe(4);
    await pickWeather(page, "눈");
    await expect(publish(page)).toBeEnabled();
    await reply(3, { weather: "rain", temp: 20 });
    await expectMark(page, "snow");
    await expect(field(page, "기온")).toHaveValue("");
    await expect(field(page, "기온")).toBeEnabled();
  });

  /** 날짜마다 다른 날씨. broken에 넣은 날짜는 찾지 못한다. */
  async function weatherByDate(page: Page, byDate: Record<string, { weather: string; temp: number }>) {
    const broken = new Set<string>();
    await page.route("**/api/weather*", (route) => {
      const date = new URL(route.request().url()).searchParams.get("date")!;
      return broken.has(date) || !byDate[date] ? route.abort() : route.fulfill({ json: byDate[date] });
    });
    return broken;
  }
  const NOT_FOUND = "그날의 날씨를 찾지 못했어요. 직접 골라 주세요";

  test("날짜를 바꿨다가 되돌렸는데 못 찾으면, 그 사이 찾은 다른 날의 날씨를 남기지 않는다", async ({ page }) => {
    const broken = await weatherByDate(page, { "2026-12-01": { weather: "rain", temp: 12 }, "2026-12-02": { weather: "snow", temp: -9 } });
    await plantDraft(page, draftOf({ title: "쓰던 글", date: "2026-12-01", weather: "rain", temp: 12, place: { name: "서울숲", lat: 37.5444, lng: 127.0374 } }));
    await open(page);
    await expect(sky(page)).toHaveText("비 12°");
    await pickDate(page, "2026-12-02");
    await expect(sky(page)).toHaveText("눈 -9°");
    broken.add("2026-12-01");
    await pickDate(page, "2026-12-01");
    await expect(sky(page)).toHaveText("날씨 고르기");
    await unfold(page, "sky");
    await expect(info(page).getByText(NOT_FOUND)).toBeVisible();
    await expect(pick(page, "눈")).not.toBeChecked();
    await pickBoard(page, "일상");
    await publish(page).click();
    await expectPublished(page, "쓰던 글");
    expect(saved()[0]).toMatchObject({ weather: null, temp: null });
  });

  test("날짜를 바꾸고 답이 오기 전에 떠났다가 이어 쓰면, 앞 날짜의 날씨를 믿지 않는다", async ({ page }) => {
    const { reply, waiting } = await hold(page, "**/api/weather*");
    await open(page);
    await title(page).fill("쓰던 글");
    await pickDate(page, "2026-12-01");
    await choosePlace(page);
    await reply(0, { weather: "snow", temp: -9 });
    await expect(sky(page)).toHaveText("눈 -9°");
    await pickDate(page, "2026-11-01");
    await expect.poll(() => waiting.length).toBe(2);
    await page.unroute("**/api/weather*");
    await page.route("**/api/weather*", (route) => route.abort());
    await page.reload();
    await expectDate(page, "2026-11-01");
    await expect(sky(page)).toHaveText("날씨 고르기");
    await unfold(page, "sky");
    await expect(info(page).getByText(NOT_FOUND)).toBeVisible();
    await expectMark(page, "none");
  });

  test("그 날짜와 장소에서 찾은 날씨는, 이어 쓸 때 다시 묻지 않고 그대로다. 시간대가 밤인 옛 보관본도", async ({ page }) => {
    const asked = countRequests(page, "/api/weather");
    await plantDraft(
      page,
      draftOf(
        { title: "쓰던 글", date: "2026-12-01", time: "night", weather: "snow", temp: -4, place: { name: "서울숲", lat: 37.5444, lng: 127.0374 } },
        { weatherFrom: "/api/weather?lat=37.54&lng=127.04&date=2026-12-01&time=night" },
      ),
    );
    await open(page);
    await expect(sky(page)).toHaveText("눈 -4°");
    await expect(publish(page)).toBeEnabled();
    // 찾기를 기다리는 시간보다 오래
    await page.waitForTimeout(1000);
    expect(asked).toHaveLength(0);
    await expect(sky(page)).toHaveText("눈 -4°");
  });

  test("못 찾으면 알려주고 직접 고르게 한다. 앞의 날짜에서 찾은 날씨는 남기지 않는다", async ({ page }) => {
    await open(page);
    await choosePlace(page);
    await expect(sky(page)).toHaveText("비 12°");
    await page.route("**/api/weather*", (route) => route.fulfill({ json: { weather: null, temp: null } }));
    await pickDate(page, "2026-12-01");
    await expect(sky(page)).toHaveText("날씨 고르기");
    await expectMark(page, "none");
    await expect(publish(page)).toBeEnabled();
    await unfold(page, "sky");
    await expect(info(page).getByText(NOT_FOUND)).toBeVisible();
    await pickWeather(page, "흐림");
    await expect(info(page).getByText("그날의 날씨를 찾지 못했어요")).toHaveCount(0);
    await expectMark(page, "cloudy");
  });

  test("직접 고른 날씨는 날짜와 장소를 바꿔도 그대로. '자동으로 되돌리기'로 푼다", async ({ page }) => {
    const asked = countRequests(page, "/api/weather");
    await open(page);
    await choosePlace(page);
    await expect(sky(page)).toHaveText("비 12°");
    await unfold(page, "sky");
    const back = button(page, "자동으로 되돌리기");
    await expect(back).toHaveCount(0);
    await field(page, "기온").fill("9");
    await expect(back).toBeVisible();
    await pickWeather(page, "맑음");
    await pickDate(page, "2026-12-01");
    await search(page, "서울숲");
    await results(page).getByRole("button").nth(1).click();
    // 찾기를 기다리는 시간보다 오래
    await page.waitForTimeout(1500);
    expect(asked).toHaveLength(1);
    await expect(sky(page)).toHaveText("맑음 9°");

    await unfold(page, "sky");
    await expect(info(page).getByText("직접 골랐어요.")).toBeVisible();
    await back.click();
    await expect(pick(page, "비")).toBeChecked();
    await expect(field(page, "기온")).toHaveValue("12");
    expect(asked).toHaveLength(2);
    expect(asked[1]!.searchParams.get("date")).toBe("2026-12-01");
    await expect(back).toHaveCount(0);
  });

  test("영하의 기온을 적는다. 읽을 수 없으면 까닭을 알려준다", async ({ page }) => {
    await openDaily(page);
    const temp = field(page, "기온");
    // 날씨가 없으면 기온도 쓰이지 않는다.
    await unfold(page, "sky");
    await expect(temp).toHaveCount(0);
    await pickWeather(page, "눈");
    // 숫자 자판에는 빼기가 없다.
    expect(await temp.evaluate((el: HTMLInputElement) => [el.type, el.inputMode])).toEqual(["text", ""]);
    await temp.pressSequentially("-");
    const reason = info(page).getByText("기온은 -90에서 60 사이의 숫자로 적어 주세요");
    await expect(reason).toHaveCount(0);
    await temp.blur();
    await expect(reason).toBeVisible();
    // 접어도 까닭은 보이고, 올리기를 누르면 다시 펼쳐서 데려간다.
    await fold(page);
    await expect(reason).toBeVisible();
    await publish(page).click();
    await expect(temp).toBeFocused();
    await expect(reason).toHaveCount(1);
    await expect(page).toHaveURL("/write");
    await temp.fill("−7");
    await temp.blur();
    await expect(reason).toHaveCount(0);
    await expect(temp).toHaveValue("-7");
    await publish(page).click();
    await expectPublished(page, "집에서 보낸 날");
    await expect(post(page).locator(".where")).toContainText("눈 -7°");
  });

  test("날씨 '없음'을 고르면 글에 날씨가 없다", async ({ page }) => {
    await open(page);
    await title(page).fill("날씨는 비밀");
    await choosePlace(page);
    await expect(sky(page)).toHaveText("비 12°");
    await pickWeather(page, "없음");
    await expectMark(page, "none");
    await expect(field(page, "기온")).toHaveCount(0);
    await publish(page).click();
    await expectPublished(page, "날씨는 비밀");
    await expect(post(page).locator(".where > *")).toHaveCount(2);
    expect(saved()[0]).toMatchObject({ weather: null, temp: null });
  });
});

/* ---------- 찾아보는 사이 로그인이 풀림 ---------- */

test.describe("로그인이 풀린 채 찾아보면, 못 찾은 것과 다르게 알리고 로그인한 뒤 이어서 찾는다", () => {
  const part = (page: Page, name: string) => info(page).getByRole("region", { name });
  const expired = (page: Page, name: string) => part(page, name).getByText("로그인이 풀렸어요. 새 탭에서 로그인한 뒤, 여기로 돌아와 ‘다시 시도’를 눌러 주세요.");

  /** 알림을 보고, 로그인하고, 다시 찾는다. */
  async function loginAndRetry(page: Page, name: string) {
    await expect(expired(page, name)).toBeVisible();
    await login(page);
    await part(page, name).getByRole("button", { name: "다시 시도", exact: true }).click();
    await expect(expired(page, name)).toHaveCount(0);
    // 사라진 단추의 초점은 그 부분에 남는다.
    await expect(part(page, name)).toBeFocused();
  }

  test.beforeEach(({ page }) => login(page));

  test("장소", async ({ page }) => {
    await open(page);
    await title(page).fill("쓰던 글");
    await page.context().clearCookies();
    await search(page, "서울숲");
    const link = part(page, "장소").getByRole("link", { name: "로그인", exact: true });
    const [other] = await Promise.all([page.waitForEvent("popup"), link.click()]);
    await expect(other).toHaveURL("/login?next=/");
    await other.close();
    await loginAndRetry(page, "장소");
    await expect(results(page).getByRole("button")).toHaveCount(2);
    await expect(field(page, "장소 검색")).toHaveValue("서울숲");
    await expect(title(page)).toHaveValue("쓰던 글");
  });

  test("날씨", async ({ page }) => {
    await open(page);
    await choosePlace(page);
    await expect(sky(page)).toHaveText("비 12°");
    await page.context().clearCookies();
    await pickDate(page, "2026-12-01");
    await unfold(page, "sky");
    await expect(expired(page, "날씨")).toBeVisible();
    await expect(info(page).getByText("그날의 날씨를 찾지 못했어요")).toHaveCount(0);
    await loginAndRetry(page, "날씨");
    await expect(field(page, "기온")).toHaveValue("12");
    await expect(pick(page, "비")).toBeChecked();
  });

  test("노래", async ({ page }) => {
    await openDaily(page);
    await page.context().clearCookies();
    await giveLink(page, `${LINK}?t=65`);
    await expect(expired(page, "노래")).toBeVisible();
    await expect(info(page).getByText("노래 정보를 가져오지 못했어요")).toHaveCount(0);
    await field(page, "시작 시간").fill("1:30");
    await field(page, "시작 시간").blur();
    // 이 화면을 떠났다 와도 다시 확인하게, 확인하지 못한 링크로 보관한다.
    await expect.poll(async () => (await readDraft(page))?.typed?.link).toBe(LINK);
    await loginAndRetry(page, "노래");
    await expect(field(page, "곡 제목")).toHaveValue("시험 노래");
    await expect(field(page, "시작 시간")).toHaveValue("1:30");
    await publish(page).click();
    await expectPublished(page, "집에서 보낸 날");
    expect(saved()[0]!.song).toMatchObject({ videoId: VIDEO, title: "시험 노래", start: 90 });
  });
});

/* ---------- 노래 ---------- */

test.describe("노래", () => {
  test.beforeEach(async ({ page }) => {
    await login(page);
    await openDaily(page);
  });

  test("링크를 붙이면 그 자리에 영상, 제목, 가수, 막대가 생긴다. 저절로 켜지지는 않고, t=65면 시작이 1:05", async ({ page }) => {
    await expect(page.locator(".write-player")).toHaveCount(0);
    await giveLink(page, `${LINK}?t=65`);
    await expect(info(page).getByText("재생할 수 있어요")).toBeVisible();
    await expect(field(page, "유튜브 링크")).toHaveCount(0);
    await expect(handle(page, "시작")).toHaveAttribute("aria-valuenow", "65");
    await expect(handle(page, "끝")).toHaveAttribute("aria-valuenow", "240");
    await expect(field(page, "곡 제목")).toHaveValue("시험 노래");
    await expect(field(page, "가수")).toHaveValue("시험 가수");
    await expect(field(page, "시작 시간")).toHaveValue("1:05");
    await expect(field(page, "끝 시간")).toHaveValue("");

    const frame = page.locator(".write-player iframe");
    await expect(frame).toBeVisible();
    await frame.scrollIntoViewIfNeeded();
    const { width, height } = (await frame.boundingBox())!;
    expect(width).toBeGreaterThanOrEqual(200);
    expect(height).toBeGreaterThanOrEqual(200);
    // 그 위에 아무것도 없고, 누르기 전에는 켜지지 않는다.
    const covering = await frame.evaluate((el) => {
      const { x, y, width: w, height: h } = el.getBoundingClientRect();
      return [0.03, 0.5, 0.97].flatMap((dx) => [0.03, 0.5, 0.97].map((dy) => document.elementFromPoint(x + w * dx, y + h * dy))).filter((top) => top !== el).map((top) => top?.className);
    });
    expect(covering).toEqual([]);
    expect((await calls(page)).map(({ method }) => method)).not.toContain("loadVideoById");

    await field(page, "곡 제목").fill("고친 제목");
    await publish(page).click();
    await expectPublished(page, "집에서 보낸 날");
    expect(saved()[0]!.song).toEqual({ videoId: VIDEO, title: "고친 제목", artist: "시험 가수", start: 65, end: null } satisfies Song);
  });

  test("붙여넣으면 칸을 떠나지 않아도 확인하고, 초점은 노래에 남는다", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "클립보드는 Chromium에서만 시험한다");
    await title(page).fill(LINK);
    await title(page).press("Control+a");
    await title(page).press("Control+x");
    await field(page, "유튜브 링크").focus();
    await page.keyboard.press("Control+v");
    await expect(info(page).getByText("재생할 수 있어요")).toBeVisible();
    await expect(info(page).getByRole("region", { name: "오늘의 노래" })).toBeFocused();
    await expect(field(page, "곡 제목")).toHaveValue("시험 노래");
  });

  test("영상 링크가 아니면 까닭을 알려주고 막는다. '노래 빼기'로 푼다", async ({ page }) => {
    const reason = info(page).getByText("유튜브 링크를 넣어 주세요");
    await field(page, "유튜브 링크").pressSequentially("youtu.be/");
    await expect(reason).toHaveCount(0);
    await field(page, "유튜브 링크").blur();
    await expect(reason).toBeVisible();
    await publish(page).click();
    await expect(field(page, "유튜브 링크")).toBeFocused();
    await giveLink(page, LINK);
    await expect(reason).toHaveCount(0);
    await expect(field(page, "곡 제목")).toHaveValue("시험 노래");
    await button(page, "노래 빼기").click();
    await expect(field(page, "유튜브 링크")).toHaveValue("");
    await expect(field(page, "유튜브 링크")).toBeFocused();
    await expect(field(page, "곡 제목")).toHaveCount(0);
    await expect(page.locator(".write-player")).toHaveCount(0);
    await publish(page).click();
    await expectPublished(page, "집에서 보낸 날");
    expect(saved()[0]!.song).toBeNull();
  });

  test("다른 노래로 바꾸려면 빼고 넣는다. 늦게 온 답은 그 뒤에 넣은 노래를 덮지 않는다", async ({ page }) => {
    const { reply, query } = await hold(page, "**/api/song*");
    const found = (name: string) => ({ videoId: "x", start: null, status: "ok", title: name, artist: `${name} 가수` });
    await giveLink(page, "https://youtu.be/AAAAAAAAAAA");
    await expect(info(page).getByText("노래를 확인하는 중이에요").first()).toBeVisible();
    await expect(publish(page)).toBeDisabled();
    await button(page, "노래 빼기").click();
    await giveLink(page, "https://youtu.be/BBBBBBBBBBB?t=5");
    await reply(1, found("둘째"));
    expect(query(1).get("url")).toBe("https://youtu.be/BBBBBBBBBBB?t=5");
    await expect(field(page, "곡 제목")).toHaveValue("둘째");
    await reply(0, found("첫째"));
    await expect(field(page, "곡 제목")).toHaveValue("둘째");
    await expect(field(page, "시작 시간")).toHaveValue("0:05");

    // 답을 기다리는 동안 적은 제목은 남고, 비어 있는 가수만 채운다.
    await button(page, "노래 빼기").click();
    await giveLink(page, "https://youtu.be/CCCCCCCCCCC");
    await expect(field(page, "곡 제목")).toHaveValue("");
    await expect(field(page, "시작 시간")).toHaveValue("");
    await field(page, "곡 제목").fill("내가 적은 제목");
    await reply(2, found("셋째"));
    await expect(field(page, "가수")).toHaveValue("셋째 가수");
    await expect(field(page, "곡 제목")).toHaveValue("내가 적은 제목");
    await expect(publish(page)).toBeEnabled();
  });

  test("손잡이를 끌거나, '여기부터'와 '여기까지'를 누르거나, 시간을 적으면 같은 구간이 된다", async ({ page }) => {
    await giveLink(page, LINK);
    const range = async (start: string, end: string) => {
      await expect(field(page, "시작 시간")).toHaveValue(start);
      await expect(field(page, "끝 시간")).toHaveValue(end);
      const seconds = (clock: string, none: number) => (clock ? clock.split(":").reduce((sum, part) => sum * 60 + Number(part), 0) : none);
      await expect(handle(page, "시작")).toHaveAttribute("aria-valuenow", String(seconds(start, 0)));
      await expect(handle(page, "끝")).toHaveAttribute("aria-valuenow", String(seconds(end, 240)));
    };
    await range("", "");
    await expect(button(page, "여기부터")).toBeDisabled();
    await button(page, "구간 들어보기").click();
    await expect(button(page, "일시정지")).toBeVisible();
    await setTime(page, 65.8);
    await button(page, "여기부터").click();
    await setTime(page, 108.2);
    await button(page, "여기까지").click();
    await range("1:05", "1:48");
    // 새 끝을 바로 따라서 처음으로 돌아간다.
    await expect.poll(async () => (await seeks(page)).at(-1)).toBe(65);

    const slide = async (name: string, to: number) => {
      const box = (await handle(page, name).boundingBox())!;
      const now = Number(await handle(page, name).getAttribute("aria-valuenow"));
      const [x, y] = await onBar(page, now);
      expect(x).toBeGreaterThan(box.x);
      expect(x).toBeLessThan(box.x + box.width);
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(...(await onBar(page, to)), { steps: 4 });
      await page.mouse.up();
    };
    await slide("시작", 120);
    // 10초보다 좁아지지 않는다. 붙어 있어도 하나씩 잡힌다.
    await range("1:38", "1:48");
    await slide("끝", 300);
    await slide("시작", -50);
    await range("", "");

    await field(page, "시작 시간").fill("65");
    await field(page, "끝 시간").fill("1:48");
    await field(page, "끝 시간").blur();
    await range("1:05", "1:48");
    await publish(page).click();
    await expectPublished(page, "집에서 보낸 날");
    expect(saved()[0]!.song).toMatchObject({ start: 65, end: 108 });
  });

  test("손잡이는 화살표로 1초, Page Up과 Page Down으로 10초", async ({ page }) => {
    await giveLink(page, `${LINK}?t=65`);
    await expect(handle(page, "시작")).toBeEnabled();
    const press = async (name: string, key: string, seconds: number, text: string) => {
      await handle(page, name).press(key);
      await expect(handle(page, name)).toHaveAttribute("aria-valuenow", String(seconds));
      await expect(handle(page, name)).toHaveAttribute("aria-valuetext", text);
    };
    await press("시작", "ArrowRight", 66, "1:06");
    await press("시작", "ArrowDown", 65, "1:05");
    await press("시작", "PageUp", 75, "1:15");
    await press("시작", "PageDown", 65, "1:05");
    await press("끝", "PageDown", 230, "3:50");
    await press("끝", "ArrowLeft", 229, "3:49");
    await press("끝", "Home", 75, "1:15");
    await press("끝", "End", 240, "4:00");
    await press("시작", "Home", 0, "0:00");
  });

  test("길이를 아직 모르면 손잡이는 못 쓰고 시간 칸은 쓸 수 있다. 알게 되면 쓸 수 있다", async ({ page }) => {
    await page.addInitScript(() => void ((window as unknown as { __yt: object }).__yt = { duration: 0 }));
    await page.reload();
    await expect(title(page)).toBeVisible();
    await giveLink(page, LINK);
    await expect(info(page).getByText("재생할 수 있어요")).toBeVisible();
    await expect(handle(page, "시작")).toBeDisabled();
    await expect(handle(page, "끝")).toBeDisabled();
    await field(page, "시작 시간").fill("1:05");
    await button(page, "구간 들어보기").click();
    await expect.poll(() => lastLoad(page)).toEqual(["loadVideoById", VIDEO, 65]);
    await page.evaluate(() => void ((window as unknown as { __yt: { duration: number } }).__yt.duration = 240));
    await expect(handle(page, "시작")).toBeEnabled();
    await expect(handle(page, "시작")).toHaveAttribute("aria-valuenow", "65");
  });

  test("'구간 들어보기'는 글에서처럼 커지고, 끝에서 작아지고, 처음으로 돌아간다", async ({ page }) => {
    await giveLink(page, `${LINK}?t=65`);
    await field(page, "끝 시간").fill("1:48");
    await button(page, "구간 들어보기").click();
    await expect.poll(() => lastLoad(page)).toEqual(["loadVideoById", VIDEO, 65]);
    await expect.poll(() => preview(page, (player) => player.volume)).toBe(60);
    await setTime(page, 106.7);
    await expect.poll(() => preview(page, (player) => player.volume)).toBeLessThan(30);
    await setTime(page, 108);
    await expect.poll(async () => (await seeks(page)).at(-1)).toBe(65);
    await expect.poll(() => preview(page, (player) => player.volume)).toBe(60);
    // 듣는 곳보다 뒤로 시작을 옮기면 거기로 옮겨 간다.
    await handle(page, "시작").press("PageUp");
    await expect.poll(async () => (await seeks(page)).at(-1)).toBe(75);
    // 멈췄다가 다시 누르면 듣던 곳에서 이어진다.
    await setTime(page, 90);
    await button(page, "일시정지").click();
    await button(page, "구간 들어보기").click();
    await expect(button(page, "일시정지")).toBeVisible();
    expect(await preview(page, (player) => player.time)).toBe(90);
  });

  test("10초보다 짧은 구간, 끝이 시작보다 앞이면 이유를 알려주고 못 올린다", async ({ page }) => {
    await giveLink(page, `${LINK}?t=65`);
    await expect(field(page, "곡 제목")).toHaveValue("시험 노래");
    const sent = countRequests(page, "/api/posts");
    for (const [end, reason] of [
      ["1:10", "노래 구간은 10초 이상이어야 해요"],
      ["0:40", "끝은 시작보다 뒤여야 해요"],
      ["1:4x", "시간은 1:05처럼 적어 주세요"],
    ] as const) {
      await field(page, "끝 시간").fill(end);
      await field(page, "끝 시간").blur();
      await expect(info(page).getByText(reason)).toBeVisible();
      await expect(field(page, "끝 시간")).toHaveAccessibleDescription(reason);
      await expect(button(page, "구간 들어보기")).toBeDisabled();
      await publish(page).click();
      await expect(field(page, "끝 시간")).toBeFocused();
    }
    expect(sent).toHaveLength(0);
    await field(page, "끝 시간").fill("75");
    await field(page, "끝 시간").blur();
    await expect(field(page, "끝 시간")).toHaveValue("1:15");
    await publish(page).click();
    await expectPublished(page, "집에서 보낸 날");
    expect(saved()[0]!.song).toMatchObject({ start: 65, end: 75 });
  });

  test("예전 화면에서 노래를 두고 적다 만 링크는 버려서, 올리기를 막지 않는다", async ({ page }) => {
    await expect.poll(async () => (await readDraft(page))?.input.title).toBe("집에서 보낸 날");
    const song = { videoId: VIDEO, title: "내 노래", artist: "", start: null, end: null };
    await page.evaluate((draft) => localStorage.setItem("ols-draft:new", draft), JSON.stringify(draftOf({ title: "쓰던 글", song }, { typed: { link: "youtu.be/" } })));
    await page.evaluate(() => location.reload());
    await expect(field(page, "곡 제목")).toHaveValue("내 노래");
    await pickBoard(page, "일상");
    await publish(page).click();
    await expectPublished(page, "쓰던 글");
    expect(saved()[0]!.song).toEqual(song);
  });

  test("확인하기 전에 떠났던 링크는 이어 쓸 때 확인한다", async ({ page }) => {
    // 지금 글을 다 보관한 뒤라서, 떠날 때 다시 보관하지 않는다.
    await expect.poll(async () => (await readDraft(page))?.input.title).toBe("집에서 보낸 날");
    await page.evaluate((draft) => localStorage.setItem("ols-draft:new", draft), JSON.stringify(draftOf({ title: "쓰던 글" }, { typed: { link: `${LINK}?t=65` } })));
    await page.evaluate(() => location.reload());
    await expect(title(page)).toHaveValue("쓰던 글");
    await expect(field(page, "곡 제목")).toHaveValue("시험 노래");
    await expect(field(page, "시작 시간")).toHaveValue("1:05");
  });

  const READERS = "이대로 올리면 읽는 사람에게는 곡 제목과 유튜브 링크만 보여요.";

  test("퍼가기가 막힌 영상은 알려주고, 노래 없이 올릴 수 있다", async ({ page }) => {
    const { reply } = await hold(page, "**/api/song*");
    await giveLink(page, LINK);
    await reply(0, { videoId: VIDEO, start: null, status: "blocked" });
    await expect(info(page).getByText("퍼가기가 막힌 영상이에요")).toBeVisible();
    await expect(info(page).getByText(READERS)).toBeVisible();
    await expect(page.locator(".write-player")).toHaveCount(0);
    await expect(publish(page)).toBeEnabled();
    await button(page, "노래 빼기").click();
    await publish(page).click();
    await expectPublished(page, "집에서 보낸 날");
    expect(saved()[0]!.song).toBeNull();
  });

  for (const [code, reason] of [
    [101, "퍼가기가 막힌 영상이에요"],
    [150, "퍼가기가 막힌 영상이에요"],
    [100, "지워졌거나 비공개인 영상이에요"],
    [5, "재생할 수 없는 영상이에요"],
  ] as const)
    test(`플레이어가 ${code}번 오류를 내면 까닭을 알려주고, 노래와 함께 올릴 수 있다`, async ({ page }) => {
      await giveLink(page, LINK);
      await expect(info(page).getByText("재생할 수 있어요")).toBeVisible();
      await button(page, "구간 들어보기").click();
      await fail(page, code);
      await expect(info(page).getByText(reason)).toBeVisible();
      await expect(info(page).getByText(READERS)).toBeVisible();
      await expect(info(page).getByText("재생할 수 있어요")).toHaveCount(0);
      await expect(page.locator(".write-player")).toHaveCount(0);
      if (code !== 101) return;
      await publish(page).click();
      await expectPublished(page, "집에서 보낸 날");
      expect(saved()[0]!.song).toMatchObject({ videoId: VIDEO, title: "시험 노래" });
    });

  test("유튜브가 안 열리거나 노래 정보를 못 받아도 노래를 적어서 올린다", async ({ page }) => {
    await page.route("https://www.youtube.com/iframe_api*", (route) => route.abort());
    await page.route("**/api/song*", (route) => route.fulfill({ json: { videoId: VIDEO, start: null, status: "unavailable" } }));
    await page.reload();
    await expect(title(page)).toBeVisible();
    await giveLink(page, LINK);
    await expect(info(page).getByText("노래 정보를 가져오지 못했어요. 곡 제목과 가수를 직접 적어 주세요")).toBeVisible();
    await expect(info(page).getByText("지금은 들어볼 수 없어요. 시간은 직접 적을 수 있어요")).toBeVisible();
    await expect(info(page).locator(".cut")).toHaveCount(0);
    await field(page, "곡 제목").fill("밤편지");
    await field(page, "시작 시간").fill("0:30");
    await publish(page).click();
    await expect(page).toHaveURL(/\/post\//);
    expect(saved()[0]!.song).toEqual({ videoId: VIDEO, title: "밤편지", artist: "", start: 30, end: null });
  });

  test("다른 탭으로 가면 미리듣기가 멈추고, 돌아오면 이어진다", async ({ page }) => {
    await giveLink(page, LINK);
    await button(page, "구간 들어보기").click();
    await expect.poll(() => preview(page, (player) => player.state)).toBe(1);
    const setHidden = (hidden: boolean) =>
      page.evaluate((value) => {
        Object.defineProperty(document, "hidden", { configurable: true, get: () => value });
        document.dispatchEvent(new Event("visibilitychange"));
      }, hidden);
    await setHidden(true);
    await expect.poll(() => preview(page, (player) => player.state)).toBe(2);
    await setHidden(false);
    await expect.poll(() => preview(page, (player) => player.state)).toBe(1);
  });

  test("미리듣기에서 멈춘 것은 글 화면에 남지 않아서, 올린 글의 노래가 바로 켜진다", async ({ page }) => {
    await giveLink(page, LINK);
    await button(page, "구간 들어보기").click();
    await button(page, "일시정지").click();
    await expect(button(page, "구간 들어보기")).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem("ols-music"))).toBeNull();
    await publish(page).click();
    await expectPublished(page, "집에서 보낸 날");
    await expect(post(page).getByRole("region", { name: "오늘의 노래" }).getByRole("button", { name: "일시정지", exact: true })).toBeVisible();
  });
});

/* ---------- 대표 사진 ---------- */

test("대표 사진을 고르면 목록에 나온다", async ({ page }, testInfo) => {
  const { savePhoto } = await writer(page);
  const [first, second, third] = [await savePhoto(40, 60), await savePhoto(41, 60), await savePhoto(42, 60)];
  await plantDraft(
    page,
    draftOf({
      title: "사진이 많은 날",
      date: "2026-12-01",
      place: { name: "서울숲", lat: 37.5444, lng: 127.0374 },
      blocks: [
        { id: "1", type: "photo", photoId: first, caption: "" },
        { id: "2", type: "pair", photoIds: [second, third] },
      ],
    }),
  );
  await open(page);
  await pickBoard(page, "데이트");
  // 사진마다 단추가 있고, 대표인 사진의 것만 눌려 있다.
  const covers = page.locator(".write-slot .tag");
  const expectCover = (...states: string[]) => expect(covers).toHaveText(states.map((state) => new RegExp(`^${state}$`)));
  await expectCover("대표 사진", "대표 사진으로", "대표 사진으로");
  await expect(covers.nth(0)).toHaveAttribute("aria-pressed", "true");
  // 폰에서는 누른 조각에만 보인다.
  await page.getByRole("group", { name: /사진 두 장 조각/ }).locator("img").nth(1).click();
  await covers.nth(2).click();
  await expectCover("대표 사진으로", "대표 사진으로", "대표 사진");
  await expect.poll(async () => (await readDraft(page))?.input.coverPhotoId).toBe(third);

  // 고른 사진이 글에서 빠지면 다시 첫 사진이다.
  const pair = page.getByRole("group", { name: /사진 두 장 조각/ });
  await pair.getByRole("button", { name: "둘째 사진 빼기" }).click();
  await expectCover("대표 사진", "대표 사진으로");
  await covers.nth(1).click();
  await expectCover("대표 사진으로", "대표 사진");
  await publish(page).click();
  await expectPublished(page, "사진이 많은 날");
  expect(saved()[0]!.cover).toBe(second);

  await page.goto("/");
  await expect(row(page, "사진이 많은 날").locator("img")).toHaveAttribute("src", `/photos/${second}-thumb.webp`);
});

test("폰: 아직 누르지 않은 사진의 모서리를 눌러도 대표 사진이 바뀌지 않는다", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "phone", "phone만");
  const { savePhoto } = await writer(page);
  const [first, second] = [await savePhoto(400, 300), await savePhoto(401, 300)];
  await plantDraft(page, draftOf({ title: "사진 둘", blocks: [{ id: "1", type: "photo", photoId: first, caption: "" }, { id: "2", type: "photo", photoId: second, caption: "" }] }));
  await open(page);
  const slot = page.locator(".write-slot").nth(1);
  await expect(slot.locator("img")).toBeVisible();
  await slot.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const { x, y } = (await slot.boundingBox())!;
  await page.touchscreen.tap(x + 30, y + 20);
  const tag = slot.locator(".tag");
  await expect(tag).toBeVisible();
  await expect(tag).toHaveText("대표 사진으로");
  // 보인 뒤에 누르면 바뀐다.
  await page.touchscreen.tap(x + 30, y + 20);
  await expect(tag).toHaveText("대표 사진");
});

test("키보드만으로 조각을 넣고 옮기고 지우고 올린다", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "pc", "키보드가 있는 PC만");
  await login(page);
  await open(page);
  await pickBoard(page, "일상");
  const press = async (target: Locator, key = "Enter") => { await target.focus(); await page.keyboard.press(key); };
  const at = (position: number) => page.locator(".write-block").nth(position - 1);
  await field(page, "제목").focus();
  await page.keyboard.type("키보드로 쓴 날");
  const add = page.getByRole("group", { name: "조각 넣기" });
  await at(1).getByRole("textbox", { name: "글", exact: true }).focus();
  await page.keyboard.type("하나");
  await press(add.getByRole("button", { name: "+ 소제목" }));
  await page.keyboard.type("둘");
  await press(add.getByRole("button", { name: "+ 글", exact: true }));
  await page.keyboard.type("셋");
  // 손잡이에서 Tab으로 나머지 단추에 간다.
  const use = async (position: number, name: string) => {
    await at(position).getByRole("button", { name: "끌어서 옮기기" }).focus();
    const target = at(position).getByRole("button", { name, exact: true });
    await expect(async () => { await page.keyboard.press("Tab"); await expect(target).toBeFocused({ timeout: 50 }); }).toPass({ timeout: 3000, intervals: [0] });
    await page.keyboard.press("Enter");
  };
  await use(2, "위로 옮기기");
  await use(3, "지우기");
  // 묻는 줄이 나오면 초점은 "취소"에 있다. 하나 앞이 "지우기"다.
  await expect(page.getByRole("alertdialog").getByRole("button", { name: "취소" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  await expect(page.locator(".write-block")).toHaveCount(2);
  await press(publish(page));
  await expectPublished(page, "키보드로 쓴 날");
  await expect(page.locator(".post :is(.text, .part)")).toHaveText(["둘", "하나"]);
});

/* ---------- 올리기 ---------- */

test.describe("올리기", () => {
  test.beforeEach(({ page }) => login(page));

  test("필수 항목이 비면 그 칸으로 데려간다", async ({ page }) => {
    await open(page);
    const sent = countRequests(page, "/api/posts");
    await expect(page.getByText("제목을 적어 주세요")).toHaveCount(0);
    const bring = async (name: string, reason: string) => {
      await publish(page).click();
      await expect(field(page, name)).toBeFocused();
      await expect(field(page, name)).toBeInViewport();
      await expect(field(page, name)).toHaveAccessibleDescription(reason);
      await expect(page.getByText(reason)).toBeVisible();
    };
    await bring("제목", "제목을 적어 주세요");
    await page.keyboard.type("집에서 보낸 날");
    await expect(page.getByText("제목을 적어 주세요")).toHaveCount(0);
    await bring("장소 검색", "이 게시판은 장소가 필요해요. 찾아서 고르거나 지도에서 찍어 주세요");
    await pickBoard(page, "일상");
    await expect(page.getByText("이 게시판은 장소가 필요해요")).toHaveCount(0);
    expect(sent).toHaveLength(0);
    await publish(page).click();
    await expectPublished(page, "집에서 보낸 날");
  });

  test("게시판마다 장소가 필수인지 알려준다. 지운 게시판의 보관본은 다시 고르게 한다", async ({ page }) => {
    await plantDraft(page, draftOf({ title: "오래된 글", boardId: "gone" }));
    await open(page);
    await expect(boardButton(page)).toHaveText("게시판 고르기");
    await publish(page).click();
    await expect(boardButton(page)).toBeFocused();
    await expect(boardButton(page)).toHaveAccessibleDescription("게시판을 골라 주세요");
    await expect(info(page).getByText("게시판을 골라 주세요").last()).toBeVisible();
    await pickBoard(page, "데이트");
    await unfold(page, "place");
    await expect(info(page).getByText("이 게시판은 장소가 필요해요")).toBeVisible();
    await pickBoard(page, "일상");
    await expect(info(page).getByText("장소는 안 넣어도 돼요")).toBeVisible();
    await publish(page).click();
    await expectPublished(page, "오래된 글");
  });

  test("날짜는 이 기기의 오늘에서 시작하고, 앞날은 못 고른다", async ({ page }) => {
    await openDaily(page);
    const today = await page.evaluate(() => new Date().toLocaleDateString("sv-SE"));
    await expectDate(page, today);
    await unfold(page, "day");
    const days = panel(page).getByRole("group", { name: "날짜 고르기" }).getByRole("button");
    const [, , day] = today.split("-").map(Number) as [number, number, number];
    await expect(days.nth(day - 1)).toHaveAttribute("aria-pressed", "true");
    await expect(days.nth(day - 1)).toBeFocused();
    expect(await days.evaluateAll((list) => list.filter((el) => (el as HTMLButtonElement).disabled).length)).toBe((await days.count()) - day);
    const next = panel(page).getByRole("button", { name: "다음 달" });
    await expect(next).toHaveAttribute("aria-disabled", "true");
    const shown = panel(page).getByRole("status");
    const before = await shown.innerText();
    await next.click({ force: true });
    await expect(shown).toHaveText(before);
  });

  test("옛 보관본의 날짜가 앞날이면 까닭을 알려주고 날짜 칸으로 데려간다", async ({ page }) => {
    await plantDraft(page, draftOf({ title: "오래된 글", date: "2099-01-01" }));
    await open(page);
    await expect(info(page).getByText("미래 날짜는 쓸 수 없어요")).toBeVisible();
    await pickBoard(page, "일상");
    await publish(page).click();
    await expect(panel(page).getByRole("group", { name: "날짜 고르기" })).toBeFocused();
    await expect(page).toHaveURL("/write");
  });

  test("올리면 그 글이 열리고, 닫으면 첫 화면이다", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "글쓰기" }).first().click();
    await expect(title(page)).toBeVisible();
    await pickBoard(page, "일상");
    await title(page).fill("집에서 보낸 날");
    await body(page).click();
    await page.keyboard.type("영화를 봤다.");
    await expect.poll(async () => (await readDraft(page))?.input.title).toBe("집에서 보낸 날");
    await publish(page).click();
    await expectPublished(page, "집에서 보낸 날");
    await expect(post(page)).toContainText("영화를 봤다.");
    expect(await readDraft(page)).toBeNull();

    // 뒤로 가도 빈 글쓰기 화면이 나오지 않는다.
    await page.goBack();
    await expect(page).toHaveURL("/");
    await page.goForward();
    await expectPublished(page, "집에서 보낸 날");
    await post(page).getByRole("button", { name: "닫기" }).click();
    await expect(page).toHaveURL("/");
    await page.goto("/write");
    await expect(title(page)).toHaveValue("");
  });

  test("올리기를 두 번 눌러도 글은 하나", async ({ page }) => {
    await openDaily(page);
    let held: Route | undefined;
    let count = 0;
    await page.route("**/api/posts", (route) => {
      count++;
      held = route;
    });
    await publish(page).dblclick();
    await expect(publish(page)).toHaveText("올리는 중…");
    await expect(publish(page)).toBeDisabled();
    await expect.poll(() => count).toBe(1);
    await held!.continue();
    await expectPublished(page, "집에서 보낸 날");
    expect(count).toBe(1);
    await page.unroute("**/api/posts");
    expect(saved()).toHaveLength(1);
  });

  test("연결이 끊기거나 서버가 멈추면 까닭을 보이고, 글은 남고, 다시 누를 수 있다", async ({ page }) => {
    await openDaily(page);
    const { waiting, reply } = await hold(page, "**/api/posts");
    await publish(page).click();
    await expect.poll(() => waiting.length).toBe(1);
    await waiting[0]!.abort("internetdisconnected");
    await expect(info(page).getByRole("alert")).toHaveText(`연결이 끊겼어요. 인터넷을 확인해 주세요. ${SAFE}`);
    await expect(publish(page)).toBeEnabled();
    await publish(page).click();
    await reply(1, { error: "문제가 생겼어요. 잠시 뒤에 다시 해 주세요." }, 500);
    await expect(info(page).getByRole("alert")).toHaveText("문제가 생겼어요. 잠시 뒤에 다시 해 주세요.");
    await publish(page).click();
    await reply(2, { error: "사진을 찾을 수 없어요. 다시 올려 주세요" }, 400);
    await expect(info(page).getByRole("alert")).toHaveText("사진을 찾을 수 없어요. 다시 올려 주세요");
    await expect(title(page)).toHaveValue("집에서 보낸 날");
    await page.unroute("**/api/posts");
    await publish(page).click();
    await expectPublished(page, "집에서 보낸 날");
  });

  /** 첫 번째로 보낸 글은 서버에 저장되지만, 그 답은 화면에 오지 않는다. */
  async function loseFirstAnswer(page: Page) {
    let first = true;
    await page.route("**/api/posts", async (route) => {
      if (route.request().method() !== "POST" || !first) return route.fallback();
      first = false;
      await route.fetch();
      await route.abort("connectionreset");
    });
  }

  test("저장된 뒤에 답을 잃고 다시 눌러도 글은 하나다", async ({ page }) => {
    await openDaily(page);
    await loseFirstAnswer(page);
    await publish(page).click();
    await expect(info(page).getByRole("alert")).toContainText(SAFE);
    expect(saved()).toHaveLength(1);
    await publish(page).click();
    await expectPublished(page, "집에서 보낸 날");
    expect(saved()).toHaveLength(1);
    expect(await readDraft(page)).toBeNull();
  });

  test("답을 잃은 뒤에 화면을 새로 열어서 고쳤으면, 이미 올라가 있다고 알리고 바꿀지 묻는다", async ({ page }) => {
    await openDaily(page);
    await loseFirstAnswer(page);
    await publish(page).click();
    await expect(info(page).getByRole("alert")).toContainText(SAFE);
    await page.reload();
    await expect(title(page)).toHaveValue("집에서 보낸 날");
    await title(page).fill("집에서 보낸 긴 날");
    await publish(page).click();
    const alert = info(page).getByRole("alert");
    await expect(alert).toContainText(ALREADY);
    await expect(title(page)).toHaveValue("집에서 보낸 긴 날");
    const [{ id }] = saved() as [ReturnType<typeof saved>[number]];
    await expect(alert.getByRole("link", { name: "올라간 글 보기" })).toHaveAttribute("href", `/post/${id}`);
    expect(saved().map((each) => each.title)).toEqual(["집에서 보낸 날"]);

    await alert.getByRole("button", { name: "지금 내용으로 바꾸기" }).click();
    await page.getByRole("dialog", { name: "올라간 글을 바꿀까요?" }).getByRole("button", { name: "지금 내용으로 바꾸기" }).click();
    await expect(page).toHaveURL(`/post/${id}`);
    await expect(post(page).getByRole("heading", { level: 1 })).toHaveText("집에서 보낸 긴 날");
    expect(saved()).toHaveLength(1);
    expect(await readDraft(page)).toBeNull();
  });

  test("답을 잃은 뒤에 다른 글을 썼으면 새 글로 올린다. 그 답까지 잃어도 글은 둘이다", async ({ page }) => {
    await openDaily(page);
    await loseFirstAnswer(page);
    await publish(page).click();
    await expect(info(page).getByRole("alert")).toContainText(SAFE);
    await title(page).fill("");
    await title(page).fill("다음 날 쓴 다른 글");
    await publish(page).click();
    const alert = info(page).getByRole("alert");
    await expect(alert).toContainText(ALREADY);
    const first = (await readDraft(page))!.postId!;

    // 새 id는 보내기 전에 보관한다.
    const keptWhenSent = new Promise<string | undefined>((resolve) => {
      void page.route("**/api/posts", async (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        resolve((await readDraft(page))?.postId);
        await route.fetch();
        await route.abort("connectionreset");
      }, { times: 1 });
    });
    await alert.getByRole("button", { name: "새 글로 올리기" }).click();
    await expect(alert).toContainText(SAFE);
    const second = await keptWhenSent;
    expect(second).toMatch(/^[0-9A-Za-z]{10}$/);
    expect(second).not.toBe(first);

    await page.reload();
    await expect(title(page)).toHaveValue("다음 날 쓴 다른 글");
    await publish(page).click();
    await expect(page).toHaveURL(`/post/${second}`);
    expect(saved().map((each) => [each.id, each.title])).toEqual([
      [second, "다음 날 쓴 다른 글"],
      [first, "집에서 보낸 날"],
    ]);
    expect(await readDraft(page)).toBeNull();
  });

  test("'새 글로 올리기'도 '올리기'와 같은 까닭으로 막는다", async ({ page }) => {
    await openDaily(page);
    await page.route("**/api/posts", (route) => route.fulfill({ status: 409, json: { error: "이 글은 이미 올라가 있어요", updatedAt: "나중" } }));
    await publish(page).click();
    const asNew = info(page).getByRole("alert").getByRole("button", { name: "새 글로 올리기" });
    await expect(asNew).toBeEnabled();
    const sent = countRequests(page, "/api/posts");
    const { postId } = (await readDraft(page))!;

    await title(page).fill("");
    await asNew.click();
    await expect(title(page)).toBeFocused();
    await expect(page.getByText("제목을 적어 주세요")).toBeVisible();
    await title(page).fill("다른 글");
    await expect.poll(async () => (await readDraft(page))?.input.title).toBe("다른 글");
    expect((await readDraft(page))!.postId).toBe(postId);

    const weather = await hold(page, "**/api/weather*");
    await choosePlace(page);
    await expect(asNew).toBeDisabled();
    await weather.reply(0, { weather: "rain", temp: 7 });
    await expect(asNew).toBeEnabled();
    expect(sent).toHaveLength(0);
    await page.unroute("**/api/posts");
    await asNew.click();
    await expectPublished(page, "다른 글");
  });

  test("바꾸려던 글이 그 사이 지워졌으면, 놀라게 하지 않고 다시 올리게 한다", async ({ page }) => {
    await openDaily(page);
    await loseFirstAnswer(page);
    await publish(page).click();
    await expect(info(page).getByRole("alert")).toContainText(SAFE);
    await title(page).fill("집에서 보낸 긴 날");
    await publish(page).click();
    const alert = info(page).getByRole("alert");
    await alert.getByRole("button", { name: "지금 내용으로 바꾸기" }).click();
    const [{ id }] = saved() as [ReturnType<typeof saved>[number]];
    await page.request.delete(`/api/posts/${id}`, { headers: { origin: new URL(page.url()).origin } });
    await page.getByRole("dialog").getByRole("button", { name: "지금 내용으로 바꾸기" }).click();
    await expect(alert).toHaveText("올라가 있던 글이 그 사이 지워졌어요. 쓴 것은 그대로 있으니 ‘올리기’를 다시 눌러 주세요.");
    await publish(page).click();
    await expectPublished(page, "집에서 보낸 긴 날");
    expect(saved()).toHaveLength(1);
  });

  test("답이 끝내 오지 않으면 기다리다 알려주고, 보내는 동안 떠나려 하면 묻는다", async ({ page }) => {
    await page.clock.install();
    await openDaily(page);
    const { waiting } = await hold(page, "**/api/posts");
    await publish(page).click();
    await expect.poll(() => waiting.length).toBe(1);
    await expectAsksBeforeLeaving(page);
    await expect(publish(page)).toHaveText("올리는 중…");
    await page.clock.fastForward(30_000);
    await expect(info(page).getByRole("alert")).toHaveText(`답이 오지 않아요. ${SAFE}`);
    await page.unroute("**/api/posts");
    await publish(page).click();
    await expectPublished(page, "집에서 보낸 날");
  });

  test("다른 탭에서 더 쓴 글은, 이 탭의 글을 올려도 보관본에 남는다", async ({ page }) => {
    await openDaily(page);
    await expect.poll(async () => (await readDraft(page))?.input.title).toBe("집에서 보낸 날");
    const other = await page.context().newPage();
    await mockBrowserServices(other);
    await open(other);
    await expect(title(other)).toHaveValue("집에서 보낸 날");
    await title(other).fill("집에서 더 쓴 날");
    await expect.poll(async () => (await readDraft(page))?.input.title).toBe("집에서 더 쓴 날");
    await publish(page).click();
    await expectPublished(page, "집에서 보낸 날");
    expect((await readDraft(page))?.input.title).toBe("집에서 더 쓴 날");

    // 두 탭은 같은 글을 쓰고 있었다. 말없이 덮지도, 글을 하나 더 만들지도 않는다.
    await publish(other).click();
    await expect(info(other).getByRole("alert")).toContainText(ALREADY);
    expect(saved().map((each) => each.title)).toEqual(["집에서 보낸 날"]);
    await other.close();
  });

  test("로그인이 풀린 채 올리기를 누르면 글이 남아 있고, 다시 로그인하면 이어 쓴다", async ({ page }) => {
    await openDaily(page);
    await body(page).click();
    await page.keyboard.type("밤새 쓴 글");
    await page.context().clearCookies();
    await publish(page).click();
    await expect(info(page).getByRole("alert")).toContainText("로그인이 풀렸어요. 다시 로그인하면 이어서 쓸 수 있어요");
    // 1초를 기다리지 않고 바로 보관한다.
    expect((await readDraft(page))?.input).toMatchObject({ title: "집에서 보낸 날", blocks: [{ type: "text", runs: [{ text: "밤새 쓴 글" }] }] });
    await info(page).getByRole("link", { name: "로그인", exact: true }).click();
    await expect(page).toHaveURL("/login?next=%2Fwrite");
    await page.getByLabel("아이디").fill(e2eAccount.id);
    await page.getByLabel("비밀번호").fill(e2eAccount.password);
    await page.getByRole("button", { name: "로그인", exact: true }).click();
    await expect(page).toHaveURL("/write");
    await expect(page.getByText("쓰던 글을 이어서 쓰고 있어요")).toBeVisible();
    await expect(title(page)).toHaveValue("집에서 보낸 날");
    await expect(body(page)).toHaveText("밤새 쓴 글");
    await publish(page).click();
    await expectPublished(page, "집에서 보낸 날");
  });

  test("보관할 수 없는 기기에서 로그인이 풀리면 새 탭에서 로그인하고, 쓰던 화면에서 올린다", async ({ page }) => {
    await page.addInitScript(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException("full", "QuotaExceededError");
      };
    });
    await openDaily(page);
    await page.context().clearCookies();
    await publish(page).click();
    await expect(info(page).getByRole("alert")).toContainText("로그인이 풀렸어요");
    const [other] = await Promise.all([page.waitForEvent("popup"), info(page).getByRole("link", { name: "새 탭에서 로그인", exact: true }).click()]);
    // 새 탭이 /write로 가면 같은 글을 쓰는 화면이 둘이 된다.
    await expect(other).toHaveURL("/login?next=/");
    await other.close();
    await expect(title(page)).toHaveValue("집에서 보낸 날");
    await login(page);
    // 떠날 때 묻지 않는다.
    page.on("dialog", (dialog) => {
      pageErrors.push(new Error(`묻지 않아야 한다: ${dialog.type()}`));
      void dialog.accept();
    });
    await publish(page).click();
    await expectPublished(page, "집에서 보낸 날");
  });
});

/* ---------- 고치기 ---------- */

test.describe("고치기", () => {
  const dinner: Partial<PostInput> = { title: "저녁 먹은 날", date: "2026-12-01", weather: "snow", temp: -2, time: "night", song: { videoId: VIDEO, title: "눈사람", artist: "정승환", start: 5, end: 65 } };

  test("로그인이 필요하고, 없는 글은 404", async ({ page }) => {
    const { savePost } = await writer(page);
    const id = await savePost(dinner);
    expect((await page.request.get("/post/nope/edit")).status()).toBe(404);
    const html = await (await page.request.get(`/post/${id}/edit`)).text();
    expect(html).toContain("저녁 먹은 날");
    // 쓴 사람의 계정은 화면에 필요 없다.
    expect(html).not.toContain(e2eAccount.id);
    await page.context().clearCookies();
    await page.goto(`/post/${id}/edit`);
    await expect(page).toHaveURL(`/login?next=${encodeURIComponent(`/post/${id}/edit`)}`);
  });

  test("글에서 '수정'으로 열어 고치고 올린다. 날씨와 노래는 저절로 바뀌지 않는다", async ({ page }) => {
    const { savePost } = await writer(page);
    const id = await savePost(dinner);
    const lookups = [countRequests(page, "/api/weather"), countRequests(page, "/api/song")];
    await page.goto(`/post/${id}`);
    const reading = await page.evaluateHandle(() => document);
    await post(page).getByRole("link", { name: "수정" }).click();
    await expect(page).toHaveURL(`/post/${id}/edit`);
    await expect(title(page)).toHaveValue("저녁 먹은 날");
    // 보던 글과 노래가 남지 않게 화면을 새로 연다. 옛 문서는 더 물을 수 없다.
    await expect(reading.evaluate((old) => old === document)).rejects.toThrow();
    await expectDate(page, "2026-12-01");
    await expect(sky(page)).toHaveText("눈 -2°");
    await expect(opener(page, "place")).toHaveText("서울숲");
    await expect.poll(() => lastLoad(page)).toEqual(["cueVideoById", VIDEO, 5]);
    await expect(field(page, "곡 제목")).toHaveValue("눈사람");
    await expect(field(page, "끝 시간")).toHaveValue("1:05");
    await expect(page.getByRole("link", { name: "나가기" })).toHaveAttribute("href", `/post/${id}`);

    await title(page).fill("저녁 먹고 걸은 날");
    await pickDate(page, "2026-12-02");
    await expect.poll(async () => (await readDraft(page, id))?.input.title).toBe("저녁 먹고 걸은 날");
    expect(lookups.flat()).toEqual([]);
    await publish(page).click();
    await expect(page).toHaveURL(`/post/${id}`);
    await expect(post(page).getByRole("heading", { level: 1 })).toHaveText("저녁 먹고 걸은 날");
    expect(await readDraft(page, id)).toBeNull();
    const posts = saved();
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ id, ...dinner, title: "저녁 먹고 걸은 날", date: "2026-12-02" });
  });

  test("장소 없이 쓴 글은, 그 뒤에 게시판에 핀을 켰어도 장소 없이 고친다", async ({ page }) => {
    const { savePost, dailyBoard } = await writer(page);
    const id = await savePost({ title: "집에서 보낸 날", boardId: dailyBoard, place: null });
    withDb((database) => database.prepare("UPDATE boards SET show_pins = 1 WHERE id = ?").run(dailyBoard));
    await open(page, `/post/${id}/edit`);
    await unfold(page, "place");
    const optional = info(page).getByText("장소는 안 넣어도 돼요");
    await expect(optional).toBeVisible();
    await pickBoard(page, "데이트");
    await expect(info(page).getByText("이 게시판의 글에는 장소가 꼭 필요해요")).toBeVisible();
    await pickBoard(page, "일상");
    await expect(optional).toBeVisible();
    await title(page).fill("집에서 푹 쉰 날");
    await publish(page).click();
    await expectPublished(page, "집에서 푹 쉰 날");
  });

  test("다른 사람이 먼저 고쳤으면 알려주고, 내 내용은 화면에 남는다", async ({ page }) => {
    const { savePost } = await writer(page);
    const id = await savePost(dinner);
    await open(page, `/post/${id}/edit`);
    editElsewhere(id, "그 사람이 고친 제목");
    await title(page).fill("내가 고친 제목");
    await publish(page).click();
    const alert = info(page).getByRole("alert");
    await expect(alert).toContainText("그 사이 글이 바뀌었어요");
    await expect(alert.getByRole("button")).toHaveText(["내 글로 저장하기"]);
    await expect(title(page)).toHaveValue("내가 고친 제목");
    expect(saved()[0]!.title).toBe("그 사람이 고친 제목");
    const [other] = await Promise.all([page.waitForEvent("popup"), alert.getByRole("link", { name: "바뀐 글 보기" }).click()]);
    await expect(other).toHaveURL(`/post/${id}`);
    await other.close();

    // 그냥 다시 누르면 덮지 않는다.
    await publish(page).click();
    await expect(alert).toContainText("그 사이 글이 바뀌었어요");
    expect(saved()[0]!.title).toBe("그 사람이 고친 제목");

    const overwrite = alert.getByRole("button", { name: "내 글로 저장하기" });
    const dialog = page.getByRole("dialog", { name: "바뀐 글을 덮어쓸까요?" });
    await overwrite.click();
    await dialog.getByRole("button", { name: "취소" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(overwrite).toBeFocused();
    expect(saved()[0]!.title).toBe("그 사람이 고친 제목");

    // 묻는 동안 또 바뀌었으면 다시 묻는다.
    await overwrite.click();
    editElsewhere(id, "또 고친 제목");
    await dialog.getByRole("button", { name: "내 글로 저장하기" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(publish(page)).toBeEnabled();
    expect(saved()[0]!.title).toBe("또 고친 제목");
    await overwrite.click();
    await dialog.getByRole("button", { name: "내 글로 저장하기" }).click();
    await expect(page).toHaveURL(`/post/${id}`);
    await expect(post(page).getByRole("heading", { level: 1 })).toHaveText("내가 고친 제목");
  });

  test("바뀐 글 위에 저장하는 단추도 '올리기'와 같은 까닭으로 막는다", async ({ page }) => {
    const { savePost } = await writer(page);
    const id = await savePost(dinner);
    await open(page, `/post/${id}/edit`);
    editElsewhere(id, "그 사람이 고친 제목");
    await publish(page).click();
    const overwrite = info(page).getByRole("alert").getByRole("button", { name: "내 글로 저장하기" });
    await expect(overwrite).toBeEnabled();

    // 비어 있는 칸: 묻기 전에 그 칸으로 데려간다.
    await title(page).fill("");
    await overwrite.click();
    await expect(title(page)).toBeFocused();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await title(page).fill("내가 고친 제목");

    // 날씨를 찾는 중
    const weather = await hold(page, "**/api/weather*");
    await unfold(page, "sky");
    await button(page, "자동으로 되돌리기").click();
    await expect(overwrite).toBeDisabled();
    await expect(publish(page)).toBeDisabled();
    await weather.reply(0, { weather: "rain", temp: 7 });
    await expect(overwrite).toBeEnabled();

    // 사진을 올리는 중
    const photos = await hold(page, "**/api/photos");
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "+ 사진", exact: true }).click()]);
    await chooser.setFiles({ name: "a.jpg", mimeType: "image/jpeg", buffer: await sharp({ create: { width: 40, height: 30, channels: 3, background: "#468" } }).jpeg().toBuffer() });
    await expect(overwrite).toBeDisabled();
    await expect.poll(() => photos.waiting.length).toBe(1);
    await photos.waiting[0]!.continue();
    await expect(overwrite).toBeEnabled();

    await overwrite.click();
    await page.getByRole("dialog").getByRole("button", { name: "내 글로 저장하기" }).click();
    await expect(page).toHaveURL(`/post/${id}`);
    const [mine] = saved() as [ReturnType<typeof saved>[number]];
    expect(mine).toMatchObject({ title: "내가 고친 제목", weather: "rain", temp: 7, cover: expect.any(String) });
  });

  test("그 사이 지워진 글이면 알려주고, 쓴 것은 남는다", async ({ page }) => {
    const { savePost } = await writer(page);
    const id = await savePost(dinner);
    await open(page, `/post/${id}/edit`);
    await page.request.delete(`/api/posts/${id}`, { headers: { origin: new URL(page.url()).origin } });
    await publish(page).click();
    await expect(info(page).getByRole("alert")).toHaveText("없는 글이에요. 이 화면을 닫기 전에 쓴 글을 복사해 두세요.");
    await expect(title(page)).toHaveValue("저녁 먹은 날");
  });
});

// 브라우저는 떠난 화면을 그대로 두었다가 뒤로 가면 되살린다. 고치는 화면은 처음에 받은 글을 갖고 있어서 옛 글이 될 수 있다.
test.describe("뒤로 가기로 되살아난 화면", () => {
  let cached: Browser;
  let page: Page;
  let id: string;
  test.beforeEach(async ({ playwright, browserName, baseURL }) => {
    test.skip(browserName !== "chromium", "화면을 되살리게 할 수 있는 시험용 브라우저는 Chromium뿐이다");
    // write.spec.ts의 같은 이름의 시험을 보라.
    cached = await playwright.chromium.launch({ channel: "chromium", ignoreDefaultArgs: ["--disable-back-forward-cache"] });
    page = await cached.newPage({ baseURL, locale: "ko-KR" });
    page.on("pageerror", (error) => pageErrors.push(error));
    page.on("dialog", (dialog) => void dialog.accept());
    await mockBrowserServices(page);
    // 되살아난 화면이 스스로 새로 받으므로, 되살아났던 것은 이 탭에 적어 둔다.
    await page.addInitScript(() => addEventListener("pageshow", (event) => event.persisted && sessionStorage.setItem("revived", "yes")));
    const { savePost, dailyBoard } = await writer(page);
    id = await savePost({ title: "처음 제목", date: "2026-12-01", boardId: dailyBoard, place: null });
  });
  test.afterEach(() => cached?.close());

  const edit = async () => {
    await post(page).getByRole("link", { name: "수정" }).click();
    await expect(title(page)).toBeVisible();
  };
  const leave = async (path: string) => {
    await page.getByRole("link", { name: "나가기" }).click();
    await expect(page).toHaveURL(path);
  };
  /** 되살아난 화면에는 load가 다시 오지 않아서 page.goBack()은 끝나지 않는다. */
  const back = async (steps: number, path: string) => {
    await page.evaluate((count) => void setTimeout(() => history.go(-count)), steps);
    await expect(page).toHaveURL(path);
  };
  const publishAs = async (name: string) => {
    await title(page).fill(name);
    await publish(page).click();
    await expect(page).toHaveURL(`/post/${id}`);
    await expect(post(page).getByRole("heading", { level: 1 })).toHaveText(name);
  };
  const expectRevived = async () => expect(await page.evaluate(() => sessionStorage.getItem("revived"))).toBe("yes");
  /** 고치기 시작한 때도 지금 글의 것이다. 그래서 바뀌었다고 묻지 않고 저장된다. */
  const expectFresh = async (name: string) => {
    await expect(title(page)).toHaveValue(name);
    await expectRevived();
    await publishAs("다시 고친 제목");
    expect(saved()[0]!.title).toBe("다시 고친 제목");
  };

  test("고치던 글을 다른 화면에서 올렸으면, 옛 글이 아니라 올린 글을 새로 받아서 연다", async () => {
    await page.goto(`/post/${id}`);
    await edit();
    await title(page).fill("고치던 제목");
    await expect.poll(async () => (await readDraft(page, id))?.input.title).toBe("고치던 제목");
    await leave(`/post/${id}`);
    await edit();
    await expect(title(page)).toHaveValue("고치던 제목");
    await publishAs("올린 제목");
    // 글 화면을 지나 처음의 고치는 화면으로
    await back(2, `/post/${id}/edit`);
    await expectFresh("올린 제목");
  });

  test("손대지 않고 떠났던 화면도, 그 사이 글이 바뀌었을 수 있어서 새로 받는다", async () => {
    await page.goto(`/post/${id}`);
    await edit();
    await leave(`/post/${id}`);
    await edit();
    await publishAs("올린 제목");
    await back(2, `/post/${id}/edit`);
    await expectFresh("올린 제목");
  });

  test("그 사이 더 고친 보관본이 있으면 거기에서 이어 쓴다", async () => {
    await page.goto(`/post/${id}`);
    await edit();
    await title(page).fill("고치던 제목");
    await leave(`/post/${id}`);
    await edit();
    await title(page).fill("더 고친 제목");
    await leave(`/post/${id}`);
    await back(3, `/post/${id}/edit`);
    await expect(title(page)).toHaveValue("더 고친 제목");
    await expectRevived();
    await publishAs("올린 제목");
  });

  test("달라진 것이 없으면 고치던 화면 그대로다", async () => {
    await page.goto(`/post/${id}`);
    await edit();
    await title(page).fill("고치던 제목");
    await title(page).evaluate((el) => el.setAttribute("data-same", "yes"));
    await leave(`/post/${id}`);
    await back(1, `/post/${id}/edit`);
    await expect(title(page)).toHaveAttribute("data-same", "yes");
    await expect(title(page)).toHaveValue("고치던 제목");
    await expectRevived();
  });

  test("보관할 수 없는 기기에서는, 되살아난 화면의 글이 하나뿐이라서 새로 받지 않는다", async () => {
    await page.addInitScript(() => {
      const { setItem } = Storage.prototype;
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith("ols-draft")) throw new DOMException("full", "QuotaExceededError");
        setItem.call(this, key, value);
      };
    });
    await page.goto(`/post/${id}`);
    await edit();
    await title(page).fill("한참 고친 제목");
    await title(page).evaluate((el) => el.setAttribute("data-same", "yes"));
    await leave(`/post/${id}`);
    await back(1, `/post/${id}/edit`);
    await expectRevived();
    // 새로 받았다면 이 사이에 화면이 바뀐다.
    await page.waitForLoadState("networkidle");
    await expect(title(page)).toHaveAttribute("data-same", "yes");
    await expect(title(page)).toHaveValue("한참 고친 제목");
    await publishAs("한참 고친 제목");
  });

  test("새 글을 올린 뒤에 뒤로 가도, 올린 글이 글쓰기 화면에 되살아나지 않는다", async () => {
    const enter = async () => {
      await page.getByRole("link", { name: "글쓰기" }).first().click();
      await expect(title(page)).toBeVisible();
    };
    await page.goto("/");
    await enter();
    await pickBoard(page, "일상");
    await title(page).fill("새로 쓴 글");
    await leave("/");
    await enter();
    await expect(title(page)).toHaveValue("새로 쓴 글");
    await publish(page).click();
    await expectPublished(page, "새로 쓴 글");
    await back(2, "/write");
    await expect(title(page)).toHaveValue("");
    await expectRevived();
    expect(await readDraft(page)).toBeNull();
  });
});

/* ---------- 폰 ---------- */

test("다 채운 글쓰기도 360px에서 넘치지 않고, 글자는 16px, 누르는 곳은 44px 이상", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "phone", "phone만");
  const { savePhoto } = await writer(page);
  const photos = [await savePhoto(40, 60), await savePhoto(41, 60)] as [string, string];
  const long = "가나다라마바사".repeat(12);
  await plantDraft(
    page,
    draftOf({ title: "폰에서", blocks: [{ id: "1", type: "pair", photoIds: photos }], song: { videoId: VIDEO, title: long, artist: long, start: 100, end: 65 } }, { typed: { temp: "추움" } }),
  );
  await open(page);

  const check = async () => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    const trouble = await page.locator("button, a, input, textarea").evaluateAll((list) =>
      list.flatMap((el) => {
        if (!el.checkVisibility({ visibilityProperty: true })) return [];
        const { width, height, left, right } = el.getBoundingClientRect();
        const after = getComputedStyle(el, "::after");
        const tall = Math.max(height, parseFloat(after.height) || 0);
        const wide = Math.max(width, parseFloat(after.width) || 0);
        const name = el.getAttribute("aria-label") || el.id || (el.closest("label") ?? el).textContent;
        const found = [];
        if (tall < 44 || wide < 44) found.push(`${name}: ${wide}×${tall}`);
        if (left < 0 || right > 360) found.push(`${name}: ${left}~${right}`);
        if (el.matches("input:not([type=radio]), textarea") && parseFloat(getComputedStyle(el).fontSize) < 16) found.push(`${name}: 작은 글자`);
        return found;
      }),
    );
    expect(trouble).toEqual([]);
  };
  await search(page, "서울숲");
  await expect(results(page)).toBeVisible();
  await publish(page).click();
  await expect(info(page).locator(".miss")).not.toHaveCount(0);
  await check();

  await results(page).getByRole("button").first().click();
  await expect(pin(page)).toHaveCount(1);
  await field(page, "글에 보일 이름").fill(long);
  await expect(sky(page)).toHaveText("비 12°");
  await expect(page.locator(".write-player iframe")).toBeVisible();
  await check();
  for (const which of ["day", "sky"] as const) {
    await unfold(page, which);
    await check();
  }
  await boardButton(page).click();
  await check();
  await page.keyboard.press("Escape");

  await field(page, "끝 시간").fill("3:00");
  await page.route("**/api/posts", (route) => route.fulfill({ status: 401, json: { error: "로그인해 주세요." } }));
  await pickBoard(page, "일상");
  await field(page, "끝 시간").blur();
  await expect(publish(page)).toBeEnabled();
  await publish(page).click();
  await expect(info(page).getByRole("alert")).toBeVisible();
  await check();

  await page.route("**/api/posts", (route) => route.fulfill({ status: 409, json: { error: "이 글은 이미 올라가 있어요", updatedAt: "나중" } }));
  await publish(page).click();
  await expect(info(page).getByRole("button", { name: "새 글로 올리기" })).toBeVisible();
  await check();
});
