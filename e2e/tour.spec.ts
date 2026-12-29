import { expect, test, type Page } from "@playwright/test";
import type { PostInput } from "../src/lib/types";
import type { MapHandle } from "../src/map/MapView";
import { collectPageErrors, mockBrowserServices, resetData, showRecent, tourButton, TOURING, TOUR_STOPPED, writer } from "./helpers";
import {
  behind,
  BUSAN,
  canvas,
  card,
  closePost,
  expectPost,
  expectSky,
  FAILED,
  handle,
  link,
  map,
  middle,
  pins,
  refresh,
  SEONGSU,
  sheet,
  shell,
  summary,
  titleBar,
  type Box,
} from "./landing-page";

let pageErrors: Error[];
test.beforeEach(async ({ page }) => {
  await mockBrowserServices(page);
  resetData();
  pageErrors = collectPageErrors(page);
});
test.afterEach(() => expect(pageErrors).toEqual([]));
test.afterAll(() => resetData());

const only = (project: "pc" | "phone") =>
  test.beforeEach(({}, info) => test.skip(info.project.name !== project, `${project}만`));
const isPhone = (page: Page) => page.viewportSize()!.width <= 800;

// ---------- 글 ----------

/** 서로 450~750m 떨어져 있어서, 확대 14에서 한 핀으로 묶이지 않고 어디에 가 있어도 모두 화면 안에 있다. */
const ONE: Partial<PostInput> = { title: "하나", date: "2026-12-01", weather: "clear", time: "day", place: { name: "첫째 곳", lat: 37.5444, lng: 127.0374 } };
const TWO: Partial<PostInput> = { title: "둘", date: "2026-12-02", weather: "snow", time: "night", place: { name: "둘째 곳", lat: 37.5444, lng: 127.0442 } };
const THREE: Partial<PostInput> = { title: "셋", date: "2026-12-03", weather: "rain", time: "sunset", place: { name: "셋째 곳", lat: 37.5484, lng: 127.0374 } };
const SKY: Record<string, [weather: string, time: string]> = { 하나: ["clear", "day"], 둘: ["snow", "night"], 셋: ["rain", "sunset"] };

/** 핀이 있는 글 셋과, 핀이 없는 가장 최근 글 "집에서" */
async function threePlaces(page: Page) {
  const { savePost, dailyBoard } = await writer(page);
  const ids: Record<string, string> = {};
  for (const post of [ONE, TWO, THREE]) ids[post.title!] = await savePost(post);
  await savePost({ boardId: dailyBoard, title: "집에서", date: "2026-12-25", place: null, weather: "cloudy", time: "day" });
  return ids;
}

const expectNewestSky = (page: Page) => expectSky(page, "cloudy", "day");

// ---------- 시계 ----------
// 시계를 멈춰 두고 필요한 만큼만 넘긴다. 지도의 움직임도 이 시계로 가므로 기계의 빠르기와 상관없다.
// fastForward로 건너뛴 시간에는 그림이 한 장만 그려진다. 아주 느린 기기와 같다.

const START = 1600;
const STAY = 6000;
/** 가장 오래 걸리는 이동 */
const FLIGHT = 4200;

/** 지도가 뜰 때까지만 시계를 넘긴다. 둘러보기는 아직 떠나기 전이다. */
async function untilReady(page: Page) {
  await expect(async () => {
    await page.clock.runFor(50);
    await expect(tourButton(page)).toBeVisible({ timeout: 100 });
  }).toPass({ intervals: [10], timeout: 15_000 });
}

async function stopClock(page: Page) {
  const now = Date.now();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 1000);
}

async function open(page: Page) {
  await stopClock(page);
  await page.goto("/");
  await untilReady(page);
  await expect(tourButton(page)).toHaveText(TOURING);
}

/** 화면에 떠 있는 카드의 제목. PC는 지도 위의 카드, 폰은 닫힌 시트의 요약 */
const shown = (page: Page) => (isPhone(page) ? summary(page) : card(page)).getByRole("link");

const activePin = (page: Page) => pins(page).and(page.locator("[data-active]"));

/** 다음 곳에 닿을 때까지 넘기고 그 글의 제목을 준다. wait는 떠나기 전에 기다리는 시간 */
async function nextStop(page: Page, wait: number) {
  await page.clock.fastForward(wait);
  await page.clock.fastForward(FLIGHT);
  await expect(activePin(page)).toHaveCount(1);
  await expect(shown(page)).toHaveCount(1);
  return (await shown(page).textContent())!;
}

type Phase = "떠나기 전" | "이동 중" | "머무는 중";
async function openAt(page: Page, phase: Phase) {
  await open(page);
  if (phase === "머무는 중") return nextStop(page, START);
  if (phase === "이동 중") {
    const before = await layout(page);
    await page.clock.fastForward(START);
    await page.clock.fastForward(700);
    await expectMoved(page, before);
  }
  return null;
}

// ---------- 자리 ----------

type Point = { x: number; y: number };
type Layout = Record<string, Point>;

/** 핀마다의 자리. 지도가 어떻게 움직였는지는 이것으로 안다. */
const layout = async (page: Page): Promise<Layout> =>
  Object.fromEntries(
    (await pins(page).evaluateAll((all) => all.map((el) => [el.getAttribute("aria-label")!.split(",")[0]!, el.getBoundingClientRect().toJSON() as Box] as const))).map(
      ([name, box]) => [name, middle(box)],
    ),
  );

