// 스펙 11절(다 됐다고 볼 기준)을 사이트를 쓰는 사람처럼 확인한다. 다른 시험이 이미 확인한 것은 되풀이하지 않는다.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import exifr from "exifr";
import sharp from "sharp";
import { TIMES, WEATHERS, type Block, type Board, type Song } from "../src/lib/types";
import { weatherText } from "../src/lib/weather";
import { openDb } from "../src/server/db";
import { boardButton, desk, opener, unfold } from "./desk";
import { closePost, collectPageErrors, e2eAccount, expectPost, login, mockBrowserServices, openHome, resetData, row, shell, writer } from "./helpers";

const root = fileURLToPath(new URL("..", import.meta.url));

let pageErrors: Error[];
test.beforeEach(async ({ page }) => {
  await mockBrowserServices(page);
  resetData();
  pageErrors = collectPageErrors(page);
});
test.afterEach(() => expect(pageErrors).toEqual([]));
test.afterAll(() => resetData());

/* ---------- 로그인하지 않은 사람 ---------- */

/** 데이터 폴더에 있는 것 전부: 표마다 모든 줄과, 파일마다 이름과 내용의 지문 */
function everything() {
  const data = join(root, ".e2e-data");
  const database = openDb(join(data, "ols.db"));
  try {
    const tables = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[];
    const rows = tables.map(({ name }) => [name, database.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all()]);
    const files = readdirSync(data, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && !entry.name.startsWith("ols.db"))
      .map((entry) => join(entry.parentPath, entry.name))
      .sort()
      .map((path) => [path, createHash("sha256").update(readFileSync(path)).digest("hex")]);
    return { rows: Object.fromEntries(rows), files: Object.fromEntries(files) };
  } finally {
    database.close();
  }
}

/** src/app에 있는 모든 route.ts의 주소. "/api/posts/[id]" */
const routes = readdirSync(join(root, "src/app"), { recursive: true, encoding: "utf8" })
  .filter((file) => /(^|[\\/])route\.[jt]sx?$/.test(file))
  .map((file) => `/${file.split(sep).slice(0, -1).join("/")}`);

