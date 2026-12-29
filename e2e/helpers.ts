import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Page } from "@playwright/test";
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

/** 첫 화면의 최근 기록, 로그인, 블로그 보기를 누를 수 있게 한다. 폰에서는 시트를 열어야 보인다. */
export async function showRecent(page: Page) {
  const handle = page.locator(".sheet-handle");
  if (!(await handle.isVisible())) return;
  // 화면이 살아나기 전에 누른 것은 놓치므로 열릴 때까지 다시 누른다.
  await expect(async () => {
    if ((await handle.getAttribute("aria-expanded")) === "false") await handle.click();
    await expect(handle).toHaveAttribute("aria-expanded", "true", { timeout: 1000 });
  }).toPass();
  // 요약이 사라지는 동안에는 같은 글의 링크가 둘이다.
  await expect(page.locator(".sheet-summary")).toBeHidden();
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