/** 지도가 멎으면 핀이 소수점 아래를 버린 자리로 옮겨 앉으므로 1px까지는 같은 자리다. */
const isSame = (a: Layout, b: Layout) =>
  Object.keys(a).sort().join() === Object.keys(b).sort().join() && Object.entries(a).every(([name, { x, y }]) => Math.abs(x - b[name]!.x) <= 1 && Math.abs(y - b[name]!.y) <= 1);

const expectStill = async (page: Page, before: Layout) => {
  const now = await layout(page);
  expect(isSame(now, before), `${JSON.stringify(before)} → ${JSON.stringify(now)}`).toBe(true);
};
const expectMoved = async (page: Page, before: Layout) => expect(isSame(await layout(page), before)).toBe(false);

/** 카드를 띄울 자리의 가운데 */
const freeMiddle = async (page: Page) => middle(await page.locator(".map-room").evaluate((el) => el.getBoundingClientRect().toJSON() as Box));

async function expectCentered(page: Page, title: string) {
  const [at, goal] = [(await layout(page))[title]!, await freeMiddle(page)];
  expect(Math.hypot(at.x - goal.x, at.y - goal.y)).toBeLessThan(2);
}

/** 핀이 없는 지도의 자리. 가운데에서 조금 아래다. */
async function spot(page: Page) {
  const { x, y } = await freeMiddle(page);
  return { x, y: y + 60 };
}

const overlap = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** 멈췄고, 지도는 앞으로도 그 자리다. */
async function expectStopped(page: Page) {
  await expect(tourButton(page)).toHaveText(TOUR_STOPPED);
  // 방문자가 하던 움직임이 끝나게 둔다.
  await page.clock.runFor(1500);
  const before = await layout(page);
  for (const ms of [STAY, FLIGHT, STAY, FLIGHT]) await page.clock.fastForward(ms);
  await expectStill(page, before);
  await expect(tourButton(page)).toHaveText(TOUR_STOPPED);
}

// ---------- 둘러보기 ----------

test("소리 없이 카드가 바뀐다", async ({ page }) => {
  await threePlaces(page);
  await open(page);
  const start = await layout(page);
  expect(Object.keys(start)).toHaveLength(3);
  await expect(card(page)).toHaveCount(0);
  await expectNewestSky(page);

  const visited: string[] = [];
  for (const wait of [START, STAY, STAY, STAY]) {
    // 떠난 뒤에는 카드가 없고, 하늘과 시트에는 앞에 들른 글이 남는다.
    const last = visited.at(-1);
    await page.clock.fastForward(wait);
    await page.clock.runFor(600);
    await expect(card(page)).toHaveCount(0);
    if (last) await expectSky(page, ...SKY[last]!);
    else await expectNewestSky(page);
    await expect(link(summary(page), last ?? "집에서")).toHaveCount(isPhone(page) ? 1 : 0);

    const title = await nextStop(page, 0);
    await expectSky(page, ...SKY[title]!);
    await expectCentered(page, title);
    if (!isPhone(page)) await expect(page.locator(".landing-now")).toContainText("지금 보는 글의 날씨");
    visited.push(title);
  }
  expect(new Set(visited.slice(0, 3)).size).toBe(3);
  expect(visited[3]).not.toBe(visited[2]);
  await expect(tourButton(page)).toHaveText(TOURING);
  await expect(page).toHaveURL("/");
  expect(await page.evaluate(() => (window as unknown as { __yt?: { calls: unknown[] } }).__yt?.calls ?? [])).toEqual([]);
  await expect(page.locator("audio, video")).toHaveCount(0);
});

test("카드는 지도가 다 멎은 뒤에 뜬다", async ({ page }) => {
  await threePlaces(page);
  await open(page);
  await page.clock.fastForward(START);
  // 가장 짧은 이동은 1.4초다. 카드가 뜨는 순간에는 이미 멎어 있어야 한다.
  let flown = 0;
  while ((await activePin(page).count()) === 0) {
    expect(flown).toBeLessThanOrEqual(FLIGHT);
    await page.clock.runFor(100);
    flown += 100;
  }
  expect(flown).toBeGreaterThanOrEqual(1400);
  await expect(shown(page)).toHaveCount(1);
  const there = await layout(page);
  await expectCentered(page, (await shown(page).textContent())!);
  await page.clock.runFor(1000);
  await expectStill(page, there);
});

/** 핀은 보이지만 지도 그림은 아직 오지 않은 화면. 돌려주는 함수를 부르면 온다. */
async function openWithoutTiles(page: Page) {
  let release = () => {};
  const released = new Promise<void>((done) => (release = done));
  await page.route("https://tiles.openfreemap.org/styles/**", (route) =>
    route.fulfill({
      json: {
        version: 8,
        sources: { test: { type: "raster", tiles: ["https://tiles.openfreemap.org/test/{z}/{x}/{y}.png"], tileSize: 512 } },
        layers: [{ id: "test", type: "raster", source: "test" }],
      },
    }),
  );
  await page.route("https://tiles.openfreemap.org/test/**", async (route) => {
    await released;
    await route.fulfill({ status: 404 });
  });
  await stopClock(page);
  await page.goto("/");
  await expect(async () => {
    await page.clock.runFor(50);
    await expect(pins(page)).toHaveCount(3, { timeout: 100 });
  }).toPass({ intervals: [10] });
  return release;
}