test("로그인하지 않으면 모든 글을 읽을 수 있고, 어떤 주소를 직접 불러도 아무것도 바뀌지 않는다", async ({ page, playwright, baseURL }) => {
  const { savePost, savePhoto, dailyBoard } = await writer(page);
  const site = new URL(baseURL!).origin;
  const photo = { name: "a.jpg", mimeType: "image/jpeg", buffer: await sharp({ create: { width: 40, height: 30, channels: 3, background: "#468" } }).jpeg().toBuffer() };
  const empty = (await (await page.request.post("/api/boards", { data: { name: "빈 게시판", showPins: true }, headers: { origin: site } })).json()) as Board;
  const input = { boardId: dailyBoard, title: "처음 제목", date: "2024-05-05", time: "day", weather: null, temp: null, place: null, song: null, coverPhotoId: null } as const;
  const blocks = [{ id: "p", type: "photo" as const, photoId: await savePhoto(400, 300), caption: "" }];
  const postId = await savePost({ ...input, blocks });
  await savePost({ title: "핀이 있는 글" });
  const { updated_at: expectedUpdatedAt } = everything().rows.posts.find((row: { id: string }) => row.id === postId);

  // 로그인한 사람이 보내면 정말로 바뀌는 요청들. 맨 아래에서 그대로 보내 본다.
  const changes: Record<string, { id?: string; data?: unknown; multipart?: { file: typeof photo } }> = {
    "POST /api/posts": { data: { ...input, title: "새 글", blocks: [] } },
    "PUT /api/posts/[id]": { id: postId, data: { ...input, title: "바뀐 제목", blocks, expectedUpdatedAt } },
    "DELETE /api/posts/[id]": { id: postId },
    "POST /api/photos": { multipart: { file: photo } },
    "POST /api/boards": { data: { name: "새 게시판", showPins: true } },
    "PUT /api/boards": { data: { order: [empty.id, dailyBoard] } },
    "PUT /api/boards/[id]": { id: empty.id, data: { name: "바뀐 이름", showPins: false } },
    "DELETE /api/boards/[id]": { id: empty.id },
    "PUT /api/settings": { data: { intro: "바뀐 소개" } },
  };
  // 로그인하지 않고 부르는 것이 맞는 주소들. 데이터는 건드리지 않는다.
  const open: Record<string, number> = { "POST /api/login": 400, "POST /api/logout": 200 };

  const send = (from: APIRequestContext, name: string, origin?: string) => {
    const [method, path] = name.split(" ") as [string, string];
    const { id = postId, data = {}, multipart } = changes[name] ?? {};
    return from.fetch(path.replace("[id]", id), { method, headers: origin ? { origin } : {}, ...(multipart ? { multipart } : { data }), maxRedirects: 0 });
  };

  const visitor = await playwright.request.newContext({ baseURL });
  const before = everything();
  const expected: Record<string, number[]> = {};
  const got: Record<string, number[]> = {};
  for (const path of routes) {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const name = `${method} ${path}`;
      // 어느 쪽에도 적지 않은 주소는 없어야(405) 한다. 새로 생기면 여기서 걸린다.
      expected[name] = name in changes ? [401, 403, 403] : name in open ? [open[name]!, 403, 403] : [405, 405, 405];
      got[name] = [];
      for (const origin of [site, "https://evil.example", undefined]) got[name].push((await send(visitor, name, origin)).status());
    }
  }
  expect(got).toEqual(expected);
  expect(Object.keys(got)).toEqual(expect.arrayContaining([...Object.keys(changes), ...Object.keys(open)]));

  // 화면이 부르는 서버 함수(서버 액션). 빌드가 적어 둔 목록이라서 새로 생기면 여기서 걸린다.
  const manifest = JSON.parse(readFileSync(join(root, ".next/server/server-reference-manifest.json"), "utf8")) as { node: Record<string, { exportedName: string }>; edge: object };
  const actions = Object.entries(manifest.node).map(([id, { exportedName }]) => ({ id, exportedName }));
  expect(actions.map(({ exportedName }) => exportedName).sort()).toEqual(["readManageState"]);
  expect(manifest.edge).toEqual({});
  const act = async (from: APIRequestContext, id: string, origin: string) => {
    const response = await from.post("/manage", { headers: { origin, "next-action": id, "content-type": "text/plain;charset=UTF-8", accept: "text/x-component" }, data: "[]", maxRedirects: 0 });
    return { status: response.status(), text: await response.text() };
  };
  for (const { id, exportedName } of actions) {
    const answer = await act(visitor, id, site);
    expect(answer.status, exportedName).toBe(200);
    expect(answer.text, exportedName).toMatch(/^1:null$/m);
    expect(answer.text, exportedName).not.toContain("빈 게시판");
    expect(await act(visitor, id, "https://evil.example"), exportedName).toMatchObject({ status: 500, text: expect.not.stringContaining("빈 게시판") });
  }

  expect(everything()).toEqual(before);

  // 읽기는 모두 된다.
  const home = await (await visitor.get("/")).text();
  const items = [...home.matchAll(/ href="\/post\/([^"]+)".*?<b>(.*?)<\/b>/gs)].map((match) => ({ id: match[1]!, title: match[2]! }));
  expect(items.map(({ title }) => title)).toEqual(["핀이 있는 글", "처음 제목"]);
  for (const { id, title } of items) expect(await (await visitor.get(`/post/${id}`)).text()).toContain(`${title}</h1>`);
  expect((await visitor.get(`/photos/${blocks[0]!.photoId}-view.webp`)).status()).toBe(200);
  await visitor.dispose();

  // 같은 요청이 로그인한 사람에게는 통한다. 아니면 위에서 거절된 까닭이 로그인이 아닐 수 있다.
  for (const { id, exportedName } of actions) expect((await act(page.request, id, site)).text, exportedName).toContain("빈 게시판");
  let last = JSON.stringify(everything());
  for (const name of Object.keys(changes)) {
    expect((await send(page.request, name, site)).ok(), name).toBe(true);
    const now = JSON.stringify(everything());
    expect(now === last, `${name}: 바뀐 것이 없다`).toBe(false);
    last = now;
  }
});

/* ---------- 사진에 남은 위치 ---------- */

