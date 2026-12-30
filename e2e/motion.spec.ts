import { expect, test, type Locator, type Page } from "@playwright/test";
import type { Block } from "../src/lib/types";
import { closePost, collectPageErrors, expectPost, middle, mockBrowserServices, openHome, resetData, row, settle, settled, shell, writer } from "./helpers";

type Recorded = { moves: string[][] };

let pageErrors: Error[];
test.beforeEach(async ({ page }, info) => {
  // 폰의 목록은 달력 아래에 있다. 스크롤하지 않아도 OLS와 글이 함께 보이게 한다. 화면 밖에 있는 것은 옮겨 가지 않는다.
  if (info.project.name === "phone") await page.setViewportSize({ width: 360, height: 900 });
  await mockBrowserServices(page);
  resetData();
  pageErrors = collectPageErrors(page);
  // 화면 전환마다, 그림이 준비된 순간 움직이는 것의 이름을 모은다. 이름이 있어도 짝이 없으면 옮겨 가지 않으므로 앞뒤 그림이 다 있는 것만 센다.
  await page.addInitScript(() => {
    const moves: string[][] = ((window as unknown as Recorded).moves = []);
    const start = Document.prototype.startViewTransition;
    if (!start) return;
    Document.prototype.startViewTransition = function (...args) {
      const transition = start.apply(this, args);
      transition.ready.then(
        () => {
          const parts = document.getAnimations().map(({ effect }) => (effect as KeyframeEffect).pseudoElement ?? "");
          const named = (part: string) => parts.flatMap((name) => name.match(new RegExp(`^::view-transition-${part}\\((.+)\\)$`))?.[1] ?? []);
          const [before, after] = [new Set(named("old")), new Set(named("new"))];
          moves.push([...before].filter((name) => name !== "root" && after.has(name)).sort());
        },
        () => {},
      );
      return transition;
    };
  });
});
test.afterEach(() => expect(pageErrors).toEqual([]));
test.afterAll(() => resetData());

const moves = (page: Page) => page.evaluate(() => (window as unknown as Recorded).moves);
/** 화면 전환이 움직이고 있는지. React가 자리만 잡으려고 넣는 0초짜리는 뺀다. */
const moving = (page: Page) =>
  page.evaluate(() => document.getAnimations().some(({ effect }) => (effect as KeyframeEffect).pseudoElement?.startsWith("::view-transition") && Number(effect!.getComputedTiming().duration) > 0));
/** 지금 움직이는 것을 아주 느리게 한다. 다음에 하는 일이 움직이는 동안에 닿는다. */
async function slow(page: Page) {
  await expect.poll(() => moving(page)).toBe(true);
  await page.evaluate(() => document.getAnimations().forEach((animation) => animation.updatePlaybackRate(0.02)));
}
/** 화면 전환에 쓴 이름이 남은 곳의 수 */
const leftNames = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[style]")].filter(({ style }) => style.viewTransitionName).length);

const text = (id: string, body: string): Block => ({ id, type: "text", runs: [{ text: body }] });

/** 맨 앞에 사진이 있는 글 둘. 나중 글이 더 최신이다. */
async function twoPosts(page: Page) {
  const { savePost, savePhoto } = await writer(page);
  const ids: string[] = [];
  for (const [title, weather] of [["비 온 날", "rain"], ["맑은 날", "clear"]] as const) {
    const photo: Block = { id: "p", type: "photo", photoId: await savePhoto(600, 400), caption: "" };
    ids.push(await savePost({ title, weather, blocks: [photo, text("t", "긴 글\n".repeat(60))] }));
  }
  return ids as [string, string];
}

test("글을 열면 날씨 표시와 사진이 제자리로 옮겨 가고, X로 닫으면 되돌아온다", async ({ page }) => {
  const [rain] = await twoPosts(page);
  await openHome(page);
  await row(page, "비 온 날").click();
  await expectPost(page, "비 온 날");
  await expect.poll(() => moves(page)).toEqual([[`shot-${rain}`, "sky"]]);
  await settle(page);

  await closePost(page);
  await expect.poll(() => moves(page)).toHaveLength(2);
  expect((await moves(page))[1]).toEqual(["shot-back", "sky-back"]);
  await settle(page);
  expect(await leftNames(page)).toBe(0);
  await expect(row(page, "비 온 날")).toBeFocused();
});

test("다음 글로 넘기면 날씨 표시만 옮겨 가고, 닫으면 마지막에 읽은 글의 사진으로 돌아간다", async ({ page }) => {
  await twoPosts(page);
  await openHome(page);
  await row(page, "비 온 날").click();
  await expectPost(page, "비 온 날");
  await settle(page);
  await shell(page).getByRole("link", { name: /^다음 글/ }).scrollIntoViewIfNeeded();
  await page.locator(".post-scroller").evaluate((el) => (el.scrollTop = 0));
  await shell(page).getByRole("link", { name: /^다음 글/ }).evaluate((el: HTMLElement) => el.click());
  await expectPost(page, "맑은 날");
  await expect.poll(async () => (await moves(page)).at(-1)).toEqual(["sky"]);
  await settle(page);
  await closePost(page);
  await expect.poll(async () => (await moves(page)).at(-1)).toEqual(["shot-back", "sky-back"]);
  await expect(row(page, "맑은 날")).toHaveAttribute("aria-current", "true");
});