test("지도가 정말 그려진 때부터 1.6초를 센다", async ({ page }) => {
  await threePlaces(page);
  const release = await openWithoutTiles(page);
  const start = await layout(page);
  await page.clock.runFor(START + 1000);
  await expectStill(page, start);
  await expect(tourButton(page)).toHaveCount(0);

  release();
  await untilReady(page);
  await expectStill(page, start);
  await nextStop(page, START);
});

test("지도가 다 그려지기 전에 건드려도 저절로 떠나지 않는다", async ({ page }) => {
  await threePlaces(page);
  const release = await openWithoutTiles(page);
  const { x, y } = await spot(page);
  await page.mouse.click(x, y);
  release();
  await untilReady(page);
  await expectStopped(page);
});

test("한 곳뿐이면 그곳에 한 번 가고 끝난다. 카드는 남는다", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost(ONE);
  await savePost({ ...TWO, place: ONE.place });
  await open(page);
  const title = await nextStop(page, START);
  await expectCentered(page, "첫째 곳");
  await expectStopped(page);
  await expect(shown(page)).toHaveText([title]);
  // 저절로 끝난 것이므로 시트가 읽어 주지 않는다.
  await expect(summary(page)).toHaveAttribute("aria-live", "off");

  await tourButton(page).click();
  await expect(tourButton(page)).toHaveText(TOURING);
  await nextStop(page, 0);
  await expectStopped(page);
});

test("핀이 없으면 둘러보기도 단추도 없다", async ({ page }) => {
  const { savePost, dailyBoard } = await writer(page);
  await savePost({ boardId: dailyBoard, title: "집에서", place: null });
  await stopClock(page);
  await page.goto("/");
  await expect(async () => {
    await page.clock.runFor(50);
    await expect(canvas(page)).toBeVisible({ timeout: 100 });
  }).toPass({ intervals: [10] });
  await page.clock.runFor(START + FLIGHT);
  await expect(tourButton(page)).toHaveCount(0);
  await expect(page.getByText(FAILED)).toHaveCount(0);
});

test("한 곳에 글이 여럿이거나 다른 곳과 한 핀으로 묶여도, 카드는 글 하나", async ({ page }) => {
  const { savePost } = await writer(page);
  // 둘째 곳은 100m 떨어져 있어서, 다른 곳이지만 확대 14에서는 한 핀이다.
  await savePost(ONE);
  await savePost({ ...TWO, place: ONE.place });
  await savePost({ ...THREE, place: { name: "길 건너", lat: 37.5444, lng: 127.03853 } });
  await savePost({ title: "바다", place: BUSAN });
  await open(page);
  const visited: string[] = [];
  for (const wait of [START, STAY, STAY]) {
    visited.push(await nextStop(page, wait));
    await expect(page.locator(".post-list")).toHaveCount(0);
  }
  expect(visited).toContain("바다");
  expect(visited).toContain("셋");
  expect(visited.filter((title) => title === "하나" || title === "둘")).toHaveLength(1);
});

// ---------- 멈추기 ----------

/** 확대한 만큼 핀이 제자리인 곳(around)에서 멀어진다. */
async function growth(page: Page, before: Layout, around: Point) {
  const now = await layout(page);
  const name = Object.keys(now).find((title) => before[title] && Math.hypot(before[title].x - around.x, before[title].y - around.y) > 20)!;
  const from = (at: Point) => Math.hypot(at.x - around.x, at.y - around.y);
  return from(now[name]!) / from(before[name]!);
}
const mapMiddle = async (page: Page) => middle((await map(page).boundingBox())!);
/** 이동 중에는 확대 14보다 조금 축소되어 있어서, 한 번 더 축소하면 세 곳이 한 핀이 된다. */
const merged = (page: Page) => expect(pins(page)).toHaveCount(1);
const zoomed = (times: number, around = mapMiddle) => async (page: Page, before: Layout) => expect(await growth(page, before, await around(page))).toBeCloseTo(times, 1);
const shifted = (x: number, y: number) => async (page: Page, before: Layout) => {
  const now = await layout(page);
  for (const [name, at] of Object.entries(now)) {
    expect(at.x - before[name]!.x).toBeCloseTo(x, 0);
    expect(at.y - before[name]!.y).toBeCloseTo(y, 0);
  }
};
const opens = async (page: Page) => expect(shell(page).getByRole("heading", { level: 1 })).toHaveText(/하나|둘|셋/);

/** 카드에 가리지 않은 다른 핀 */
const otherPin = (page: Page, now: string | null) => behind(page).getByRole("button", { name: now === "둘" ? /^하나,/ : /^둘,/ });

type Signal = {
  name: string;
  act(page: Page, now: string | null): Promise<void>;
  /** 멈추기만 한 것이 아니라 방문자가 하려던 일도 됐는지 */
  worked(page: Page, before: Layout, now: string | null): Promise<void>;
  phases?: Phase[];
};
const ALL: Phase[] = ["떠나기 전", "이동 중", "머무는 중"];
const AT_STOP: Phase[] = ["머무는 중"];