/** 사진 파일에 숨은 정보. exifr는 WebP를 열지 못해서, 꺼내는 것은 sharp가 하고 exifr는 읽기만 한다. */
async function hidden(bytes: Buffer) {
  const { exif, xmp, iptc } = await sharp(bytes).metadata();
  // 꺼낸 것은 "Exif\0\0"으로 시작한다.
  return { exif, xmp, iptc, gps: exif && (await exifr.gps(exif.subarray(6))) };
}

test("위치가 든 사진을 올려도, 사이트가 내보내는 사진에는 위치가 없다", async ({ page }) => {
  const buffer = await sharp({ create: { width: 1200, height: 900, channels: 3, background: "#c84" } })
    .withExif({ IFD0: { Make: "SecretPhone" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "37/1 32/1 40/1", GPSLongitudeRef: "E", GPSLongitude: "127/1 2/1 15/1" } })
    .jpeg()
    .toBuffer();
  const place = { latitude: expect.closeTo(37.5444, 3), longitude: expect.closeTo(127.0375, 3) };
  expect((await hidden(buffer)).gps).toEqual(place);
  // 내보내는 것과 같은 WebP에 위치가 남아 있었다면 찾아낸다.
  expect((await hidden(await sharp(buffer).keepExif().webp().toBuffer())).gps).toEqual(place);

  await login(page);
  await page.goto("/write");
  const sent = page.waitForRequest((request) => request.method() === "POST" && new URL(request.url()).pathname === "/api/photos");
  await choosePhotos(page, [{ name: "a.jpg", mimeType: "image/jpeg", buffer }]);
  await sent;
  const picture = page.locator('.write-block img[src^="/photos/"]');
  await expect(picture).toBeVisible();
  const view = (await picture.getAttribute("src"))!;
  for (const src of [view, view.replace("-view.", "-thumb.")]) {
    const response = await page.request.get(src);
    expect(response.status(), src).toBe(200);
    expect(response.headers()["content-type"]).toBe("image/webp");
    expect(await hidden(await response.body()), src).toEqual({ exif: undefined, xmp: undefined, iptc: undefined, gps: undefined });
  }
});

type Picture = { name: string; mimeType: string; buffer: Buffer };

/** 글쓰기 화면에서 "+ 사진"을 눌러 한꺼번에 고른다. */
async function choosePhotos(page: Page, pictures: Picture[]) {
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "+ 사진", exact: true }).click()]);
  await chooser.setFiles(pictures);
}

/* ---------- 옛 글 ---------- */

test("옛 글 그대로: 시간대 셋 × 날씨 다섯과 없음, 모든 조각, 장소와 노래가 있고 없는 글이 모두 열리고 내용이 같다", async ({ page }) => {
  const { savePost, savePhoto, dailyBoard } = await writer(page);
  const photos = [await savePhoto(300, 200), await savePhoto(200, 300), await savePhoto(200, 200)] as const;
  const blocks: Block[] = [
    { id: "1", type: "text", runs: [{ text: "첫 줄\n둘째 줄 " }, { text: "굵게", bold: true }] },
    { id: "2", type: "heading", text: "소제목" },
    { id: "3", type: "photo", photoId: photos[0], caption: "사진 설명" },
    { id: "4", type: "divider" },
    { id: "5", type: "pair", photoIds: [photos[1], photos[2]] },
  ];
  const song: Song = { videoId: "dQw4w9WgXcQ", title: "Snowman", artist: "Sia", start: 5, end: 60 };
  const place = { name: "을왕리해수욕장", lat: 37.447, lng: 126.372 };
  const kinds = TIMES.flatMap((time) => [...WEATHERS, null].map((weather) => ({ time, weather })));
  const saved = [];
  for (const [n, { time, weather }] of kinds.entries()) {
    const post = { title: `글 ${n + 1}`, date: `2025-${String((n % 12) + 1).padStart(2, "0")}-10`, time, weather, temp: weather && n - 5, song: n % 2 ? song : null, place: n % 3 ? place : null, blocks: n % 4 === 3 ? [] : blocks, ...(n % 3 ? {} : { boardId: dailyBoard }) };
    saved.push({ ...post, id: await savePost(post) });
  }
  // 읽는 사람이 받은 링크로 연다.
  await page.context().clearCookies();
  for (const post of saved) {
    await page.goto(`/post/${post.id}`);
    await expectPost(page, post.title);
    const paper = shell(page).locator(".post");
    await expect(paper.locator(".date .mark")).toHaveAttribute("data-weather", post.weather ?? "none");
    const where = await paper.locator(".where").innerText();
    expect(where).toContain("2025년");
    expect(where.includes(place.name)).toBe(post.place !== null);
    if (post.weather) expect(where).toContain(weatherText(post));
    await expect(paper.locator(".song")).toHaveCount(post.song ? 1 : 0);
    if (post.song) await expect(paper.locator(".song")).toContainText("Snowman");
    const full = post.blocks.length > 0;
    await expect(paper.locator(".body > *")).toHaveCount(full ? 5 : 0);
    if (!full) continue;
    expect(await paper.locator(".text").evaluate((el) => el.textContent)).toBe("첫 줄\n둘째 줄 굵게");
    await expect(paper.locator(".text strong")).toHaveText("굵게");
    await expect(paper.locator(".part")).toHaveText("소제목");
    await expect(paper.locator("figcaption")).toHaveText("사진 설명");
    expect(await paper.locator(".body img").evaluateAll((list) => list.map((img) => img.getAttribute("src")))).toEqual(photos.map((id) => `/photos/${id}-view.webp`));
  }
});

