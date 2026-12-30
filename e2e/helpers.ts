import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Locator, type Page } from "@playwright/test";
import sharp from "sharp";
import type { PostInput } from "../src/lib/types";
import { openDb, seedBoards, transaction } from "../src/server/db";

const fakeYouTube = fileURLToPath(new URL("./fake-youtube.js", import.meta.url));

const e2eData = fileURLToPath(new URL("../.e2e-data", import.meta.url));

/**
 * E2E 데이터를 처음 설치한 상태로 되돌린다. 앱이 DB를 열어 둔 채로 불러도 된다.
 * 실제 글을 지우지 않도록 .e2e-data 폴더가 아니면 거절한다.
 */
export function resetData(dataDir = e2eData) {
  if (resolve(dataDir) !== e2eData) throw new Error(`resetData는 .e2e-data 폴더에서만 쓸 수 있어요: ${dataDir}`);
  // openDb는 다른 연결이 쓰는 동안 기다리도록 busy_timeout을 건다.
  const database = openDb(resolve(e2eData, "ols.db"));
  try {
    transaction(database, () => {
      database.exec("DELETE FROM posts; DELETE FROM photos; DELETE FROM settings; DELETE FROM boards");
      seedBoards(database);
    });
  } finally {
    database.close();
  }
}

/** playwright.config.ts에 적은 시험용 계정 중 첫 번째. */
export const e2eAccount = { id: "e2e-one", password: "e2e-password-one" };

/** 화면을 거치지 않고 로그인해서, 이 page가 로그인한 상태로 시작하게 한다. */
export async function login(page: Page) {
  // 앱 주소는 설정의 baseURL을 따른다. 서버가 Origin을 확인하므로 직접 붙인다.
  const origin = new URL((await page.request.get("/api/health")).url()).origin;
  const res = await page.request.post("/api/login", { data: e2eAccount, headers: { origin } });
  if (!res.ok()) throw new Error(`시험 로그인에 실패했어요: ${res.status()}`);
}

/** 처음 설치하면 있는 게시판들의 ID: "데이트"(핀 켬, 장소 필수), "일상"(핀 끔) */
function boardIds(): string[] {
  const database = openDb(resolve(e2eData, "ols.db"));
  try {
    return (database.prepare("SELECT id FROM boards ORDER BY position").all() as { id: string }[]).map((row) => row.id);
  } finally {
    database.close();
  }
}

/**
 * 로그인하고, 글과 사진을 저장하는 함수를 준다.
 * 날짜를 안 적으면 모두 같은 날이라서 나중에 저장한 글이 더 최신 글이다.
 */
export async function writer(page: Page) {
  await login(page);
  const origin = new URL((await page.request.get("/api/health")).url()).origin;
  const [datingBoard, dailyBoard] = boardIds() as [string, string];

  /** "데이트"에 글을 저장하고 ID를 준다. 안 적은 칸은 빈 글의 값이다. */
  async function savePost(input: Partial<PostInput> = {}): Promise<string> {
    const data: PostInput = {
      boardId: datingBoard,
      title: "함께 걸은 날",
      date: "2024-05-05",
      time: "day",
      weather: null,
      temp: null,
      place: { name: "서울숲", lat: 37.5444, lng: 127.0374 },
      song: null,
      blocks: [],
      coverPhotoId: null,
      ...input,
    };
    const res = await page.request.post("/api/posts", { data, headers: { origin } });
    if (res.status() !== 201) throw new Error(`시험 글을 저장하지 못했어요: ${await res.text()}`);
    return ((await res.json()) as { id: string }).id;
  }

  /** 그 크기의 사진을 그려서 올리고 ID를 준다. svg를 주면 그 그림을 쓴다. */
  async function savePhoto(width: number, height: number, svg?: string): Promise<string> {
    const image = svg ? sharp(Buffer.from(svg)).resize(width, height) : sharp({ create: { width, height, channels: 3, background: "#468" } });
    const file = { name: "photo.jpg", mimeType: "image/jpeg", buffer: await image.jpeg().toBuffer() };
    const res = await page.request.post("/api/photos", { multipart: { file }, headers: { origin } });
    if (res.status() !== 201) throw new Error(`시험 사진을 올리지 못했어요: ${await res.text()}`);
    return ((await res.json()) as { id: string }).id;
  }

  return { savePost, savePhoto, dailyBoard };
}