async function pressAt(page: Page, to: { x: number; y: number }) {
  await page.mouse.move(to.x, to.y);
  await page.mouse.down();
}

async function tabToPin(page: Page) {
  await canvas(page).focus();
  await expect(tourButton(page)).toHaveText(TOURING);
  for (let n = 0; n < 10 && !(await page.evaluate(() => document.activeElement!.matches(".map-pin"))); n++) await page.keyboard.press("Tab");
}

function testSignals(signals: Signal[]) {
  for (const { name, act, worked, phases = ALL } of signals)
    for (const phase of phases)
      test(`${name} → 바로 멈추고 '다시 둘러보기'가 나온다 (${phase})`, async ({ page }) => {
        await threePlaces(page);
        const now = await openAt(page, phase);
        const before = await layout(page);
        await act(page, now);
        // 시계는 아직 그대로다.
        await expect(tourButton(page)).toHaveText(TOUR_STOPPED);
        await page.clock.runFor(1500);
        await worked(page, before, now);
        await expectStopped(page);
      });
}

test.describe("PC", () => {
  only("pc");

  testSignals([
    {
      name: "끌기",
      async act(page) {
        const from = await spot(page);
        await pressAt(page, from);
        // 아직 끌지 않았어도 누른 것으로 멈춘다.
        await expect(tourButton(page)).toHaveText(TOUR_STOPPED);
        await page.mouse.move(from.x - 40, from.y + 30, { steps: 4 });
        await page.clock.runFor(300);
        await page.mouse.up();
      },
      worked: shifted(-40, 30),
    },
    {
      name: "휠",
      async act(page) {
        const { x, y } = await spot(page);
        await page.mouse.move(x, y);
        await expect(tourButton(page)).toHaveText(TOURING);
        await page.mouse.wheel(0, -200);
      },
      worked: async (page, before) => expect(await growth(page, before, await spot(page))).toBeGreaterThan(1.1),
    },
    {
      name: "핀 올리기",
      async act(page, now) {
        await page.mouse.move(1, 1);
        await otherPin(page, now).hover();
      },
      worked: async (page, _before, now) => expect(card(page).getByRole("link")).toHaveText([now === "둘" ? "하나" : "둘"]),
    },
    { name: "핀 누르기", act: (page, now) => otherPin(page, now).click(), worked: opens },
    {
      name: "핀 초점",
      act: tabToPin,
      worked: async (page) => {
        const focused = await page.evaluate(() => document.activeElement!.getAttribute("aria-label")!.split(",")[0]!);
        await expect(card(page).getByRole("link")).toHaveText([focused]);
      },
    },
    {
      name: "카드 올리기",
      async act(page) {
        await page.mouse.move(1, 1);
        await card(page).hover();
      },
      worked: (page, _before, now) => expect(shown(page)).toHaveText([now!]),
      phases: AT_STOP,
    },
    { name: "카드 누르기", act: (page) => card(page).click(), worked: opens, phases: AT_STOP },
    { name: "확대 버튼", act: (page) => map(page).getByRole("button", { name: "확대", exact: true }).click(), worked: zoomed(2) },
    { name: "축소 버튼을 키보드로", act: (page) => map(page).getByRole("button", { name: "축소", exact: true }).press("Enter"), worked: merged, phases: ["이동 중"] },
    { name: "지도 두 번 누르기", act: async (page) => page.mouse.dblclick((await spot(page)).x, (await spot(page)).y), worked: zoomed(2, spot), phases: ["이동 중", "머무는 중"] },
    { name: "지도에서 화살표", act: (page) => canvas(page).press("ArrowRight"), worked: shifted(-100, 0) },
    { name: "지도에서 +", act: (page) => canvas(page).press("="), worked: zoomed(2), phases: ["이동 중"] },
    { name: "지도에서 −", act: (page) => canvas(page).press("-"), worked: merged, phases: ["이동 중"] },
    { name: "둘러보기 단추", act: (page) => tourButton(page).click(), worked: shifted(0, 0) },
    { name: "Escape로 카드 닫기", act: (page) => page.keyboard.press("Escape"), worked: (page) => expect(card(page)).toHaveCount(0), phases: AT_STOP },
  ]);

  test("왼쪽 패널을 누르거나 지도 위로 마우스가 지나가는 것으로는 멈추지 않는다", async ({ page }) => {
    await threePlaces(page);
    await open(page);
    const { x, y } = await spot(page);
    await page.mouse.move(x - 30, y);
    await page.mouse.move(x, y, { steps: 5 });
    await page.getByText("함께 걸은 날들을").click();
    await canvas(page).focus();
    await page.keyboard.press("Shift");
    await expect(tourButton(page)).toHaveText(TOURING);
    await nextStop(page, START);
  });

  for (const [what, up] of [["핀이", 0], ["카드가", 110]] as const)
    for (const known of [true, false])
      test(`가만히 있는 마우스 밑으로 ${what} 와도 계속 가고, 정말 움직이면 멈춘다 (${known ? "지도로 옮겨 온" : "처음부터 그 자리인"} 마우스)`, async ({ page }) => {
        await threePlaces(page);
        const { width, height } = page.viewportSize()!;
        // 화면을 열기 전이라 .map-room의 자리를 셈으로 구한다. 아래에서 맞는지 확인한다.
        const guess = { x: width * 0.7, y: 296 + (height - 296 - 58) / 2 };
        if (!known) await page.mouse.move(guess.x, guess.y - up);
        await open(page);
        const goal = await freeMiddle(page);
        expect(Math.hypot(goal.x - guess.x, goal.y - guess.y)).toBeLessThan(5);
        if (known) {
          await page.mouse.move(goal.x - 50, goal.y - up - 50);
          await page.mouse.move(guess.x, guess.y - up, { steps: 5 });
        }
        await page.evaluate(() => {
          const seen: string[] = ((window as unknown as { seen: string[] }).seen = []);
          document.addEventListener("pointerover", ({ target }) => void seen.push((target as Element).closest(".map-pin, .map-card")?.className ?? ""), { capture: true });
        });
        const came = () => page.evaluate(() => (window as unknown as { seen: string[] }).seen.filter(Boolean));

        const visited = [await nextStop(page, START)];
        // 화면을 열기 전부터 있던 마우스의 자리를 브라우저가 이제야 알린다.
        if (!known) await page.mouse.move(guess.x, guess.y - up);
        // 브라우저는 마우스가 들어왔다고 알렸다.
        await expect.poll(came).toContain(up === 0 ? "map-pin" : "map-card");
        await expect(tourButton(page)).toHaveText(TOURING);
        visited.push(await nextStop(page, STAY));
        await page.clock.fastForward(STAY);
        await page.clock.runFor(300);
        await expect(card(page)).toHaveCount(0);
        await expect(tourButton(page)).toHaveText(TOURING);
        visited.push(await nextStop(page, 0));
        expect(new Set(visited).size).toBe(3);

        for (let step = 1; step <= 3; step++) await page.mouse.move(guess.x + step * 3, guess.y - up);
        await expect(tourButton(page)).toHaveText(TOUR_STOPPED);
        await expect(card(page).getByRole("link")).toHaveText([visited[2]!]);
        await expectStopped(page);
      });

  test("화면 어디에서든 글을 열면, 글이 다 오기 전에 멈춘다", async ({ page }) => {
    await threePlaces(page);
    await openAt(page, "이동 중");
    let release = () => {};
    const released = new Promise<void>((done) => (release = done));
    await page.route(/\/post\//, async (route) => {
      await released;
      await route.fallback();
    });
    await page.locator(".landing-records").getByRole("link", { name: "집에서" }).click();
    await expect(tourButton(page)).toHaveText(TOUR_STOPPED);
    await expect(page).toHaveURL("/");
    release();
    await expectPost(page, "집에서");
    await closePost(page);
    await expectStopped(page);
  });

  test("낮은 창에서도 카드가 둘러보기 단추에 가리지 않는다", async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 400 });
    await threePlaces(page);
    await openAt(page, "머무는 중");
    expect(overlap((await card(page).boundingBox())!, (await tourButton(page).boundingBox())!)).toBe(false);
  });
});