/* ---------- 폭 360px ---------- */

const PHONE = 360;
/** 띄어쓰기 없는 200자 */
const WORD = "a".repeat(200);

/** 옆으로 넘치는 것이 없는지. 넘치면 화면(innerWidth)이 따라 넓어지는 폰이 있어서 360과 견준다. */
async function expectFits(page: Page) {
  const found = await page.evaluate((width) => {
    const name = (el: Element) => `${el.tagName} ${el.className} ${el.textContent.slice(0, 30)}`;
    // 핀은 지도 밖에도 있고, 게시판과 해의 줄은 제 안에서만 옆으로 민다. DndLiveRegion은 읽어 주기만 하는 것이다.
    const seen = [...document.querySelectorAll("body *")].filter(
      (el) => !el.closest("[inert], [aria-hidden=true], .map-canvas, .boards, .pick, [id^=DndLiveRegion]") && el.checkVisibility({ visibilityProperty: true }),
    );
    // 한 줄로 줄여 "…"를 붙인 글자의 나머지는 보이지 않는다.
    const shortened = (el: Element | null): boolean => el !== null && (getComputedStyle(el).textOverflow === "ellipsis" || shortened(el.parentElement));
    const outside = seen.filter((el) => {
      const { left, right } = el.getBoundingClientRect();
      return (left < -0.5 || right > width + 0.5) && !shortened(el.parentElement);
    });
    // 제 안에서 스크롤되는 상자는 화면의 폭만 봐서는 넘친 것을 알 수 없다.
    const pushed = seen.filter((el) => el.scrollWidth > el.clientWidth && /auto|scroll/.test(getComputedStyle(el).overflowX));
    return { screen: window.innerWidth, over: Math.max(0, document.documentElement.scrollWidth - width), outside: outside.map(name), pushed: pushed.map(name) };
  }, PHONE);
  expect(found).toEqual({ screen: PHONE, over: 0, outside: [], pushed: [] });
}