/** 첫 화면을 열고 화면이 살아날 때까지 기다린다. 그전에 누른 것은 놓친다. query는 "?board=daily"처럼 적는다. */
export async function openHome(page: Page, query = "") {
  await page.goto(`/${query}`);
  await expectReady(page);
}

/** 화면이 살아날 때까지 기다린다. PostShell이 뒤쪽 화면의 폭을 쟀으면 그 안의 것도 준비를 마쳤다. */
export async function expectReady(page: Page) {
  await expect.poll(() => page.locator(".post-behind").evaluate((el: HTMLElement) => el.style.getPropertyValue("--scrollbar"))).not.toBe("");
}

/** 첫 화면의 목록에서 제목이 title인 글 */
export const row = (page: Page, title: string) => page.locator(".rows .item").filter({ has: page.locator("b").getByText(title, { exact: true }) });

/**
 * WebKit만 오류로 알리는, 해가 없는 말. ResizeObserver가 부른 함수 때문에 크기가 또 바뀌면 다음 장면에 마저 알리겠다는 뜻이다.
 * 글을 닫을 때 스크롤바의 폭을 재는 PostShell에서 가끔 나오고, 화면에는 아무 표시도 없다.
 */
const HARMLESS = "ResizeObserver loop completed with undelivered notifications.";

/** 화면에서 나는 오류를 모은다. 시험이 끝났을 때 비어 있어야 한다. */
export function collectPageErrors(page: Page): Error[] {
  const errors: Error[] = [];
  page.on("pageerror", (error) => error.message !== HARMLESS && errors.push(error));
  return errors;
}

/** 브라우저가 직접 받는 바깥 자원(지도 스타일, 유튜브)을 가짜로 바꾼다. 화면을 열기 전에 부른다. */
export async function mockBrowserServices(page: Page) {
  await page.route("https://tiles.openfreemap.org/styles/**", (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  );
  await page.route("https://www.youtube.com/iframe_api*", (route) =>
    route.fulfill({ path: fakeYouTube, contentType: "text/javascript" }),
  );
}

/** 글이 열리는 상자 */
export const shell = (page: Page) => page.locator(".post-shell");

export async function expectPost(page: Page, title: string) {
  await expect(shell(page).getByRole("heading", { level: 1 })).toHaveText(title);
}

export async function closePost(page: Page) {
  await shell(page).getByRole("button", { name: "닫기" }).click();
  await expect(shell(page)).toBeHidden();
}

/**
 * 화면이 옮겨 가는 움직임이 끝날 때까지 기다린다. 그동안 locator.click()은 누를 수 있을 때까지 다시 해 보면서 화면을 스크롤한다.
 * 스크롤한 자리를 재는 시험에서 다음 것을 누르기 전에 쓴다.
 */
export const settle = (page: Page) => expect.poll(() => page.evaluate(() => document.activeViewTransition == null)).toBe(true);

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

export async function drag(page: Page, from: { x: number; y: number }, by: { x: number; y: number }, holdMs = 0) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + by.x / 2, from.y + by.y / 2, { steps: 5 });
  await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 5 });
  await page.waitForTimeout(holdMs);
  await page.mouse.up();
}

/** 굵은 검은 테두리에 모서리가 각진 상자 */
export async function expectThick(box: Locator) {
  await expect(box).toHaveCSS("border-top-color", "rgb(0, 0, 0)");
  await expect(box).toHaveCSS("border-top-width", "5px");
  await expect(box).toHaveCSS("border-top-left-radius", "0px");
}