// ---------- 폰 ----------

test.describe("폰", () => {
  only("phone");

  const pull = async (page: Page) => {
    const { x, y } = middle((await handle(page).boundingBox())!);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 260, { steps: 6 });
    await page.mouse.up();
  };
  const isOpen = (page: Page) => expect(handle(page)).toHaveAttribute("aria-expanded", "true");

  testSignals([
    { name: "지도 누르기", act: async (page) => page.touchscreen.tap((await spot(page)).x, (await spot(page)).y), worked: shifted(0, 0) },
    {
      name: "핀 누르기",
      act: (page, now) => otherPin(page, now).tap(),
      worked: async (page, _before, now) => expect(summary(page).getByRole("link")).toHaveText([now === "둘" ? "하나" : "둘"]),
    },
    { name: "시트의 카드 누르기", act: (page) => summary(page).getByRole("link").tap(), worked: (page, _before, now) => expectPost(page, now!), phases: AT_STOP },
    { name: "시트의 카드에 초점", act: (page) => summary(page).getByRole("link").focus(), worked: (page, _before, now) => expect(shown(page)).toHaveText([now!]), phases: AT_STOP },
    { name: "시트 끌어 올리기", act: pull, worked: isOpen },
    { name: "시트 손잡이", act: (page) => handle(page).tap(), worked: isOpen, phases: ["이동 중"] },
    { name: "키보드로 시트 손잡이", act: (page) => handle(page).press("Enter"), worked: isOpen, phases: ["이동 중"] },
    { name: "제목 바", act: (page) => titleBar(page).tap(), worked: isOpen, phases: ["이동 중", "머무는 중"] },
    { name: "둘러보기 단추", act: (page) => tourButton(page).tap(), worked: shifted(0, 0) },
  ]);

  test("둘러보는 동안에는 시트를 읽어 주지 않고, 핀을 고르면 읽어 준다", async ({ page }) => {
    await threePlaces(page);
    const now = await openAt(page, "머무는 중");
    await expect(summary(page)).toHaveAttribute("aria-live", "off");
    // 읽어 주려면 글자가 바뀌기 전에 켜져 있어야 한다.
    await summary(page).evaluate((el) => {
      const seen: string[] = ((window as unknown as { seen: string[] }).seen = []);
      new MutationObserver(() => void seen.push(`${el.getAttribute("aria-live")} ${el.querySelector("a")!.textContent}`)).observe(el, { attributes: true, childList: true, characterData: true, subtree: true });
    });
    await otherPin(page, now).tap();
    const chosen = now === "둘" ? "하나" : "둘";
    await expect(link(summary(page), chosen)).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([`polite ${now}`, `polite ${chosen}`]);
  });

  test("시트를 열어도 둘러보기 단추가 제목 바와 시트, 출처 사이에 있고, 누르면 시트가 닫힌다", async ({ page }) => {
    await threePlaces(page);
    await openAt(page, "머무는 중");
    await handle(page).tap();
    await isOpen(page);
    await expect.poll(() => sheet(page).evaluate((el) => el.getAnimations().length)).toBe(0);
    const chip = (await tourButton(page).boundingBox())!;
    const bar = (await titleBar(page).boundingBox())!;
    expect(chip.y).toBeGreaterThanOrEqual(bar.y + bar.height);
    expect(chip.y + chip.height).toBeLessThanOrEqual((await page.locator(".sheet .map-credits").boundingBox())!.y);
    await tourButton(page).tap();
    await expect(handle(page)).toHaveAttribute("aria-expanded", "false");
    await expect(tourButton(page)).toHaveText(TOURING);
  });
});