test("폭 360px: 긴 제목, 띄어쓰기 없는 200자, 이모지가 있어도 어느 화면도 옆으로 넘치지 않는다", async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: PHONE, height: 664 });
  const { savePost, savePhoto } = await writer(page);
  const headers = { origin: new URL((await page.request.get("/api/health")).url()).origin };
  const cakes = "🍰".repeat(10);
  const board = (await (await page.request.post("/api/boards", { data: { name: cakes, showPins: true }, headers })).json()) as Board;
  await page.request.post("/api/boards", { data: { name: "W".repeat(20), showPins: false }, headers });
  await page.request.put("/api/settings", { data: { intro: WORD }, headers });
  const photos = [await savePhoto(1600, 300), await savePhoto(300, 1600)] as const;
  const party = "🎉".repeat(50);
  const beach = { name: "👩‍❤️‍👨".repeat(12), lat: 35.1587, lng: 129.1604 };
  const forest = { name: "W".repeat(100), lat: 37.5444, lng: 127.0374 };
  // 100자 제목 셋: 이모지, 한글, 띄어쓰기 없는 영어. 숲에는 글이 둘이라 목록 카드가 뜬다.
  await savePost({ title: "가나다라마바사아자차".repeat(10), date: "2024-01-01", place: forest, weather: "cloudy" });
  await savePost({ title: "W".repeat(100), date: "2024-01-02", place: forest, weather: "snow", temp: -12, time: "sunset" });
  const id = await savePost({
    boardId: board.id,
    title: party,
    date: "2024-01-03",
    place: beach,
    weather: "partly",
    temp: -12,
    time: "sunset",
    song: { videoId: "dQw4w9WgXcQ", title: "🎵".repeat(100), artist: WORD, start: null, end: null },
    blocks: [
      { id: "1", type: "text", runs: [{ text: WORD }, { text: "굵게".repeat(100), bold: true }] },
      { id: "2", type: "heading", text: "W".repeat(100) },
      { id: "3", type: "photo", photoId: photos[0], caption: WORD },
      { id: "4", type: "pair", photoIds: [...photos] },
      { id: "5", type: "text", runs: [{ text: "👩‍❤️‍👨".repeat(100) }] },
    ],
  });

  await test.step("첫 화면과, 거기서 연 글", async () => {
    await openHome(page);
    await expectFits(page);
    await page.getByRole("button", { name: "지도로 바꾸기" }).click();
    await expect(page.locator(".panel canvas, .panel svg").first()).toBeVisible();
    await expectFits(page);
    await page.getByRole("button", { name: "달력으로 바꾸기" }).click();
    await row(page, party).click();
    await expectPost(page, party);
    await expect(shell(page).locator("iframe")).toBeVisible();
    await expectFits(page);
    await closePost(page);
  });

  /** 화면을 열고, 그 화면의 무언가가 보이면 잰다. */
  const check = (name: string, path: string, sign: Locator) =>
    test.step(name, async () => {
      await page.goto(path);
      await expect(sign).toBeVisible();
      await expectFits(page);
    });
  await check("게시판", `/?board=${board.slug}`, row(page, party));
  await check("주소로 연 글", `/post/${id}`, shell(page).locator("iframe"));
  await check("없는 글", "/post/nope", page.getByText("찾는 글이 없어요"));
  await check("없는 화면", "/nope", page.getByRole("heading", { name: "찾는 화면이 없어요" }));
  await check("관리", "/manage", page.getByRole("heading", { name: "소개 글" }));

  const title = page.getByRole("textbox", { name: "제목", exact: true });
  await check("빈 글쓰기", "/write", title);
  await test.step("다 채운 글쓰기", async () => {
    await title.fill(party);
    await page.getByRole("textbox", { name: "글", exact: true }).fill(WORD);
    await choosePhotos(page, [{ name: `${WORD}.jpg`, mimeType: "image/jpeg", buffer: await sharp({ create: { width: 1600, height: 200, channels: 3, background: "#468" } }).jpeg().toBuffer() }]);
    await expect(page.locator('.write-block img[src^="/photos/"]')).toBeVisible();
    await page.getByRole("textbox", { name: "사진 설명" }).fill(WORD);
    const info = desk(page);
    await unfold(page, "place");
    await info.getByLabel("장소 검색", { exact: true }).fill("서울숲");
    await info.getByRole("button", { name: "검색", exact: true }).click();
    await expect(info.getByRole("list", { name: "찾은 곳" })).toBeVisible();
    // 빠진 것이 있어서 까닭이 나온다.
    await info.getByRole("button", { name: "올리기", exact: true }).click();
    await expect(info.getByText(/^이 게시판은 장소가 필요해요/)).toBeVisible();
    await expectFits(page);
  });

  // 게시판, 장소 이름, 곡 제목, 가수까지 모두 긴 글. 작은 지도와 노래 플레이어도 나온다.
  const info = desk(page);
  await check("고치기", `/post/${id}/edit`, info.locator("iframe"));
  await expect(boardButton(page)).toHaveText(cakes);
  await expectFits(page);
  await unfold(page, "place");
  await expect(info.getByLabel("글에 보일 이름", { exact: true })).toHaveValue(beach.name);
  await expect(info.getByLabel("가수", { exact: true })).toHaveValue(WORD);
  await expect(info.locator(".maplibregl-canvas")).toBeVisible();
  // 같은 사진을 두 번 넣은 글이다. 사진 칸마다 단추가 있다.
  await expect(info.locator(".write-slot .tag")).toHaveCount(3);
  await expectFits(page);

  await page.context().clearCookies();
  await check("로그인", "/login", page.getByLabel("비밀번호"));
});

