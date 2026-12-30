import { expect, test, type Page } from "@playwright/test";
import type { Song } from "../src/lib/types";
import { openDb } from "../src/server/db";
import { closePost, collectPageErrors, expectPost, mockBrowserServices, openHome, resetData, row, settle, shell, writer } from "./helpers";

// 노래를 끈 채로 켠 서버(playwright.config.ts의 셋째 서버)를 본다. 배포한 사이트가 이렇다.
test.use({ baseURL: `http://127.0.0.1:${Number(process.env.OLS_E2E_PORT ?? 3310) + 2}` });

const song: Song = { videoId: "abcdefghijk", title: "겨울 노래", artist: "가수", start: 5, end: 65 };

let errors: Error[];
let youtube: string[];
test.beforeEach(async ({ page }) => {
  await mockBrowserServices(page);
  resetData();
  errors = collectPageErrors(page);
  youtube = [];
  page.on("request", (request) => /youtube|ytimg/.test(new URL(request.url()).host) && youtube.push(request.url()));
});
test.afterEach(() => {
  expect(errors).toEqual([]);
  expect(youtube).toEqual([]);
});
test.afterAll(() => resetData());

const savedSong = (id: string) => {
  const database = openDb(".e2e-data/ols.db");
  try {
    const { song } = database.prepare("SELECT song FROM posts WHERE id = ?").get(id) as { song: string | null };
    return song && JSON.parse(song);
  } finally {
    database.close();
  }
};
const songParts = (page: Page) => page.locator(".song, .vid, .song-player, .mini, #info-link");
const publish = (page: Page) => page.getByRole("button", { name: "올리기", exact: true });

test("노래를 끄면 첫 화면은 유튜브를 받지 않고, 노래가 있는 글에도 노래가 없다", async ({ page }) => {
  const { savePost } = await writer(page);
  const id = await savePost({ title: "노래 있는 글", song });
  await openHome(page);
  // 켜져 있으면 다 뜨고 한가할 때(늦어도 1초 뒤) 플레이어를 받는다.
  await page.waitForTimeout(2000);
  await row(page, "노래 있는 글").click();
  await expectPost(page, "노래 있는 글");
  await expect(songParts(page)).toHaveCount(0);
  await settle(page);
  await closePost(page);
  // 보이지 않는 노래를 브라우저로 보내지도 않는다.
  const html = await (await page.request.get(`/post/${id}`)).text();
  expect(html).toContain("노래 있는 글");
  expect(html).not.toContain(song.videoId);
});

test("노래를 끄면 글쓰기에 노래 칸이 없고, 고쳐서 올려도 저장된 노래는 남는다", async ({ page }) => {
  const { savePost } = await writer(page);
  const id = await savePost({ title: "노래 있는 글", song });
  await page.goto("/write");
  await expect(page.getByRole("textbox", { name: "제목", exact: true })).toBeVisible();
  await expect(songParts(page)).toHaveCount(0);

  await page.goto(`/post/${id}/edit`);
  await expect(page.getByRole("textbox", { name: "제목", exact: true })).toHaveValue("노래 있는 글");
  await expect(songParts(page)).toHaveCount(0);
  await page.getByRole("textbox", { name: "제목", exact: true }).fill("고친 글");
  await publish(page).click();
  await expectPost(page, "고친 글");
  expect(savedSong(id)).toEqual(song);
});

test("노래를 끄기 전에 적다 만 링크와 구간이 보관본에 있어도 올릴 수 있다", async ({ page }) => {
  const { dailyBoard } = await writer(page);
  const input = { boardId: dailyBoard, title: "쓰던 글", date: "2026-12-01", time: "day", weather: null, temp: null, place: null, song: { ...song, start: 60, end: 62 }, blocks: [], coverPhotoId: null };
  const draft = { input, typed: { link: "아직 링크가 아님", start: "1:0x" }, baseUpdatedAt: null, weatherMode: "manual", savedAt: "2026-12-29T00:00:00.000Z" };
  await page.addInitScript((value) => {
    if (sessionStorage.getItem("planted")) return;
    sessionStorage.setItem("planted", "yes");
    localStorage.setItem("ols-draft:new", value);
  }, JSON.stringify(draft));
  await page.goto("/write");
  await expect(page.getByRole("textbox", { name: "제목", exact: true })).toHaveValue("쓰던 글");
  await publish(page).click();
  await expectPost(page, "쓰던 글");
  expect(savedSong(page.url().split("/").at(-1)!)).toEqual({ ...song, start: null, end: null });
});