test.describe("폰 크기의 터치 화면 (Chromium)", () => {
  only("pc");
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 360, height: 664 } });

  /** 손가락들을 dx, dy만큼 옮긴다. 둘째 손가락은 반대로 간다. */
  async function fingers(page: Page, count: 1 | 2, by: { x: number; y: number }) {
    const { x, y } = await spot(page);
    const touch = await page.context().newCDPSession(page);
    const send = (type: "touchStart" | "touchMove" | "touchEnd", part = 0) =>
      touch.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [1, -1].slice(0, count).map((side, id) => ({ x: x + side * (count === 2 ? 30 : 0) + side * by.x * part, y: y + side * by.y * part, id })),
      });
    await send("touchStart");
    await expect(tourButton(page)).toHaveText(TOUR_STOPPED);
    for (let step = 1; step <= 8; step++) {
      await send("touchMove", step / 8);
      await page.clock.runFor(16);
    }
    await page.clock.runFor(300);
    await send("touchEnd");
  }

  testSignals([
    { name: "손가락으로 끌기", act: (page) => fingers(page, 1, { x: 20, y: -30 }), worked: expectMoved },
    // 30px보다 적게 움직이면 두 손가락으로 톡 친 것(축소)이 된다.
    { name: "두 손가락으로 벌리기", act: (page) => fingers(page, 2, { x: 36, y: 0 }), worked: async (page, before) => expect(await growth(page, before, await spot(page))).toBeGreaterThan(1.1) },
  ]);
});

// ---------- 멈춘 뒤 ----------

test("이동 중에 멈추면 지도는 그 자리이고, 카드는 나중에도 뜨지 않고, 하늘과 시트는 최근 글로 돌아간다", async ({ page }) => {
  await threePlaces(page);
  await openAt(page, "머무는 중");
  await page.clock.fastForward(STAY);
  await page.clock.fastForward(700);
  const where = await layout(page);
  await tourButton(page).click();
  await expectStopped(page);
  await expectStill(page, where);
  await expect(activePin(page)).toHaveCount(0);
  await expect(card(page)).toHaveCount(0);
  await expectNewestSky(page);
  await expect(link(summary(page), "집에서")).toHaveCount(isPhone(page) ? 1 : 0);
});

test("머무는 곳에서 끌면 카드가 남는다", async ({ page }) => {
  await threePlaces(page);
  const now = (await openAt(page, "머무는 중"))!;
  const from = await spot(page);
  await pressAt(page, from);
  await page.mouse.move(from.x - 30, from.y + 20, { steps: 4 });
  await page.clock.runFor(300);
  await page.mouse.up();
  await expectStopped(page);
  await expect(shown(page)).toHaveText([now]);
  await expectSky(page, ...SKY[now]!);
});

test("다시 둘러보기로 이어 간다", async ({ page }) => {
  await threePlaces(page);
  const visited = [(await openAt(page, "머무는 중"))!];
  const same = await tourButton(page).elementHandle();
  await tourButton(page).focus();
  await page.keyboard.press("Enter");
  await expect(tourButton(page)).toHaveText(TOUR_STOPPED);
  await expectStopped(page);

  // 1.6초를 기다리지 않고 떠난다. 단추는 같은 요소라서 초점이 남는다.
  await page.keyboard.press("Enter");
  await expect(tourButton(page)).toHaveText(TOURING);
  const before = await layout(page);
  await page.clock.runFor(500);
  await expectMoved(page, before);
  await expect(card(page)).toHaveCount(0);
  await expectSky(page, ...SKY[visited[0]!]!);
  await expect(tourButton(page)).toBeFocused();
  expect(await same!.evaluate((el) => el.isConnected)).toBe(true);

  // 아직 안 들른 두 곳을 먼저 간다.
  visited.push(await nextStop(page, 0), await nextStop(page, STAY));
  expect(new Set(visited).size).toBe(3);
});

test("단추의 이름은 두 상태에서 무엇을 하는지 알려 준다", async ({ page }) => {
  await threePlaces(page);
  await open(page);
  await expect(tourButton(page)).toHaveAccessibleName("자동으로 둘러보는 중, 멈추기");
  await tourButton(page).click();
  await expect(tourButton(page)).toHaveAccessibleName("다시 둘러보기");
});