/* ---------- 키보드만으로 ---------- */

/** key(Tab이나 Shift+Tab)만 눌러서 target까지 간다. 닿은 곳의 초점이 눈에 보여야 한다. 글쓰기의 칸은 깜빡이는 커서로 보인다. */
async function walkTo(page: Page, target: Locator, key = "Tab") {
  await expect(target).toBeVisible();
  const passed: string[] = [];
  for (let n = 0; n < 40; n++) {
    await page.keyboard.press(key);
    const now = await page.evaluate(() => {
      const el = document.activeElement!;
      const { left, top, right, bottom } = el.getBoundingClientRect();
      const { outlineStyle, outlineWidth } = getComputedStyle(el);
      return {
        name: el.getAttribute("aria-label") ?? el.textContent,
        inView: right > 0 && bottom > 0 && left < innerWidth && top < innerHeight,
        ring: (outlineStyle !== "none" && parseFloat(outlineWidth) >= 1) || el.matches(".write :is(input, textarea, [contenteditable])"),
      };
    });
    passed.push(now.name);
    if (await target.evaluate((el) => el === document.activeElement)) {
      expect(now).toMatchObject({ inView: true, ring: true });
      return;
    }
  }
  throw new Error(`${key}으로 갈 수 없어요. 지나온 곳: ${passed.join(" → ")}`);
}

test("PC: 키보드만으로 첫 화면에서 글을 열어 읽고 닫고, 지도로 바꾸고, 로그인해 글을 써서 올린다", async ({ page }, info) => {
  test.skip(info.project.name !== "pc", "pc만");
  const { savePost } = await writer(page);
  await savePost({ title: "키보드로 읽을 글", blocks: [{ id: "t", type: "text", runs: [{ text: "긴 글을 읽는다.\n".repeat(80) }] }] });
  await page.context().clearCookies();
  await page.goto("/");

  const recent = row(page, "키보드로 읽을 글");
  await walkTo(page, recent);
  await page.keyboard.press("Enter");
  await expectPost(page, "키보드로 읽을 글");
  // 초점이 글로 와 있어서 바로 내려 읽을 수 있다.
  await expect(shell(page).getByRole("heading", { level: 1 })).toBeFocused();
  await page.keyboard.press("PageDown");
  await expect.poll(() => shell(page).locator(".post-scroller").evaluate((el) => el.scrollTop)).toBeGreaterThan(100);

  await walkTo(page, shell(page).getByRole("button", { name: "닫기" }), "Shift+Tab");
  await page.keyboard.press("Enter");
  await expect(shell(page)).toBeHidden();
  await expect(recent).toBeFocused();

  await walkTo(page, page.getByRole("button", { name: "지도로 바꾸기" }), "Shift+Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "달력으로 바꾸기" })).toBeFocused();
  await expect(page.getByRole("button", { name: "한국" })).toBeVisible();

  await walkTo(page, page.getByRole("link", { name: "로그인", exact: true }));
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/login");

  await walkTo(page, page.getByLabel("아이디"));
  await page.keyboard.type(e2eAccount.id);
  await walkTo(page, page.getByLabel("비밀번호"));
  await page.keyboard.type(e2eAccount.password);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("button", { name: "로그아웃" })).toBeVisible();

  await walkTo(page, page.getByRole("link", { name: "글쓰기", exact: true }));
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/write");
  await walkTo(page, boardButton(page));
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitemradio", { name: "일상", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await walkTo(page, page.getByRole("textbox", { name: "제목", exact: true }));
  await page.keyboard.type("키보드로 쓴 글");
  await walkTo(page, page.getByRole("textbox", { name: "글", exact: true }));
  await page.keyboard.type("키보드만으로 썼다.");
  await walkTo(page, page.getByRole("button", { name: "올리기", exact: true }), "Shift+Tab");
  await page.keyboard.press("Enter");
  await expectPost(page, "키보드로 쓴 글");
  await expect(shell(page).locator(".text")).toHaveText("키보드만으로 썼다.");
});