test("사진이 화면 밖에 있으면 날씨 표시만 옮겨 간다", async ({ page }) => {
  const { savePost, savePhoto } = await writer(page);
  await savePost({ title: "사진이 아래에 있는 글", weather: "snow", blocks: [text("t", "긴 글\n".repeat(60)), { id: "p", type: "photo", photoId: await savePhoto(600, 400), caption: "" }] });
  await openHome(page);
  await row(page, "사진이 아래에 있는 글").click();
  await expectPost(page, "사진이 아래에 있는 글");
  await expect.poll(() => moves(page)).toEqual([["sky"]]);
  await settle(page);

  // 날짜가 지나가도록 읽었으면 옮겨 갈 것이 없다. 그래도 닫힌다.
  await page.locator(".post-scroller").evaluate((el) => (el.scrollTop = 600));
  await closePost(page);
  await expect.poll(() => moves(page)).toEqual([["sky"], []]);
});

test("동작 줄이기면 움직임 없이 바로 바뀐다", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await twoPosts(page);
  await openHome(page);
  await row(page, "비 온 날").click();
  await expectPost(page, "비 온 날");
  expect(await moving(page)).toBe(false);
  await closePost(page);
  expect(await moving(page)).toBe(false);
  expect((await moves(page)).flat()).toEqual([]);
});

test("공유 링크로 연 글을 닫아도 날씨 표시와 사진이 옮겨 간다", async ({ page }) => {
  const [rain] = await twoPosts(page);
  await page.goto(`/post/${rain}`);
  await expect(shell(page).getByRole("heading", { level: 1 })).toBeFocused();
  await closePost(page);
  await expect(page).toHaveURL("/");
  await expect.poll(() => moves(page)).toEqual([[`shot-${rain}`, "sky"]]);
  await settle(page);
  expect(await leftNames(page)).toBe(0);
});

test("움직이는 사진에 목록의 검은 테두리가 따라오지 않는다", async ({ page }) => {
  await twoPosts(page);
  await openHome(page);
  await row(page, "비 온 날").click();
  await expectPost(page, "비 온 날");
  await settle(page);
  await closePost(page);
  await slow(page);
  // 이름이 붙은 것이 옮겨 가는 것이다.
  const moved = page.locator(".rows [style*='view-transition-name']");
  await expect(moved).toHaveCount(1);
  await expect(moved).toHaveCSS("box-shadow", "none");
});

test("화면이 바뀌자마자 Escape를 눌러도 오류 없이 닫힌다", async ({ page }) => {
  await twoPosts(page);
  await openHome(page);
  for (const name of ["비 온 날", "맑은 날", "비 온 날"]) {
    // 글이 놓인 바로 다음에, 움직임이 시작되기도 전에 닫히도록 쉬지 않고 누른다.
    await row(page, name).evaluate(async (el: HTMLElement) => {
      const open = () => location.pathname.startsWith("/post/");
      const press = () => new Promise((done) => setTimeout(done)).then(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
      el.click();
      while (!open()) await press();
      while (open()) await press();
    });
    await expect(shell(page)).toBeHidden();
    await expect(page).toHaveURL("/");
    await settle(page);
  }
});

test("움직이는 동안에 뒤로 가도 페이지가 살아 있다", async ({ page }) => {
  await twoPosts(page);
  await openHome(page);
  for (const name of ["비 온 날", "맑은 날"]) {
    await row(page, name).click();
    await expectPost(page, name);
    await slow(page);
    await page.goBack();
    await expect(shell(page)).toBeHidden();
    await expect(row(page, name)).toHaveAttribute("aria-current", "true");
    await page.evaluate(() => document.activeViewTransition?.skipTransition());
  }
});

test("움직이는 동안에 눌러도 그것이 눌리고, 연달아 열고 닫아도 글이 겹치거나 이름이 남지 않는다", async ({ page, hasTouch }) => {
  await twoPosts(page);
  await openHome(page);
  /** 화면의 그 자리를 누른다. locator.click()은 움직임이 끝나기를 기다린다. */
  const press = async (target: Locator) => {
    const { x, y } = middle(await settled(target));
    await (hasTouch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  };
  const close = async () => {
    await press(shell(page).getByRole("button", { name: "닫기" }));
    await expect(shell(page)).toBeHidden();
  };
  for (const name of ["비 온 날", "맑은 날", "비 온 날"]) {
    // 여는 움직임 사이에 닫는다.
    await press(row(page, name));
    await expectPost(page, name);
    await slow(page);
    await close();
    await settle(page);
    // 닫는 움직임 사이에, 다음 차례에서 다른 글을 연다.
    await press(row(page, name));
    await expectPost(page, name);
    await settle(page);
    await close();
    await slow(page);
  }
  await press(row(page, "맑은 날"));
  await expectPost(page, "맑은 날");
  await expect(shell(page).getByRole("article")).toHaveCount(1);
  await settle(page);
  await closePost(page);
  await settle(page);
  expect(await leftNames(page)).toBe(0);
  await expect(page).toHaveURL("/");
});