test("단추는 핀, 카드, 출처, 제목 바를 가리지 않는다", async ({ page }) => {
  await threePlaces(page);
  const { savePost } = await writer(page);
  await savePost({ title: "북쪽 끝", place: { name: "북쪽", lat: 37.5524, lng: 127.0408 } });
  await open(page);
  const chip = (await tourButton(page).boundingBox())!;
  const room = (await map(page).boundingBox())!;
  expect(middle(chip).x).toBeCloseTo(middle(room).x, 0);
  const others = [page.locator(".map-credits").filter({ visible: true }), titleBar(page), pins(page), card(page)];
  const expectClear = async () => {
    for (const all of others)
      for (const one of await all.all()) {
        const box = await one.boundingBox();
        if (box) expect(overlap(box, chip), await one.innerText()).toBe(false);
      }
  };
  await expect(pins(page)).toHaveCount(4);
  await expectClear();
  await nextStop(page, START);
  await expect(tourButton(page)).toHaveText(TOURING);
  expect(overlap((await activePin(page).boundingBox())!, chip)).toBe(false);
  if (!isPhone(page)) expect(overlap((await card(page).boundingBox())!, chip)).toBe(false);
});

// ---------- 글과 다른 화면 ----------

test("글을 열었다 닫으면 멈춘 상태", async ({ page }) => {
  await threePlaces(page);
  const now = (await openAt(page, "머무는 중"))!;
  await shown(page).click();
  await expectPost(page, now);
  await closePost(page);
  await expectStopped(page);
  await expect(shown(page)).toHaveText([now]);
});

test("공유 링크의 글을 닫고 오면 멈춘 상태이고, 단추를 누르면 떠난다", async ({ page }) => {
  const ids = await threePlaces(page);
  await stopClock(page);
  for (const visit of ["공유 링크", "새로고침"]) {
    if (visit === "공유 링크") await page.goto(`/post/${ids["하나"]}`);
    else {
      await showRecent(page);
      await page.locator(".landing-records").getByRole("link", { name: "집에서" }).click();
      await expect(shell(page).getByRole("heading", { level: 1 })).toHaveText("집에서");
      await page.reload();
    }
    await expect(shell(page).getByRole("heading", { level: 1 })).toBeVisible();
    await closePost(page);
    await expect(page).toHaveURL("/");
    await untilReady(page);
    await expect(tourButton(page)).toHaveText(TOUR_STOPPED);
    await expectStopped(page);
    await expect(pins(page)).toHaveCount(3);
  }
  await tourButton(page).click();
  await nextStop(page, 0);
});

test("다른 화면에 다녀오면 처음부터 다시 떠난다. 이동 중에 떠나도 남는 것이 없다", async ({ page }) => {
  await threePlaces(page);
  await openAt(page, "이동 중");
  await page.evaluate(() => (window as unknown as { next: { router: { push(to: string): void } } }).next.router.push("/blog"));
  await expect(page).toHaveURL("/blog");
  await expect(canvas(page)).toHaveCount(0);
  for (const ms of [FLIGHT, STAY, FLIGHT]) await page.clock.fastForward(ms);
  expect(pageErrors).toEqual([]);

  // 목록에서 글을 읽고 와도 새로 온 것이다.
  await page.getByRole("link", { name: "하나" }).click();
  await expectPost(page, "하나");
  await closePost(page);
  await expect(page).toHaveURL("/blog");
  await page.getByRole("link", { name: "지도로" }).click();
  await untilReady(page);
  await expect(tourButton(page)).toHaveText(TOURING);
  await nextStop(page, START);
});

test("지도를 다시 불러와도 떠난다. 못 불러온 동안에는 단추가 없다", async ({ page }) => {
  await threePlaces(page);
  const blocked = (url: URL) => url.host === "tiles.openfreemap.org";
  await page.route(blocked, (route) => route.abort());
  await stopClock(page);
  await page.goto("/");
  await expect(page.getByText(FAILED)).toBeVisible();
  await expect(tourButton(page)).toHaveCount(0);
  await page.unroute(blocked);
  await page.getByRole("button", { name: "다시 불러오기" }).click();
  await untilReady(page);
  await expect(tourButton(page)).toHaveText(TOURING);
  await nextStop(page, START);
});

// ---------- 동작 줄이기, 가려진 탭 ----------