/* ---------- 폰에서 사진 10장짜리 글 ---------- */

/** 폰으로 찍은 것만 한 사진. 번호마다 높이가 달라서 어느 사진인지 알 수 있고, 잡음이 있어서 진짜 사진처럼 몇 MB다. */
async function phonePhoto(n: number): Promise<Picture> {
  const grain = await sharp({ create: { width: 1000, height: 750, channels: 3, background: "#888", noise: { type: "gaussian", mean: 128, sigma: 40 } } }).png().toBuffer();
  const buffer = await sharp(grain).resize(4000, 3000 - n * 100, { fit: "fill" }).modulate({ hue: n * 36 }).jpeg({ quality: 90 }).toBuffer();
  return { name: `${n}.jpg`, mimeType: "image/jpeg", buffer };
}
/** 긴 쪽을 2560으로 줄인 n번 사진의 높이 */
const viewHeight = (n: number) => Math.round((3000 - n * 100) * 0.64);

test("폰: 로그인해서 사진 10장짜리 글을 쓰고 올려 끝까지 읽고, 고치고, 지운다", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone만");
  // 큰 사진 열 장을 만들고 올린다. 다른 시험이 함께 도는 컴퓨터에서는 오래 걸린다.
  test.setTimeout(180_000);
  const numbers = Array.from({ length: 10 }, (_, n) => n);
  const photos: Picture[] = [];
  for (const n of numbers) photos.push(await phonePhoto(n));

  await test.step("로그인하고 글쓰기로 간다", async () => {
    await page.goto("/");
    await page.getByRole("link", { name: "로그인", exact: true }).tap();
    await page.getByLabel("아이디").fill(e2eAccount.id);
    await page.getByLabel("비밀번호").fill(e2eAccount.password);
    await page.getByRole("button", { name: "로그인" }).tap();
    await expect(page).toHaveURL("/");
    await page.getByRole("link", { name: "글쓰기" }).first().tap();
    await expect(page).toHaveURL("/write");
  });

  const write = page.locator(".write");
  const field = (name: string) => write.getByLabel(name, { exact: true });
  const press = (name: string) => write.getByRole("button", { name, exact: true }).tap();
  /** n번째 조각을 누르고, 그 아래에 글을 끼워 넣는다. */
  const insertText = async (n: number, text: string) => {
    await write.locator(".write-block").nth(n - 1).locator("img").tap();
    await write.getByRole("button", { name: "+ 글", exact: true }).tap();
    await page.keyboard.type(text);
  };

  await test.step("사진 열 장을 한꺼번에 고르고 사이사이에 글을 쓴다", async () => {
    await field("제목").fill("사진이 많은 날");
    await page.getByRole("textbox", { name: "글", exact: true }).tap();
    await page.keyboard.type("아침 일찍 만났다.");
    await choosePhotos(page, photos);
    await expect(write.locator('.write-block img[src^="/photos/"]')).toHaveCount(10, { timeout: 120_000 });
    // 0번은 처음 쓴 글, 그 뒤로 사진 열 장
    await insertText(4, "점심은 국수였다.");
    await insertText(9, "해가 질 때까지 걸었다.");
  });

  await test.step("장소를 찾고, 날씨를 확인하고, 노래와 구간을 정한다", async () => {
    await unfold(page, "place");
    await field("장소 검색").fill("서울숲");
    await press("검색");
    await write.getByRole("list", { name: "찾은 곳" }).getByRole("button", { name: /^서울숲 / }).tap();
    await expect(field("글에 보일 이름")).toHaveValue("서울숲");
    // 장소와 날짜로 저절로 채워진다.
    await expect(opener(page, "sky")).toHaveText("비 12°");
    await field("유튜브 링크").fill("https://youtu.be/dQw4w9WgXcQ");
    await field("유튜브 링크").blur();
    await expect(field("곡 제목")).toHaveValue("시험 노래");
    await field("시작 시간").fill("1:05");
    await field("끝 시간").fill("2:10");
    await field("끝 시간").blur();
  });

  await press("올리기");
  await expect(page).toHaveURL(/\/post\/[^/]+$/);
  await expectPost(page, "사진이 많은 날");
  const address = new URL(page.url()).pathname;

  /** 글을 맨 위에서 맨 아래까지 내려 읽으며, 보이는 순서대로 글과 사진(높이)을 적는다. */
  const read = async () => {
    const seen: (string | number)[] = [];
    for (const part of await shell(page).locator(".body .text, .body img").all()) {
      await part.scrollIntoViewIfNeeded();
      if (await part.evaluate((el) => el.tagName !== "IMG")) {
        seen.push((await part.innerText()).trim());
        continue;
      }
      await expect.poll(() => part.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(2560);
      seen.push(await part.evaluate((img: HTMLImageElement) => img.naturalHeight));
    }
    return seen;
  };
  const heights = numbers.map(viewHeight);
  const rest = [...heights.slice(0, 3), "점심은 국수였다.", ...heights.slice(3, 7), "해가 질 때까지 걸었다.", ...heights.slice(7)];

  await test.step("끝까지 읽는다", async () => {
    await expect(shell(page).locator(".where")).toContainText(/서울숲.*비 12°/s);
    // 노래는 정한 곳(1:05)부터 저절로 켜진다. 서서히 커지고 되풀이되는 것은 music.spec.ts가 본다.
    await expect(shell(page).locator("iframe")).toBeVisible();
    const loads = () => page.evaluate(() => (window as unknown as { __yt: { calls: { method: string; args: unknown[] }[] } }).__yt.calls.filter(({ method }) => method === "loadVideoById"));
    await expect.poll(loads).toEqual([{ method: "loadVideoById", args: ["dQw4w9WgXcQ", 65] }]);
    expect(await read()).toEqual(["아침 일찍 만났다.", ...rest]);
    // 맨 끝의 출처까지 내려갈 수 있다.
    const credit = shell(page).getByRole("link", { name: "Open-Meteo" });
    await credit.scrollIntoViewIfNeeded();
    await expect(credit).toBeInViewport();
  });

  await test.step("닫으면 첫 화면의 달력과 목록에 있다", async () => {
    await closePost(page);
    await expect(page).toHaveURL("/");
    await expect(page.locator(".rows .item")).toHaveCount(1);
    await expect(row(page, "사진이 많은 날")).toContainText(/서울숲.*비 12°/s);
    await expect(page.locator(".year .day.has .mark")).toHaveAttribute("data-weather", "rain");
  });

  await test.step("글 하나를 고친다", async () => {
    await row(page, "사진이 많은 날").tap();
    await shell(page).getByRole("link", { name: "수정" }).tap();
    await expect(page).toHaveURL(`${address}/edit`);
    await expect(write.locator('.write-block img[src^="/photos/"]').first()).toBeVisible();
    await page.getByRole("textbox", { name: "글", exact: true }).first().fill("늦잠을 자서 점심에 만났다.");
    await press("올리기");
    await expect(page).toHaveURL(address);
    await expectPost(page, "사진이 많은 날");
    expect(await read()).toEqual(["늦잠을 자서 점심에 만났다.", ...rest]);
  });

  await test.step("지우면 글도 사진도 없다", async () => {
    const photo = (await shell(page).locator(".body img").first().getAttribute("src"))!;
    await shell(page).getByRole("button", { name: "삭제" }).tap();
    await page.getByRole("dialog").getByRole("button", { name: "삭제" }).tap();
    await expect(shell(page)).toBeHidden();
    await page.goto("/");
    await expect(page.getByText("아직 글이 없어요")).toBeVisible();
    expect((await page.request.get(address)).status()).toBe(404);
    expect((await page.request.get(photo)).status()).toBe(404);
  });
});
