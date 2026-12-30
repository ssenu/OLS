import { expect, test, type Page, type Response } from "@playwright/test";
import { collectPageErrors, mockBrowserServices, openStill, resetData, showRecent, writer } from "./helpers";
import { card, link, summary } from "./landing-page";

// 로그인 아이디는 로그인의 절반이다. 로그인하지 않은 사람에게 가는 어떤 답에도 없어야 한다.
const IDS = ["e2e-one", "e2e-two"];
// 핀을 끈 게시판의 글은 정확한 곳을 알리지 않는다. 장소의 이름은 보인다.
const HIDDEN = { name: "둘만 아는 언덕", lat: 37.123456, lng: 126.654321 };
// 글을 열어야만 받는 말. 목록의 짧은 소개에는 없다. Chromium은 Next의 자료에 든 한글을 깨뜨려 돌려줘서 영어로 적는다.
const CAPTION = "one umbrella for two";
const SECRETS = [...IDS, "37.1234", "126.6543"];

let pageErrors: Error[];
test.beforeEach(async ({ page }) => {
  await mockBrowserServices(page);
  resetData();
  pageErrors = collectPageErrors(page);
});
test.afterEach(() => expect(pageErrors).toEqual([]));
test.afterAll(() => resetData());

function expectNoSecrets(where: string, text: string) {
  for (const secret of SECRETS) expect(text.includes(secret), `${where}에 ${secret}가 들어 있어요`).toBe(false);
}

/**
 * 화면이 우리 서버에서 받는 것(HTML, Next가 보내는 자료, JSON, 코드)을 모두 모은다.
 * 돌려주는 함수는 다 받기를 기다려 검사하고, 검사한 주소(경로와 ?뒤)를 준다.
 */
function record(page: Page, origin: string) {
  const bodies: Promise<{ url: URL; rsc: boolean; status: number; text: string }>[] = [];
  page.on("response", (response: Response) => {
    const url = new URL(response.url());
    if (url.origin !== origin) return;
    const rsc = response.request().headers()["rsc"] === "1";
    const status = response.status();
    // 몸이 없는 답(옮겨 가기)과 화면을 떠나 버린 답은 빈 글로 둔다. 아래에서 꼭 있어야 할 것은 따로 확인한다.
    bodies.push(response.text().then(
      (text) => ({ url, rsc, status, text }),
      () => ({ url, rsc, status, text: "" }),
    ));
  });
  return async () => {
    const got = await Promise.all(bodies);
    for (const { url, text } of got) expectNoSecrets(url.pathname + url.search, text);
    return got.filter((body) => body.text !== "" && body.status === 200);
  };
}

