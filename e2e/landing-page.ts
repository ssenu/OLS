// 첫 화면을 보는 시험들이 함께 쓰는 글, 화면의 자리, 손짓.
import { fileURLToPath } from "node:url";
import { expect, type Locator, type Page } from "@playwright/test";
import type { PostInput } from "../src/lib/types";
import { openDb } from "../src/server/db";

// ---------- 글 ----------

export const SEONGSU = { name: "어니언 성수", lat: 37.5447, lng: 127.0586 };
export const FOREST = { name: "서울숲", lat: 37.5444, lng: 127.0374 };
export const BUSAN = { name: "해운대 해수욕장", lat: 35.1587, lng: 129.1604 };
export const JEJU = { name: "협재 해수욕장", lat: 33.3941, lng: 126.2397 };

export const cafe: Partial<PostInput> = { title: "성수동 카페 데이트", date: "2026-12-20", place: SEONGSU, weather: "clear", time: "day" };
export const picnic: Partial<PostInput> = { title: "가을 소풍", date: "2026-10-11", place: FOREST, weather: "partly", time: "sunset" };
export const sea: Partial<PostInput> = { title: "겨울 바다", date: "2026-01-17", place: BUSAN, weather: "snow", time: "night" };

export const CAFE = "성수동 카페 데이트, 2026.12.20";
export const PICNIC = "가을 소풍, 2026.10.11";
export const SEA = "겨울 바다, 2026.01.17";
/** 부산까지 보일 만큼 축소하면 성수와 서울숲은 한 핀이다. */
export const CAFE_AND_PICNIC = "어니언 성수 외 1곳, 글 2개";

// ---------- 화면 ----------

export const behind = (page: Page) => page.locator(".post-behind");
export const shell = (page: Page) => page.locator(".post-shell");
export const map = (page: Page) => page.locator(".map");
export const canvas = (page: Page) => page.locator(".maplibregl-canvas");
export const pins = (page: Page) => page.locator(".map-pin");
export const pin = (page: Page, name: string) => behind(page).getByRole("button", { name, exact: true });
export const card = (page: Page) => page.locator(".map-card");
export const sheet = (page: Page) => page.locator(".sheet");
export const summary = (page: Page) => page.locator(".sheet-summary");
export const handle = (page: Page) => sheet(page).getByRole("button", { name: "소개와 최근 기록", exact: true });
export const titleBar = (page: Page) => behind(page).getByRole("button", { name: "OLS 소개와 최근 기록", exact: true });
export const link = (box: Locator, name: string) => box.getByRole("link", { name, exact: true });
export const FAILED = "지도를 불러오지 못했어요";

export async function expectPost(page: Page, title: string) {
  await expect(shell(page).getByRole("heading", { level: 1 })).toHaveText(title);
}

/** 글이 보이고 몇십 ms 뒤에야 PostShell이 키를 듣는다. 그때 방문 기록에 남기는 표시를 기다렸다가 누른다. */
export async function escapePost(page: Page) {
  await expect.poll(() => page.evaluate(() => "olsOpenedInApp" in (window.history.state ?? {}))).toBe(true);
  await page.keyboard.press("Escape");
}

export async function closePost(page: Page) {
  await shell(page).getByRole("button", { name: "닫기" }).click();
  await expect(shell(page)).toBeHidden();
}

export async function expectSky(page: Page, weather: string, time: string) {
  const sky = page.locator(".landing .ols-scope");
  await expect(sky).toHaveAttribute("data-w", weather);
  await expect(sky).toHaveAttribute("data-t", time);
}

export type Box = { x: number; y: number; width: number; height: number };
export const middle = (box: Box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

/** 움직임이 멎을 때까지 기다렸다가 자리를 준다. */
export async function settled(target: Locator): Promise<Box> {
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

export function expectInside(inner: Box, outer: Box) {
  expect(inner.x).toBeGreaterThanOrEqual(outer.x);
  expect(inner.y).toBeGreaterThanOrEqual(outer.y);
  expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width);
  expect(inner.y + inner.height).toBeLessThanOrEqual(outer.y + outer.height);
}

export async function drag(page: Page, from: { x: number; y: number }, by: { x: number; y: number }, holdMs = 0) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + by.x / 2, from.y + by.y / 2, { steps: 5 });
  await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 5 });
  await page.waitForTimeout(holdMs);
  await page.mouse.up();
}

/** 핀이 없는 지도의 빈 자리 */
export async function emptySpot(page: Page) {
  const box = (await map(page).boundingBox())!;
  return { x: box.x + 30, y: box.y + box.height * 0.4 };
}

export const refresh = (page: Page) => page.evaluate(() => (window as unknown as { next: { router: { refresh(): void } } }).next.router.refresh());

/** 다른 화면에서 글을 고친 것처럼 만든다. 고치는 화면은 아직 없다. */
export function editPost(id: string, change: { title?: string; weather?: string; place?: { name: string; lat: number; lng: number } }) {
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