test("동작 줄이기면 움직이지 않는다", async ({ page }) => {
  await threePlaces(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await stopClock(page);
  await page.goto("/");
  await expect(async () => {
    await page.clock.runFor(50);
    await expect(pins(page)).toHaveCount(3, { timeout: 100 });
  }).toPass({ intervals: [10] });
  const start = await layout(page);
  for (const ms of [1000, START, FLIGHT, STAY, FLIGHT]) await page.clock.fastForward(ms);
  await expectStill(page, start);
  await expect(tourButton(page)).toHaveCount(0);
  await expectNewestSky(page);

  // 꺼도 저절로 떠나지는 않는다.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(tourButton(page)).toHaveText(TOUR_STOPPED);
  await expectStopped(page);
});

test("둘러보는 중에 동작 줄이기를 켜면 그 자리에 선다", async ({ page }) => {
  await threePlaces(page);
  await openAt(page, "이동 중");
  const where = await layout(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(tourButton(page)).toHaveCount(0);
  for (const ms of [FLIGHT, STAY, FLIGHT]) await page.clock.fastForward(ms);
  await expectStill(page, where);
  await expect(card(page)).toHaveCount(0);
});

test("다른 탭에 있는 동안은 넘어가지 않는다", async ({ page }) => {
  await threePlaces(page);
  const now = (await openAt(page, "머무는 중"))!;
  const setHidden = (hidden: boolean) =>
    page.evaluate((value) => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => value });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  const where = await layout(page);
  await setHidden(true);
  for (const ms of [STAY, FLIGHT, STAY, FLIGHT]) await page.clock.fastForward(ms);
  await expectStill(page, where);
  await expect(shown(page)).toHaveText([now]);

  // 돌아오면 지금 곳에 6초를 머문 뒤에 떠난다.
  await setHidden(false);
  await page.clock.fastForward(STAY - 1);
  await expectStill(page, where);
  await expect(tourButton(page)).toHaveText(TOURING);
  expect(await nextStop(page, 1)).not.toBe(now);
});

// ---------- 핀이 바뀔 때 ----------

test("지운 글로는 가지 않고, 머물던 글을 지우면 다음 곳으로 간다", async ({ page }) => {
  const ids = await threePlaces(page);
  const now = (await openAt(page, "머무는 중"))!;
  const origin = new URL((await page.request.get("/api/health")).url()).origin;
  const remove = async (title: string) => {
    expect((await page.request.delete(`/api/posts/${ids[title]}`, { headers: { origin } })).status()).toBe(204);
    await refresh(page);
  };
  const [deleted, kept] = Object.keys(ids).filter((title) => title !== now) as [string, string];
  await remove(deleted);
  await expect(pins(page)).toHaveCount(2);
  const visited = [await nextStop(page, STAY), await nextStop(page, STAY), await nextStop(page, STAY)];
  expect(visited).toEqual([kept, now, kept]);

  await remove(kept);
  await expect(pins(page)).toHaveCount(1);
  expect(await nextStop(page, 1)).toBe(now);
  await expectStopped(page);
});

// ---------- 지도의 손잡이 ----------

test.describe("MapView의 ref", () => {
  /** 화면에는 드러나지 않는 ref를 React가 기억해 둔 것에서 찾아 부른다. */
  async function call(page: Page, act: "flyTo" | "stopFlight" | "fitAll", ms = 0, to = { lng: 0, lat: 0 }) {
    await map(page).evaluate(
      (el, { act, ms, to }) => {
        type Fiber = { return: Fiber | null; memoizedProps: { ref?: { current: MapHandle | null } } | null };
        let fiber: Fiber | null = (el as unknown as Record<string, Fiber>)[Object.keys(el).find((key) => key.startsWith("__reactFiber"))!]!;
        while (fiber && !(fiber.memoizedProps?.ref?.current && "flyTo" in fiber.memoizedProps.ref.current)) fiber = fiber.return;
        const handle = fiber!.memoizedProps!.ref!.current!;
        const log: string[] = ((window as unknown as { ended: string[] }).ended ??= []);
        if (act === "flyTo") handle.flyTo({ key: "", posts: [], ...to }, ms, () => void log.push("end"));
        else if (act === "fitAll") handle.fitAll(ms);
        else handle.stopFlight();
      },
      { act, ms, to },
    );
  }
  const ended = (page: Page) => page.evaluate(() => (window as unknown as { ended: string[] }).ended.length);
  const goal = { lng: ONE.place!.lng, lat: ONE.place!.lat };

  test.beforeEach(async ({ page }) => {
    await threePlaces(page);
    await open(page);
    await tourButton(page).click();
    await expect(tourButton(page)).toHaveText(TOUR_STOPPED);
  });

  test("flyTo는 그 시간 동안 날아가서 핀을 카드 자리의 가운데에 놓고, 그때 알린다", async ({ page }) => {
    await call(page, "flyTo", 2000, goal);
    await page.clock.runFor(1900);
    expect(await ended(page)).toBe(0);
    await page.clock.runFor(200);
    expect(await ended(page)).toBe(1);
    await expectCentered(page, "하나");
    // 확대 14: 600m가 158px쯤이다.
    const { 하나, 둘 } = await layout(page);
    expect(둘!.x - 하나!.x).toBeCloseTo((512 * 2 ** 14 * (TWO.place!.lng - ONE.place!.lng)) / 360, 0);
  });

  test("stopFlight는 그 자리에 세우고, fitAll은 모든 핀이 보이게 한다", async ({ page }) => {
    const start = await layout(page);
    await call(page, "flyTo", 2000, { lng: SEONGSU.lng, lat: SEONGSU.lat });
    await page.clock.runFor(300);
    await call(page, "stopFlight");
    const where = await layout(page);
    await expectMoved(page, start);
    await page.clock.runFor(3000);
    await expectStill(page, where);

    await call(page, "flyTo", 1000, { lng: BUSAN.lng, lat: BUSAN.lat });
    await page.clock.runFor(1100);
    await expect(pins(page)).toHaveCount(0);
    await call(page, "fitAll", 1000);
    await page.clock.runFor(1100);
    await expectStill(page, start);
  });
});