test("로그인하지 않은 사람에게는 계정 아이디와, 핀을 끈 게시판의 좌표가 가지 않는다", async ({ page, playwright, baseURL, isMobile }) => {
  const { savePost, savePhoto, dailyBoard } = await writer(page);
  const photoId = await savePhoto(400, 300);
  // 블로그의 두 번째 쪽이 생기게 12개보다 많이 쓴다.
  for (let n = 1; n <= 13; n++) await savePost({ title: `옛 글 ${n}`, date: "2024-01-01", place: null, boardId: dailyBoard });
  const id = await savePost({
    title: "비 오는 날 전시회",
    blocks: [{ id: "t", type: "text", runs: [{ text: "우산 하나를 같이 썼다." }] }, { id: "p", type: "photo", photoId, caption: CAPTION }],
  });
  // 두 번째 계정이 쓴 글도 하나
  const origin = new URL(baseURL!).origin;
  const two = await page.request.post("/api/login", { data: { id: IDS[1], password: "e2e-password-two" }, headers: { origin } });
  expect(two.ok()).toBe(true);
  const hidden = await savePost({ title: "둘째가 쓴 글", date: "2024-05-04", place: HIDDEN, boardId: dailyBoard });
  // 고치는 화면은 그 좌표를 받는다.
  expect(await (await page.request.get(`/post/${hidden}/edit`)).text()).toContain(String(HIDDEN.lat));
  await page.context().clearCookies();

  // 화면을 거치지 않고 받는 것: 쿠키 없는 새 손님
  const visitor = await playwright.request.newContext({ baseURL });
  const fetchText = async (path: string, status: number, headers: Record<string, string> = {}) => {
    // Next는 RSC 요청을 ?_rsc=가 붙은 주소로 한 번 옮긴다.
    const rsc = headers.rsc === "1";
    const response = await visitor.get(path, { headers, maxRedirects: rsc ? 1 : 0 });
    expect(response.status(), path).toBe(status);
    // 다른 사이트가 우리 화면을 자기 화면 안에 띄우지 못하고, 브라우저가 파일의 종류를 짐작하지 않는다.
    expect(response.headers(), path).toMatchObject({ "x-frame-options": "DENY", "x-content-type-options": "nosniff" });
    expect(response.headers(), path).not.toHaveProperty("x-powered-by");
    if (rsc) expect(response.headers()["content-type"], path).toContain("text/x-component");
    const text = await response.text();
    expectNoSecrets(path, text);
    expectNoSecrets(`${path}의 머리글`, JSON.stringify(response.headers()));
    return text;
  };

  const first = JSON.parse(await fetchText("/api/posts", 200)) as { next: string; items: { id: string }[] };
  expect(first.items[0]!.id).toBe(id);
  const second = JSON.parse(await fetchText(`/api/posts?cursor=${first.next}`, 200)) as { items: unknown[] };
  expect(second.items).toHaveLength(3);
  const slugs = [...(await fetchText("/blog", 200)).matchAll(/href="\/blog\/([^"?]+)"/g)].map((match) => match[1]!);
  expect(slugs.length).toBeGreaterThan(0);
  for (const slug of new Set(slugs)) {
    await fetchText(`/blog/${slug}`, 200);
    await fetchText(`/api/posts?board=${slug}`, 200);
    await fetchText(`/blog/${slug}`, 200, { rsc: "1" });
  }
  const home = await fetchText("/", 200);
  expect(home).toContain("비 오는 날 전시회");
  await fetchText(/\/_next\/static\/[^"]+\.js/.exec(home)![0], 200);
  expect(await fetchText(`/post/${id}`, 200)).toContain("우산 하나를 같이 썼다.");
  expect(await fetchText(`/post/${hidden}`, 200)).toContain(HIDDEN.name);
  expect(JSON.stringify(first.items)).toContain(HIDDEN.name);
  for (const path of ["/", "/blog", `/post/${id}`, `/post/${hidden}`, "/login"]) await fetchText(path, 200, { rsc: "1" });
  await fetchText("/api/posts?board=nope", 404);
  await fetchText("/api/health", 200);
  await fetchText("/post/nope", 404);
  await fetchText(`/photos/${photoId}-view.webp`, 200);
  await fetchText(`/photos/${photoId}-thumb.webp`, 200);
  // Next의 그림 줄이기는 꺼 둔다. 누구나 서버에 일을 시킬 수 있고, 지운 사진도 줄여 둔 것이 계속 나간다.
  await fetchText(`/_next/image?url=${encodeURIComponent(`/photos/${photoId}-view.webp`)}&w=1920&q=75`, 404);
  await fetchText("/login", 200);
  // 로그인이 필요한 곳은 거절만 한다.
  for (const path of ["/api/places?q=a", "/api/weather?lat=1&lng=1&date=2024-01-01&time=day", "/api/song?url=x"]) await fetchText(path, 401);
  for (const path of ["/write", "/manage", `/post/${id}/edit`, `/post/${hidden}/edit`]) expectNoSecrets(path, await (await visitor.get(path, { maxRedirects: 0 })).text());
  await visitor.dispose();

  // 화면에서 눌러 다니며 받는 것
  const check = record(page, origin);
  await openStill(page);
  // 지도의 핀 → 카드 → 글. PC는 올리면 지도 위에, 폰은 누르면 시트에 카드가 뜬다.
  const pinned = page.locator(".map-pin").first();
  if (isMobile) await pinned.click();
  else await pinned.hover();
  await link(isMobile ? summary(page) : card(page), "비 오는 날 전시회").click();
  const heading = page.locator(".post-shell").getByRole("heading", { level: 1 });
  await expect(heading).toHaveText("비 오는 날 전시회");
  expectNoSecrets("지도에서 연 글", await page.content());

  await page.locator(".post-shell").getByRole("button", { name: "닫기" }).click();
  await expect(heading).toHaveCount(0);
  await showRecent(page);
  await page.locator(".post-behind").getByRole("link", { name: "블로그 보기" }).click();
  const list = page.locator(".post-behind").getByRole("article");
  await expect(list.first()).toBeVisible();
  // 끝까지 내리면 두 번째 쪽을 부른다.
  await expect(async () => {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(list).toHaveCount(15, { timeout: 1000 });
  }).toPass();
  expectNoSecrets("블로그", await page.content());

  const got = await check();
  // 검사한 것에 정말 글이 다 든 Next의 자료와 다음 쪽이 들어 있었는지. 미리 받는 작은 자료만으로는 모자란다.
  const opened = got.filter((body) => body.rsc && body.url.pathname === `/post/${id}`);
  expect(opened.some(({ text }) => text.includes(CAPTION))).toBe(true);
  expect(got.some((body) => body.url.pathname === "/api/posts" && body.url.searchParams.has("cursor"))).toBe(true);
});
