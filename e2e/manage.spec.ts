import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Locator, type Page, type Request, type Route } from "@playwright/test";
import { openDb } from "../src/server/db";
import { login, mockBrowserServices, resetData, writer } from "./helpers";

let pageErrors: Error[];
test.beforeEach(async ({ page }) => {
  await mockBrowserServices(page);
  resetData();
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error));
});
test.afterEach(() => expect(pageErrors).toEqual([]));
test.afterAll(() => resetData());

// ---------- 화면 ----------

/** 글이 열려도 뒤에 남는 화면. 목록, 지도, 관리가 여기에 있다. */
const behind = (page: Page) => page.locator(".post-behind");
const rows = (page: Page) => behind(page).getByRole("list", { name: "게시판 목록" }).getByRole("listitem");
const row = (page: Page, name: string) => behind(page).getByRole("listitem", { name, exact: true });
const nameField = (scope: Locator) => scope.getByRole("textbox", { name: "게시판 이름" });
const pinSwitch = (scope: Locator) => scope.getByRole("switch", { name: "지도에 핀 표시" });
const button = (page: Page, name: string) => behind(page).getByRole("button", { name, exact: true });
const addForm = (page: Page) => behind(page).getByRole("form", { name: "게시판 만들기" });
const newName = (page: Page) => addForm(page).getByRole("textbox", { name: "새 게시판 이름" });
const intro = (page: Page) => behind(page).getByRole("textbox", { name: "소개 글" });
const saveState = (page: Page) => behind(page).locator(".manage-state");
const alerts = (page: Page) => behind(page).getByRole("alert");
const dialog = (page: Page) => page.getByRole("dialog");
const link = (page: Page, name: string) => behind(page).getByRole("link", { name, exact: true });
const tabs = (page: Page) => behind(page).getByRole("navigation", { name: "게시판" }).getByRole("link");
const pins = (page: Page) => page.locator(".map-pin");

/** 화면에 보이는 게시판 이름을 위에서부터 */
const names = (page: Page) => rows(page).locator("input[type=text]").evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
const expectNames = (page: Page, expected: string[]) => expect.poll(() => names(page)).toEqual(expected);
const expectSaved = (page: Page) => expect(saveState(page)).toHaveText("저장했어요");

// ---------- 서버에 있는 것 ----------

function sql<T>(statement: string, ...params: (string | number)[]): T[] {
  const database = openDb(resolve(fileURLToPath(new URL("../.e2e-data", import.meta.url)), "ols.db"));
  try {
    return database.prepare(statement).all(...params) as T[];
  } finally {
    database.close();
  }
}

const serverNames = () => sql<{ name: string }>("SELECT name FROM boards ORDER BY position").map((board) => board.name);
const serverPins = () => sql<{ show_pins: number }>("SELECT show_pins FROM boards ORDER BY position").map((board) => board.show_pins);
const boardId = (name: string) => sql<{ id: string }>("SELECT id FROM boards WHERE name = ?", name)[0]!.id;

async function origin(page: Page) {
  return new URL((await page.request.get("/api/health")).url()).origin;
}

/** 다른 사람이 만든 것처럼, 화면을 거치지 않고 만든다. */
async function addBoard(page: Page, name: string) {
  const res = await page.request.post("/api/boards", { data: { name, showPins: false }, headers: { origin: await origin(page) } });
  expect(res.status()).toBe(201);
}

async function open(page: Page, ...boards: string[]) {
  await login(page);
  for (const name of boards) await addBoard(page, name);
  await page.goto("/manage");
  await expect(rows(page)).toHaveCount(2 + boards.length);
  await expect(button(page, "만들기")).toBeEnabled();
}

/** 게시판을 바꾸거나 소개 글을 저장하는 요청 */
const isWrite = (url: URL) => /^\/api\/(boards(\/[^/]+)?|settings)$/.test(url.pathname);

function writes(page: Page) {
  const sent: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (isWrite(url)) sent.push(`${request.method()} ${url.pathname} ${request.postData() ?? ""}`);
  });
  return sent;
}

/** 서버에 있는 것을 다시 읽는 요청 (서버 액션) */
const isRead = (request: Request) => request.method() === "POST" && new URL(request.url()).pathname === "/manage" && !!request.headers()["next-action"];

/** 다시 읽기를 끊는다. 부른 함수를 다시 부르면 이어진다. */
async function cutReads(page: Page) {
  let cut = true;
  let tried = 0;
  await page.route(
    (url) => url.pathname === "/manage",
    (route) => {
      if (!cut || !isRead(route.request())) return route.fallback();
      tried += 1;
      return route.abort("internetdisconnected");
    },
  );
  return Object.assign(() => void (cut = false), { tried: () => tried });
}

/** 저장 요청을 붙잡아 둔다. 부른 쪽에서 하나씩 보낸다. */
async function holdWrites(page: Page) {
  const held: Route[] = [];
  await page.route(isWrite, (route) => {
    held.push(route);
  });
  return held;
}

// ---------- 게시판 ----------

test("게시판을 만들고(핀 끔), 이름을 바꾸고, 순서를 옮기면 블로그 탭에 그대로", async ({ page }) => {
  await login(page);
  await page.goto("/blog");
  await link(page, "관리").click();
  await expect(behind(page).getByRole("heading", { level: 1, name: "관리" })).toBeVisible();
  await expect(page).toHaveTitle("OLS · 관리");
  await expectNames(page, ["데이트", "일상"]);

  await newName(page).fill("여행");
  await expect(pinSwitch(addForm(page))).not.toBeChecked();
  await button(page, "만들기").click();
  await expectSaved(page);
  await expectNames(page, ["데이트", "일상", "여행"]);
  await expect(newName(page)).toHaveValue("");
  await expect(pinSwitch(row(page, "여행"))).not.toBeChecked();
  expect(serverPins()).toEqual([1, 0, 0]);
  const slug = sql<{ slug: string }>("SELECT slug FROM boards WHERE name = '여행'")[0]!.slug;

  await nameField(row(page, "여행")).fill("  나들이 ");
  await nameField(row(page, "여행")).press("Enter");
  await expectSaved(page);
  await expectNames(page, ["데이트", "일상", "나들이"]);
  // 이름을 바꿔도 게시판의 주소는 그대로다.
  expect(sql<{ slug: string }>("SELECT slug FROM boards WHERE name = '나들이'")[0]!.slug).toBe(slug);

  // 칸을 벗어나도 저장한다.
  await nameField(row(page, "일상")).fill("하루");
  await newName(page).click();
  await expectSaved(page);
  await expectNames(page, ["데이트", "하루", "나들이"]);

  await button(page, "나들이 위로").click();
  await expectSaved(page);
  await expectNames(page, ["데이트", "나들이", "하루"]);
  expect(serverNames()).toEqual(["데이트", "나들이", "하루"]);

  await link(page, "블로그").click();
  await expect(tabs(page)).toHaveText(["전체", "데이트", "나들이", "하루"]);

  // 다시 바꾸고 링크로 돌아가도 옛 탭이 남지 않는다.
  await link(page, "관리").click();
  await button(page, "데이트 아래로").click();
  await expectSaved(page);
  await link(page, "블로그").click();
  await expect(tabs(page)).toHaveText(["전체", "나들이", "데이트", "하루"]);
});

test("핀을 끄면 지도에서 빠지고, 다시 켜면 장소 있는 글만 돌아온다", async ({ page }) => {
  const { savePost, dailyBoard } = await writer(page);
  await savePost({ title: "성수 글", date: "2026-12-20", place: { name: "성수", lat: 37.5447, lng: 127.0586 } });
  await savePost({ boardId: dailyBoard, title: "부산 글", date: "2026-01-17", place: { name: "해운대", lat: 35.1587, lng: 129.1604 } });
  await savePost({ boardId: dailyBoard, title: "장소 없는 글", place: null });
  const busan = behind(page).getByRole("button", { name: "부산 글, 2026.01.17", exact: true });

  await page.goto("/blog");
  await link(page, "지도로").click();
  await expect(pins(page)).toHaveCount(1);
  await page.goto("/blog");
  await link(page, "관리").click();
  await expect(behind(page).getByText("켜면 이 게시판의 글이 지도에 핀으로 보여요. 장소가 없는 글은 보이지 않아요.")).toBeVisible();

  await pinSwitch(row(page, "일상")).click();
  await expectSaved(page);
  await expect(pinSwitch(row(page, "일상"))).toBeChecked();
  await link(page, "지도").click();
  await expect(pins(page)).toHaveCount(2);
  await expect(busan).toBeAttached();

  await page.goto("/blog");
  await link(page, "관리").click();
  await pinSwitch(row(page, "일상")).click();
  await expectSaved(page);
  await link(page, "지도").click();
  await expect(page.locator(".maplibregl-canvas")).toBeVisible();
  await expect(pins(page)).toHaveCount(1);
  await expect(busan).toHaveCount(0);
});

test("지도로 돌아가는 링크만 눌러도 핀이 새로 그려진다", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost({ title: "성수 글" });
  await page.goto("/blog");
  await link(page, "지도로").click();
  await expect(pins(page)).toHaveCount(1);
  await page.goBack();
  await link(page, "관리").click();
  await pinSwitch(row(page, "데이트")).click();
  await expectSaved(page);
  await link(page, "지도").click();
  await expect(page.locator(".maplibregl-canvas")).toBeVisible();
  await expect(pins(page)).toHaveCount(0);
});

test("글이 있는 게시판은 '글 3개가 있어서 지울 수 없어요'", async ({ page }) => {
  const { savePost } = await writer(page);
  for (const title of ["하나", "둘", "셋"]) await savePost({ title });
  await open(page);
  const sent = writes(page);
  await button(page, "데이트 삭제").click();
  await expect(row(page, "데이트").getByRole("alert")).toHaveText("글 3개가 있어서 지울 수 없어요");
  await expect(dialog(page)).toHaveCount(0);
  expect(sent).toEqual([]);
});

test("빈 게시판은 한 번 묻고 지운다", async ({ page }) => {
  await open(page, "여행");
  const sent = writes(page);
  await button(page, "여행 삭제").click();
  await expect(dialog(page)).toContainText("'여행' 게시판을 지울까요?");
  await dialog(page).getByRole("button", { name: "취소" }).click();
  await expect(dialog(page)).toHaveCount(0);
  expect(sent).toEqual([]);

  await button(page, "여행 삭제").click();
  await dialog(page).getByRole("button", { name: "삭제" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expectSaved(page);
  await expectNames(page, ["데이트", "일상"]);
  expect(serverNames()).toEqual(["데이트", "일상"]);
  expect(sent).toHaveLength(1);
});

test("마지막 게시판은 지울 수 없다", async ({ page }) => {
  await login(page);
  sql("DELETE FROM boards WHERE name = '일상'");
  await page.goto("/manage");
  await button(page, "데이트 삭제").click();
  await dialog(page).getByRole("button", { name: "삭제" }).click();
  await expect(row(page, "데이트").getByRole("alert")).toHaveText("게시판은 하나 이상 있어야 해요");
  await expectNames(page, ["데이트"]);
});

test("그 사이에 글이 생긴 게시판은 지우지 않고, 다음에는 글 수를 알려 준다", async ({ page }) => {
  const { savePost, dailyBoard } = await writer(page);
  await open(page);
  await button(page, "일상 삭제").click();
  await savePost({ boardId: dailyBoard, place: null });
  // 거절당한 뒤에는 화면을 다시 받아서 글 수를 새로 안다.
  const refreshed = page.waitForResponse((res) => isRead(res.request()));
  await dialog(page).getByRole("button", { name: "삭제" }).click();
  await expect(row(page, "일상").getByRole("alert")).toHaveText("글이 있는 게시판은 지울 수 없어요");
  await expect(dialog(page)).toHaveCount(0);
  await expectNames(page, ["데이트", "일상"]);
  await refreshed;
  await expect(async () => {
    // 새 글 수가 아직 그려지지 않았으면 묻는 창이 뜬다.
    if (await dialog(page).isVisible()) await dialog(page).getByRole("button", { name: "취소" }).click();
    await button(page, "일상 삭제").click();
    await expect(row(page, "일상").getByRole("alert")).toHaveText("글 1개가 있어서 지울 수 없어요", { timeout: 500 });
  }).toPass();
});

test("같은 이름은 안 된다", async ({ page }) => {
  await open(page);
  await newName(page).fill("일상");
  await button(page, "만들기").click();
  await expect(addForm(page).getByRole("alert")).toHaveText("같은 이름의 게시판이 있어요");
  await expect(newName(page)).toHaveValue("일상");
  await expectNames(page, ["데이트", "일상"]);

  await nameField(row(page, "일상")).fill("데이트");
  await nameField(row(page, "일상")).press("Enter");
  await expect(row(page, "일상").getByRole("alert")).toHaveText("같은 이름의 게시판이 있어요");
  await expectNames(page, ["데이트", "일상"]);

  // 빈 이름도 서버의 말을 보여 주고 되돌린다.
  await nameField(row(page, "일상")).fill("   ");
  await nameField(row(page, "일상")).press("Enter");
  await expect(row(page, "일상").getByRole("alert")).toHaveText("게시판 이름은 1자에서 20자까지 적어 주세요");
  await expectNames(page, ["데이트", "일상"]);
});

test("Escape는 옛 이름을 돌려놓고, 바뀌지 않은 이름은 보내지 않는다", async ({ page }) => {
  await open(page);
  const sent = writes(page);
  const field = nameField(row(page, "일상"));
  await field.fill("하루");
  await field.press("Escape");
  await expect(field).toHaveValue("일상");
  await field.blur();
  await field.fill(" 일상 ");
  await field.press("Enter");
  await expect(field).toHaveValue("일상");
  await field.blur();
  expect(sent).toEqual([]);
});

test("이름의 HTML 글자는 글자 그대로 보인다", async ({ page }) => {
  const name = `<b>&"'</b>`;
  await open(page);
  await newName(page).fill(name);
  await button(page, "만들기").click();
  await expectSaved(page);
  await expect(nameField(row(page, name))).toHaveValue(name);
  await button(page, `${name} 삭제`).click();
  await expect(dialog(page)).toContainText(name);
  await dialog(page).getByRole("button", { name: "취소" }).click();
  await link(page, "블로그").click();
  await expect(tabs(page).last()).toHaveText(name);
  expect(await behind(page).locator("nav b").count()).toBe(0);
});

// ---------- 순서 ----------

test("↑↓를 누르면 옮긴 게시판의 같은 단추에 초점이 남는다", async ({ page }) => {
  await open(page, "여행");
  const sent = writes(page);
  const up = button(page, "여행 위로");
  await up.press("Enter");
  await expectNames(page, ["데이트", "여행", "일상"]);
  await expect(up).toBeFocused();
  await up.press("Enter");
  await expectNames(page, ["여행", "데이트", "일상"]);
  await expect(up).toBeFocused();
  await expect(up).toHaveAttribute("aria-disabled", "true");
  await up.press("Enter");

  const down = button(page, "여행 아래로");
  await down.click();
  await expectNames(page, ["데이트", "여행", "일상"]);
  await expect(down).toBeFocused();
  await down.click();
  await expect(down).toBeFocused();
  await expectSaved(page);
  await expectNames(page, ["데이트", "일상", "여행"]);
  expect(serverNames()).toEqual(["데이트", "일상", "여행"]);
  // 끝에서 누른 것은 보내지 않는다.
  expect(sent).toHaveLength(4);
});

/**
 * 끌기를 시작한 바로 뒤에 누른 화살표는 놓칠 수 있다. 키를 듣기 시작하고(setTimeout) 자리를 잰 것이
 * 그려질 때까지 기다린다. 알림 글은 그보다 먼저 나올 수 있다.
 */
const listening = (page: Page) =>
  page.evaluate(() => new Promise((done) => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done))))));

test("손잡이를 키보드로 옮기고, 한국어로 알려 준다", async ({ page }) => {
  await open(page, "여행");
  const handle = button(page, "여행 순서 옮기기");
  const announced = page.locator("[id^=DndLiveRegion]");
  await expect(handle).toHaveAccessibleDescription(/스페이스나 엔터/);

  await handle.focus();
  await page.keyboard.press("Space");
  await expect(announced).toHaveText(/여행 게시판(을 들었|, 3개 중 3번째)/);
  await listening(page);
  await page.keyboard.press("ArrowUp");
  await expect(announced).toHaveText("여행 게시판, 3개 중 2번째 자리예요.");
  await page.keyboard.press("ArrowUp");
  await expect(announced).toHaveText("여행 게시판, 3개 중 1번째 자리예요.");
  await page.keyboard.press("Space");
  await expect(announced).toHaveText("여행 게시판을 3개 중 1번째 자리에 놓았어요.");
  await expectSaved(page);
  await expectNames(page, ["여행", "데이트", "일상"]);
  await expect(handle).toBeFocused();
  expect(serverNames()).toEqual(["여행", "데이트", "일상"]);

  await page.keyboard.press("Space");
  await expect(announced).toHaveText("여행 게시판, 3개 중 1번째 자리예요.");
  await listening(page);
  await page.keyboard.press("ArrowDown");
  await expect(announced).toHaveText("여행 게시판, 3개 중 2번째 자리예요.");
  await page.keyboard.press("Escape");
  await expect(announced).toHaveText("옮기기를 그만뒀어요. 원래 자리로 돌아가요.");
  await expectNames(page, ["여행", "데이트", "일상"]);
});

const middle = async (target: Locator) => {
  const box = (await target.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

test("마우스로 손잡이를 끌어 옮긴다", async ({ page }, info) => {
  test.skip(info.project.name !== "pc", "pc만");
  await open(page, "여행");
  const from = await middle(button(page, "여행 순서 옮기기"));
  const to = await middle(button(page, "데이트 순서 옮기기"));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, to.y - 4, { steps: 12 });
  await expect(page.locator("[id^=DndLiveRegion]")).toHaveText("여행 게시판, 3개 중 1번째 자리예요.");
  await page.mouse.up();
  await expectSaved(page);
  await expectNames(page, ["여행", "데이트", "일상"]);
  expect(serverNames()).toEqual(["여행", "데이트", "일상"]);
});

test("손가락은 손잡이로만 끌고, 다른 곳을 밀면 화면이 움직인다", async ({ browser, baseURL }, info) => {
  // WebKit에는 손가락을 끄는 방법이 없어서 폰 크기의 Chromium으로 한다.
  test.skip(info.project.name !== "pc", "Chromium으로만");
  const context = await browser.newContext({ baseURL, viewport: { width: 360, height: 500 }, hasTouch: true, isMobile: true, locale: "ko-KR" });
  try {
    const page = await context.newPage();
    page.on("pageerror", (error) => pageErrors.push(error));
    await open(page, "여행");
    const touch = await context.newCDPSession(page);
    const swipe = async (from: { x: number; y: number }, toY: number) => {
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
      for (let step = 1; step <= 12; step++) {
        const y = from.y + ((toY - from.y) * step) / 12;
        await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from.x, y }] });
      }
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };

    const sent = writes(page);
    const name = await middle(nameField(row(page, "일상")));
    await swipe(name, name.y - 150);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(50);
    expect(sent).toEqual([]);
    // 손을 뗀 뒤에도 화면이 미끄러지므로 멎은 다음에 위로 올린다.
    let last = -1;
    await expect
      .poll(async () => {
        const now = await page.evaluate(() => window.scrollY);
        const still = now === last;
        last = now;
        return still;
      }, { intervals: [200] })
      .toBe(true);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);

    const from = await middle(button(page, "데이트 순서 옮기기"));
    const to = await middle(button(page, "일상 순서 옮기기"));
    await swipe(from, to.y + 4);
    await expectSaved(page);
    await expectNames(page, ["일상", "데이트", "여행"]);
    expect(serverNames()).toEqual(["일상", "데이트", "여행"]);
  } finally {
    await context.close();
  }
});

test("끝에서 누른 ↑가 나중에 초점을 빼앗지 않는다", async ({ page }) => {
  await open(page);
  await button(page, "데이트 위로").press("Enter");
  await newName(page).focus();
  await page.keyboard.type("travel");
  await expect(newName(page)).toHaveValue("travel");
  await expect(newName(page)).toBeFocused();
});

test("지우기를 그만두거나 거절당하면 초점이 삭제 단추로, 지우면 게시판 제목으로 간다", async ({ page }) => {
  const { savePost, dailyBoard } = await writer(page);
  await open(page, "여행");
  // 닫힌 창은 조금 뒤에 사라진다. 그 전에 다른 "삭제"를 누르면 새 창이 뜨지 않아서, 사라지기를 기다린다.
  const confirm = page.locator(".manage-confirm");
  await button(page, "여행 삭제").press("Enter");
  await page.keyboard.press("Escape");
  await expect(confirm).toHaveCount(0);
  await expect(button(page, "여행 삭제")).toBeFocused();

  await button(page, "일상 삭제").press("Enter");
  await savePost({ boardId: dailyBoard, place: null });
  await dialog(page).getByRole("button", { name: "삭제" }).press("Enter");
  await expect(confirm).toHaveCount(0);
  await expect(button(page, "일상 삭제")).toBeFocused();

  await button(page, "여행 삭제").press("Enter");
  await dialog(page).getByRole("button", { name: "삭제" }).press("Enter");
  await expectNames(page, ["데이트", "일상"]);
  await expect(behind(page).getByRole("heading", { name: "게시판", exact: true })).toBeFocused();
});

// ---------- 저장 ----------

test("잇달아 바꾸면 하나씩 차례대로 보낸다", async ({ page }) => {
  await open(page, "여행");
  const sent = writes(page);
  const held = await holdWrites(page);

  await button(page, "여행 위로").click();
  await button(page, "여행 위로").click();
  await pinSwitch(row(page, "여행")).click();
  await nameField(row(page, "여행")).fill("나들이");
  await nameField(row(page, "여행")).press("Enter");

  // 아직 아무것도 저장되지 않았지만 화면은 바꾼 대로다.
  await expectNames(page, ["나들이", "데이트", "일상"]);
  await expect(pinSwitch(row(page, "나들이"))).toBeChecked();
  await expect(saveState(page)).toHaveText("저장하는 중…");

  for (let n = 0; n < 4; n++) {
    await expect.poll(() => held.length).toBe(n + 1);
    expect(sent).toHaveLength(n + 1);
    await held[n]!.continue();
  }
  await expectSaved(page);
  expect(serverNames()).toEqual(["나들이", "데이트", "일상"]);
  expect(serverPins()).toEqual([1, 1, 0]);
  await expectNames(page, ["나들이", "데이트", "일상"]);
});

test("저장하지 못하면 서버에 있는 대로 돌리고 서버의 말을 보여준다", async ({ page }) => {
  await open(page);
  await page.route(isWrite, (route) => route.fulfill({ status: 500, json: { error: "문제가 생겼어요. 잠시 뒤에 다시 해 주세요." } }));
  await pinSwitch(row(page, "일상")).click();
  await expect(row(page, "일상").getByRole("alert")).toHaveText("문제가 생겼어요. 잠시 뒤에 다시 해 주세요.");
  await expect(pinSwitch(row(page, "일상"))).not.toBeChecked();
  await button(page, "일상 위로").click();
  await expect(row(page, "일상").getByRole("alert")).toHaveText("문제가 생겼어요. 잠시 뒤에 다시 해 주세요.");
  await expectNames(page, ["데이트", "일상"]);
  await expect(saveState(page)).toHaveText("");

  // 다시 해서 되면 알림이 사라진다.
  await page.unroute(isWrite);
  await button(page, "일상 위로").click();
  await expectSaved(page);
  await expect(alerts(page).filter({ hasText: /./ })).toHaveCount(0);
});

test("연결이 끊기면 되돌리고, 적은 글은 남긴다", async ({ page }) => {
  await open(page);
  await page.route(isWrite, (route) => route.abort("internetdisconnected"));
  const lost = "연결이 끊겨서 저장하지 못했어요. 잠시 뒤에 다시 해 주세요.";

  await nameField(row(page, "일상")).fill("하루");
  await nameField(row(page, "일상")).press("Enter");
  await expect(row(page, "일상").getByRole("alert")).toHaveText(lost);
  await expect(nameField(row(page, "일상"))).toHaveValue("일상");

  await newName(page).fill("여행");
  await button(page, "만들기").click();
  await expect(addForm(page).getByRole("alert")).toHaveText(lost);
  await expect(newName(page)).toHaveValue("여행");

  await intro(page).fill("다시 적은 소개");
  await button(page, "저장").click();
  await expect(behind(page).locator(".manage-intro").getByRole("alert")).toHaveText(lost);
  await expect(intro(page)).toHaveValue("다시 적은 소개");

  // 연결이 돌아오면 그대로 다시 저장할 수 있다.
  await page.unroute(isWrite);
  await button(page, "저장").click();
  await expectSaved(page);
  await button(page, "만들기").click();
  await expectSaved(page);
  await expectNames(page, ["데이트", "일상", "여행"]);
});

test("로그인이 풀리면 그렇다고 말하고 로그인 링크를 준다", async ({ page }) => {
  await open(page);
  await page.context().clearCookies();
  await pinSwitch(row(page, "일상")).click();
  const alert = row(page, "일상").getByRole("alert");
  await expect(alert).toContainText("로그인이 풀렸어요");
  await expect(alert.getByRole("link", { name: "다시 로그인" })).toHaveAttribute("href", "/login?next=/manage");
  await expect(pinSwitch(row(page, "일상"))).not.toBeChecked();
  await expect(page).toHaveURL(/\/manage$/);
  await alert.getByRole("link", { name: "다시 로그인" }).click();
  await expect(page.getByRole("heading", { name: "로그인" })).toBeVisible();
});

test("다른 곳에서 지운 게시판은 알리고 뺀다", async ({ page }) => {
  await open(page, "여행");
  sql("DELETE FROM boards WHERE name = '여행'");
  await pinSwitch(row(page, "여행")).click();
  await expect(behind(page).locator(".manage-gone")).toHaveText("'여행' 게시판은 다른 곳에서 지워져서 목록에서 뺐어요.");
  await expectNames(page, ["데이트", "일상"]);
});

test("지워진 게시판을 잇달아 바꿔도 알림이 남는다", async ({ page }) => {
  await open(page, "여행");
  const held = await holdWrites(page);
  sql("DELETE FROM boards WHERE name = '여행'");
  await pinSwitch(row(page, "여행")).click();
  await pinSwitch(row(page, "여행")).click();
  for (let n = 0; n < 2; n++) {
    await expect.poll(() => held.length).toBe(n + 1);
    const answered = page.waitForResponse((res) => isWrite(new URL(res.url())));
    await held[n]!.continue();
    await answered;
  }
  await expect(saveState(page)).toHaveText("");
  await expect(behind(page).locator(".manage-gone")).toHaveText("'여행' 게시판은 다른 곳에서 지워져서 목록에서 뺐어요.");
});

test("순서를 저장할 때 서버가 준 목록을 보여준다", async ({ page }) => {
  await open(page, "여행");
  sql("DELETE FROM boards WHERE name = '여행'");
  sql("UPDATE boards SET name = '하루' WHERE name = '일상'");
  await button(page, "데이트 아래로").click();
  await expectNames(page, ["하루", "데이트"]);
  await expect(behind(page).locator(".manage-gone")).toHaveText("'여행' 게시판은 다른 곳에서 지워져서 목록에서 뺐어요.");
});

test("저장한 뒤에는 다른 사람이 바꾼 것도 보이고, 그 위에서 옮긴다", async ({ page }) => {
  await open(page, "맛집");
  await addBoard(page, "여행");
  const order = ["여행", "맛집", "데이트", "일상"].map(boardId);
  await page.request.put("/api/boards", { data: { order }, headers: { origin: await origin(page) } });
  sql("UPDATE boards SET name = '하루' WHERE name = '일상'");
  await pinSwitch(row(page, "맛집")).click();
  await expectNames(page, ["여행", "맛집", "데이트", "하루"]);
  await button(page, "하루 위로").click();
  await expectSaved(page);
  expect(serverNames()).toEqual(["여행", "맛집", "하루", "데이트"]);
});

test("저장하는 동안 나갔다가 돌아와도, 저장이 끝나면 그대로 보인다", async ({ page }) => {
  await open(page);
  const held = await holdWrites(page);
  await pinSwitch(row(page, "일상")).click();
  await button(page, "일상 위로").click();
  await link(page, "블로그").click();
  await button(page, "기다리지 않고 나가기").click();
  await expect(page).toHaveURL(/\/blog$/);
  await link(page, "관리").click();
  await expect(button(page, "만들기")).toBeEnabled();
  for (let n = 0; n < 2; n++) {
    await expect.poll(() => held.length).toBe(n + 1);
    await held[n]!.continue();
  }
  await expectNames(page, ["일상", "데이트"]);
  await expect(pinSwitch(row(page, "일상"))).toBeChecked();
});

// ---------- 답을 받지 못했을 때 ----------

test("잘린 성공 답을 받아도 뒤의 바꿈을 보내고, 서버에 있는 것을 보여준다", async ({ page }) => {
  await open(page, "여행");
  const sent = writes(page);
  let first = true;
  // 잘린 답이 오면 줄의 순서가 잠깐 옛것으로 돌아간다. 누르는 사이에 오면 빗나가므로, 다 누른 뒤에 준다.
  let answer = () => {};
  const pressed = new Promise<void>((resolve) => (answer = resolve));
  await page.route(isWrite, async (route) => {
    if (!first) return route.continue();
    first = false;
    await route.fetch();
    await pressed;
    return route.fulfill({ status: 200, contentType: "application/json", body: '{"boa' });
  });
  await button(page, "여행 위로").click();
  await pinSwitch(row(page, "일상")).click();
  await nameField(row(page, "데이트")).fill("둘이서");
  await nameField(row(page, "데이트")).press("Enter");
  answer();
  await expect.poll(serverNames).toEqual(["둘이서", "여행", "일상"]);
  await expectSaved(page);
  await expectNames(page, ["둘이서", "여행", "일상"]);
  expect(sent).toHaveLength(3);
  await expect(alerts(page).filter({ hasText: /./ })).toHaveCount(0);
});

test("이름 바꾸기의 답이 잘려도 줄이 비지 않는다", async ({ page }) => {
  await open(page);
  await page.route(isWrite, (route) => route.fulfill({ status: 200, contentType: "application/json", body: '{"id' }));
  await pinSwitch(row(page, "일상")).click();
  await expect(row(page, "일상").getByRole("alert")).toHaveText("연결이 끊겨서 저장하지 못했어요. 잠시 뒤에 다시 해 주세요.");
  await expectNames(page, ["데이트", "일상"]);
  await expect(saveState(page)).toHaveText("");
});

test("서버는 했는데 답을 잃으면, 서버에 있는 대로 보여주고 저장했다고 한다", async ({ page }) => {
  await open(page);
  await page.route(isWrite, async (route) => {
    await route.fetch();
    await route.abort("connectionreset");
  });
  await pinSwitch(row(page, "일상")).click();
  await expectSaved(page);
  await expect(pinSwitch(row(page, "일상"))).toBeChecked();
  await nameField(row(page, "일상")).fill("하루");
  await nameField(row(page, "일상")).press("Enter");
  await expectSaved(page);
  await expectNames(page, ["데이트", "하루"]);
  await newName(page).fill("여행");
  await button(page, "만들기").click();
  await expectSaved(page);
  await expectNames(page, ["데이트", "하루", "여행"]);
  await expect(newName(page)).toHaveValue("");
  await expect(alerts(page).filter({ hasText: /./ })).toHaveCount(0);
});

test("서버에 닿지 않는 동안에는 저장됐는지 모른다고 하고, 닿으면 보여준다", async ({ page }) => {
  await open(page);
  const restore = await cutReads(page);
  await page.route(isWrite, async (route) => {
    await route.fetch();
    await route.abort("connectionreset");
  });
  await nameField(row(page, "일상")).fill("하루");
  await nameField(row(page, "일상")).press("Enter");
  await expect(alerts(page).filter({ hasText: "저장됐는지 알 수 없어요" })).toBeVisible();
  await expect(saveState(page)).toHaveText("");
  await expect.poll(restore.tried).toBeGreaterThan(0);
  restore();
  await expectNames(page, ["데이트", "하루"]);
  await expectSaved(page);
  await expect(alerts(page).filter({ hasText: /./ })).toHaveCount(0);
});

test("저장한 뒤의 다시 읽기가 실패해도 화면을 새로 열지 않아서 적던 소개 글이 남는다", async ({ page }) => {
  await open(page);
  await intro(page).fill("적고 있는 글");
  const restore = await cutReads(page);
  await page.route(
    (url) => url.pathname === "/manage",
    (route) => (route.request().headers()["rsc"] === "1" && !isRead(route.request()) ? route.abort("internetdisconnected") : route.fallback()),
  );
  await pinSwitch(row(page, "일상")).click();
  await expectSaved(page);
  await expect.poll(restore.tried).toBeGreaterThan(1);
  await expect(intro(page)).toHaveValue("적고 있는 글");
});

// ---------- 나가기 ----------

test("저장하는 동안 새로 고치면 브라우저가 묻는다", async ({ page }) => {
  await open(page);
  const held = await holdWrites(page);
  const asked: string[] = [];
  page.on("dialog", (box) => {
    asked.push(box.type());
    void box.dismiss();
  });
  await pinSwitch(row(page, "일상")).click();
  await expect.poll(() => held.length).toBe(1);
  await page.evaluate(() => void setTimeout(() => location.reload()));
  await expect.poll(() => asked).toEqual(["beforeunload"]);
  await held[0]!.continue();
  await expectSaved(page);
  // 저장이 끝나면 묻지 않는다.
  await page.reload();
  await expect(button(page, "만들기")).toBeEnabled();
  expect(asked).toHaveLength(1);
});

test("링크를 누르면 저장이 끝난 뒤에 옮겨 간다", async ({ page }) => {
  await open(page);
  const held = await holdWrites(page);
  await nameField(row(page, "일상")).fill("하루");
  await link(page, "블로그").click();
  await expect(behind(page).locator(".manage-leaving")).toContainText("저장이 끝나면 옮겨 갈게요");
  await expect(page).toHaveURL(/\/manage$/);
  await expect.poll(() => held.length).toBe(1);
  await held[0]!.continue();
  await expect(page).toHaveURL(/\/blog$/);
  await expect(tabs(page)).toHaveText(["전체", "데이트", "하루"]);
});

test("저장이 거절되면 링크를 눌러도 남아서 알리고, 그 칸에 초점을 준다", async ({ page }) => {
  await open(page);
  await nameField(row(page, "일상")).fill("데이트");
  await link(page, "지도").click();
  await expect(row(page, "일상").getByRole("alert")).toHaveText("같은 이름의 게시판이 있어요");
  await expect(nameField(row(page, "일상"))).toBeFocused();
  await expect(page).toHaveURL(/\/manage$/);
  await expect(behind(page).locator(".manage-leaving")).toBeHidden();
  // 알림을 보고 다시 누르면 나간다.
  await link(page, "블로그").click();
  await expect(page).toHaveURL(/\/blog$/);
});

// ---------- 알림 ----------

test("기다리는 동안 고친 이름이 저장되면 앞의 알림은 사라진다", async ({ page }) => {
  await open(page);
  const held = await holdWrites(page);
  await nameField(row(page, "일상")).fill("데이트");
  await nameField(row(page, "일상")).press("Enter");
  await expect.poll(() => held.length).toBe(1);
  const field = behind(page).locator(".manage-name").nth(1);
  await field.fill("하루");
  await field.press("Enter");
  await held[0]!.continue();
  await expect.poll(() => held.length).toBe(2);
  await held[1]!.continue();
  await expect.poll(serverNames).toEqual(["데이트", "하루"]);
  await expect(alerts(page).filter({ hasText: /./ })).toHaveCount(0);
});

test("앞의 순서 바꾸기가 실패해도 뒤의 것이 되면 알림은 사라지고, 저장했다고 하지는 않는다", async ({ page }) => {
  await open(page, "여행");
  const held = await holdWrites(page);
  await button(page, "여행 위로").click();
  await button(page, "여행 위로").click();
  await expect.poll(() => held.length).toBe(1);
  await held[0]!.fulfill({ status: 409, json: { error: "안 돼요" } });
  await expect.poll(() => held.length).toBe(2);
  const answered = page.waitForResponse((res) => isWrite(new URL(res.url())));
  await held[1]!.continue();
  await answered;
  await expectNames(page, ["여행", "데이트", "일상"]);
  await expect(alerts(page).filter({ hasText: /./ })).toHaveCount(0);
  await expect(saveState(page)).toHaveText("");
});

test("이름 칸을 벗어나며 다른 단추를 눌러도, 알림 줄이 먼저 사라지지 않아서 눌린다", async ({ page }) => {
  await open(page, "여행");
  await nameField(row(page, "데이트")).fill("일상");
  await nameField(row(page, "데이트")).press("Enter");
  await expect(row(page, "데이트").getByRole("alert")).toHaveText("같은 이름의 게시판이 있어요");
  await nameField(row(page, "데이트")).fill("둘이서");
  const target = button(page, "여행 위로");
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.85);
  const answered = page.waitForResponse((res) => isWrite(new URL(res.url())));
  await page.mouse.down();
  // 누르고 있는 사이에 답이 와도 알림 줄은 그대로다.
  await answered;
  await listening(page);
  expect((await target.boundingBox())!.y).toBe(box.y);
  await page.mouse.up();
  await expectNames(page, ["둘이서", "여행", "일상"]);
  await expect(alerts(page).filter({ hasText: /./ })).toHaveCount(0);
});

test("지울지 물을 때는 저장된 이름으로 묻는다", async ({ page }) => {
  await open(page, "여행");
  const held = await holdWrites(page);
  await nameField(row(page, "여행")).fill("데이트");
  await nameField(row(page, "여행")).press("Enter");
  await behind(page).getByRole("button", { name: "데이트 삭제" }).last().click();
  await expect(dialog(page)).toContainText("'여행' 게시판을 지울까요?");
  await dialog(page).getByRole("button", { name: "취소" }).click();
  await expect.poll(() => held.length).toBe(1);
  await held[0]!.continue();
});

test("만드는 동안 켠 다음 게시판의 스위치는 그대로 둔다", async ({ page }) => {
  await open(page);
  const held = await holdWrites(page);
  await newName(page).fill("여행");
  await button(page, "만들기").click();
  await newName(page).fill("맛집");
  await pinSwitch(addForm(page)).click();
  await expect.poll(() => held.length).toBe(1);
  await held[0]!.continue();
  await expectSaved(page);
  await expect(newName(page)).toHaveValue("맛집");
  await expect(pinSwitch(addForm(page))).toBeChecked();
});

// ---------- 누르는 동안 온 답 ----------

test("링크를 누르고 있는 사이에 거절당하면, 나가지 않고 알린다", async ({ page }) => {
  await open(page);
  await nameField(row(page, "일상")).fill("데이트");
  const box = (await link(page, "블로그").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const answered = page.waitForResponse((res) => isWrite(new URL(res.url())));
  await page.mouse.down();
  await answered;
  await listening(page);
  await page.mouse.up();
  await expect(row(page, "일상").getByRole("alert")).toHaveText("같은 이름의 게시판이 있어요");
  await expect(nameField(row(page, "일상"))).toBeFocused();
  await expect(page).toHaveURL(/\/manage$/);
  // 알림을 본 뒤에 다시 누르면 나간다.
  await link(page, "블로그").click({ delay: 100 });
  await expect(page).toHaveURL(/\/blog$/);
});

test("링크를 천천히 눌러도 거절을 놓치지 않는다", async ({ page }) => {
  await open(page);
  await nameField(row(page, "일상")).fill("데이트");
  await link(page, "지도").click({ delay: 100 });
  await expect(row(page, "일상").getByRole("alert")).toHaveText("같은 이름의 게시판이 있어요");
  await expect(page).toHaveURL(/\/manage$/);
});

test("거절된 것을 다시 저장해서 됐으면, 그사이에 누른 링크는 옮겨 간다", async ({ page }) => {
  await open(page);
  const held = await holdWrites(page);
  const field = behind(page).locator(".manage-name").nth(1);
  await field.fill("데이트");
  await field.press("Enter");
  await field.fill("하루");
  await field.press("Enter");
  await link(page, "블로그").click();
  for (let n = 0; n < 2; n++) {
    await expect.poll(() => held.length).toBe(n + 1);
    await held[n]!.continue();
  }
  await expect(page).toHaveURL(/\/blog$/);
});

test("누름이 끝나지 않아도, 키를 누르거나 창을 떠나면 알림이 보인다", async ({ page }) => {
  await open(page);
  const field = behind(page).locator(".manage-name").nth(1);
  const alert = alerts(page).filter({ hasText: /./ });
  /** 누르기만 하고 떼지 않은 채로 이름을 저장한다. */
  async function renameWhilePressed(name: string) {
    await page.evaluate(() => window.dispatchEvent(new PointerEvent("pointerdown")));
    await field.fill(name);
    const answered = page.waitForResponse((res) => isWrite(new URL(res.url())));
    await field.evaluate((element) => (element as HTMLElement).blur());
    await answered;
    await listening(page);
  }
  await renameWhilePressed("데이트");
  await expect(alert).toHaveCount(0);
  await page.keyboard.press("Shift");
  await expect(alert).toHaveText("같은 이름의 게시판이 있어요");

  await renameWhilePressed("하루");
  await expect(alert).toHaveCount(1);
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(alert).toHaveCount(0);
});

// ---------- 잇달아 바꾼 것 ----------

const twice = {
  "순서": async (page: Page) => {
    await button(page, "여행 위로").click();
    await button(page, "여행 위로").click();
  },
  "이름": async (page: Page) => {
    const field = behind(page).locator(".manage-name").nth(2);
    await field.fill("맛");
    await field.press("Enter");
    await field.fill("맛집");
    await field.press("Enter");
  },
  "스위치": async (page: Page) => {
    await pinSwitch(row(page, "여행")).click();
    await pinSwitch(row(page, "여행")).click();
  },
};

for (const [what, change] of Object.entries(twice))
  test(`${what}를 잇달아 바꾸고 앞의 답만 잃으면, 실패했다고 하지 않는다`, async ({ page }) => {
    await open(page, "여행");
    const held = await holdWrites(page);
    await change(page);
    await expect.poll(() => held.length).toBe(1);
    // 서버는 했지만 답이 잘려서 온다.
    await held[0]!.fetch();
    await held[0]!.fulfill({ status: 200, contentType: "application/json", body: "{" });
    await expect.poll(() => held.length).toBe(2);
    const read = page.waitForResponse((res) => isRead(res.request()));
    await held[1]!.continue();
    await read;
    await listening(page);
    await expectSaved(page);
    await expect(alerts(page).filter({ hasText: /./ })).toHaveCount(0);
  });

test("'글이 있어서' 알림은 그 줄이 저장되거나 글이 없어지면 사라진다", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost();
  await open(page);
  const alert = row(page, "데이트").getByRole("alert");
  await button(page, "데이트 삭제").click();
  await expect(alert).toHaveText("글 1개가 있어서 지울 수 없어요");
  await pinSwitch(row(page, "데이트")).click();
  await expectSaved(page);
  await expect(alert).toHaveCount(0);

  await button(page, "데이트 삭제").click();
  await expect(alert).toBeVisible();
  sql("DELETE FROM posts");
  await pinSwitch(row(page, "일상")).click();
  await expect(alert).toHaveCount(0);
});

// ---------- 답을 잃은 채로 또 바꾼 것 ----------

const LOST = "연결이 끊겨서 저장하지 못했어요. 잠시 뒤에 다시 해 주세요.";
const UNCLEAR = "연결이 끊겨서 저장됐는지 알 수 없어요. 서버에 닿는 대로 확인할게요.";

/** 연결이 돌아온 것처럼 다시 읽게 한다. */
async function reconnect(page: Page, restore: () => void) {
  restore();
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
}

/** 다시 읽기가 끊긴 채로, 여행을 올린 요청은 서버에 닿지 못하고 잃는다. */
async function loseFirstMove(page: Page) {
  await open(page, "여행", "맛집");
  const restore = await cutReads(page);
  await page.route(isWrite, (route) => route.abort("connectionreset"));
  await button(page, "여행 위로").click();
  await expect(row(page, "여행").getByRole("alert")).toHaveText(UNCLEAR);
  await page.unroute(isWrite);
  return restore;
}

for (const [how, answer] of [
  ["잃으면", (route: Route) => route.abort("connectionreset")],
  ["거절당하면", (route: Route) => route.fulfill({ status: 409, json: { error: "안 돼요" } })],
] as const)
  test(`순서를 잃고 다른 줄의 순서도 ${how}, 두 줄 모두 끝에 결과를 알린다`, async ({ page }) => {
    const restore = await loseFirstMove(page);
    await page.route(isWrite, answer);
    await button(page, "맛집 위로").click();
    await expect(row(page, "맛집").getByRole("alert")).toBeVisible();
    await expect(row(page, "여행").getByRole("alert")).toHaveText(UNCLEAR);
    await reconnect(page, restore);
    await expect(row(page, "여행").getByRole("alert")).toHaveText(LOST);
    await expect(row(page, "맛집").getByRole("alert")).toHaveText(how === "잃으면" ? LOST : "안 돼요");
    await expect(saveState(page)).toHaveText("");
  });

test("순서를 잃은 뒤에 시작한 다른 순서가 되어도, 잃은 것은 끝까지 확인한다", async ({ page }) => {
  const restore = await loseFirstMove(page);
  const answered = page.waitForResponse((res) => isWrite(new URL(res.url())));
  await button(page, "맛집 위로").click();
  await answered;
  await expectNames(page, ["데이트", "일상", "맛집", "여행"]);
  await expect(row(page, "여행").getByRole("alert")).toHaveText(UNCLEAR);
  await expect(saveState(page)).toHaveText("");
  await reconnect(page, restore);
  await expect(row(page, "여행").getByRole("alert")).toHaveText(LOST);
  await expect(saveState(page)).toHaveText("");
});

test("순서를 잃기 전에 줄 선 순서가 되면, 앞의 것도 된 것이다", async ({ page }) => {
  await open(page, "여행", "맛집");
  const held = await holdWrites(page);
  await button(page, "여행 위로").click();
  await button(page, "맛집 위로").click();
  await expect.poll(() => held.length).toBe(1);
  await held[0]!.abort("connectionreset");
  await expect.poll(() => held.length).toBe(2);
  await held[1]!.continue();
  await expectSaved(page);
  await expect(alerts(page).filter({ hasText: /./ })).toHaveCount(0);
  await expectNames(page, ["데이트", "여행", "맛집", "일상"]);
});

test("만들기를 잃은 뒤에 다른 이름을 만들어도, 잃은 것을 만들지 못했다고 알린다", async ({ page }) => {
  await open(page);
  const restore = await cutReads(page);
  await page.route(isWrite, (route) => route.abort("connectionreset"));
  await newName(page).fill("여행");
  await button(page, "만들기").click();
  await expect(addForm(page).getByRole("alert")).toHaveText(UNCLEAR);
  await page.unroute(isWrite);
  await newName(page).fill("맛집");
  await button(page, "만들기").click();
  await expectNames(page, ["데이트", "일상", "맛집"]);
  await expect(addForm(page).getByRole("alert")).toHaveText(UNCLEAR);
  await expect(saveState(page)).toHaveText("");
  await reconnect(page, restore);
  await expect(addForm(page).getByRole("alert")).toHaveText(LOST);
  await expect(saveState(page)).toHaveText("");
});

// ---------- 사이트가 새로 바뀐 뒤 ----------

/** 서버를 새로 올린 뒤처럼, 다시 읽는 액션을 모른다고 답한다. */
async function forgetAction(page: Page) {
  let tried = 0;
  await page.route(
    (url) => url.pathname === "/manage",
    (route) => {
      if (!isRead(route.request())) return route.fallback();
      tried += 1;
      return route.fulfill({ status: 409, headers: { "x-nextjs-action-not-found": "1" }, contentType: "text/plain", body: "Server action not found." });
    },
  );
  return () => tried;
}

const RELOAD = "사이트가 새로 바뀌었어요. 저장된 모습은 화면을 새로 열면 보여요.";

test("다시 읽을 수 없게 되면 그만 묻고, 화면을 새로 열라고 한다", async ({ page }) => {
  await open(page);
  const tried = await forgetAction(page);
  await intro(page).fill("적고 있는 글");
  await pinSwitch(row(page, "일상")).click();
  await expect(saveState(page)).toHaveText(RELOAD);
  // 다시 연결돼도 묻지 않는다.
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await listening(page);
  expect(tried()).toBe(1);
  await expect(intro(page)).toHaveValue("적고 있는 글");
});

test("답을 잃었는데 다시 읽을 수 없으면, 새로 열어 확인하라고 한다", async ({ page }) => {
  await open(page);
  await forgetAction(page);
  await page.route(isWrite, (route) => route.abort("connectionreset"));
  await pinSwitch(row(page, "일상")).click();
  await expect(row(page, "일상").getByRole("alert")).toHaveText("저장됐는지 알 수 없어요. 화면을 새로 열어 확인해 주세요.");
  await expect(saveState(page)).toHaveText(RELOAD);
});

// ---------- 끌기 ----------

test("끄는 동안 그 게시판이 사라지면, 놓아도 아무것도 옮기지 않는다", async ({ page }, info) => {
  test.skip(info.project.name !== "pc", "pc만");
  await open(page, "여행", "맛집");
  const sent = writes(page);
  const held = await holdWrites(page);
  sql("DELETE FROM boards WHERE name = '일상'");
  await pinSwitch(row(page, "일상")).click();
  const from = await middle(button(page, "일상 순서 옮기기"));
  const to = await middle(button(page, "데이트 순서 옮기기"));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, to.y, { steps: 10 });
  await expect.poll(() => held.length).toBe(1);
  await held[0]!.continue();
  await expectNames(page, ["데이트", "여행", "맛집"]);
  await page.mouse.move(from.x, to.y - 4, { steps: 3 });
  await page.mouse.up();
  await expect(saveState(page)).toHaveText("");
  expect(sent).toHaveLength(1);
  await expectNames(page, ["데이트", "여행", "맛집"]);
});

test("동작 줄이기를 켜면 줄이 미끄러지지 않고, 손잡이의 설명은 한국어다", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "여행");
  const handle = button(page, "여행 순서 옮기기");
  await expect(handle).toHaveAttribute("aria-roledescription", "순서를 옮기는 손잡이");
  await handle.focus();
  await page.keyboard.press("Space");
  const announced = page.locator("[id^=DndLiveRegion]");
  await expect(announced).toContainText("3번째");
  await listening(page);
  await page.keyboard.press("ArrowUp");
  await expect(announced).toContainText("2번째");
  // 옮겨진 다른 줄에도 움직임이 없어야 한다.
  await expect.poll(() => row(page, "일상").evaluate((element) => (element as HTMLElement).style.transform)).not.toBe("");
  const durations = await rows(page).evaluateAll((elements) => elements.map((element) => getComputedStyle(element).transitionDuration));
  expect(durations).toEqual(["0s", "0s", "0s"]);
  await page.keyboard.press("Escape");
});

// ---------- 소개 글 ----------

test("소개 글을 고치면 첫 화면에 보인다", async ({ page }) => {
  await login(page);
  await page.goto("/");
  await expect(behind(page).locator(".landing-intro")).toContainText("함께 걸은 날들을");
  await page.goto("/blog");
  await link(page, "관리").click();
  await expect(intro(page)).toHaveValue("함께 걸은 날들을\n지도 위에 하나씩 남겨요.");
  const text = "<i>우리</i>의 기록\n둘째 줄";
  await intro(page).fill(text);
  await expect(behind(page).getByText(`${text.length}/200`)).toBeVisible();
  await button(page, "저장").click();
  await expectSaved(page);
  await link(page, "지도").click();
  // 폰에서는 닫힌 시트 안에 있어서 보이는 글이 아니라 담긴 글을 본다.
  await expect.poll(() => behind(page).locator(".landing-intro").textContent()).toBe(text);

  await page.goto("/manage");
  await intro(page).fill("가".repeat(210));
  await expect(intro(page)).toHaveValue("가".repeat(200));
  await expect(behind(page).getByText("200/200")).toBeVisible();
});

// ---------- 들어가기, 모양 ----------

test("로그인하지 않으면 로그인으로", async ({ page }) => {
  await page.goto("/manage");
  await expect(page).toHaveURL(/\/login\?next=(\/|%2F)manage$/);
  await expect(page.getByRole("heading", { name: "로그인" })).toBeVisible();
});

test("360px에서 넘치지 않고, 누를 곳은 44px, 입력 글자는 16px 이상", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 664 });
  const wide = "가".repeat(20);
  const latin = "W".repeat(20);
  await open(page, wide, latin);
  // 오류가 떠 있어도 넘치지 않는다.
  await page.route(isWrite, (route) => route.abort("internetdisconnected"));
  await pinSwitch(row(page, wide)).click();
  await expect(row(page, wide).getByRole("alert")).toBeVisible();

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  const root = behind(page).locator(".manage");
  const outside = await root.locator("*").evaluateAll((elements) => elements.filter((element) => element.getBoundingClientRect().right > 360.5).map((element) => element.outerHTML.slice(0, 80)));
  expect(outside).toEqual([]);

  const targets = root.locator("button, a, input[type=text], textarea, .manage-switch");
  for (const target of await targets.all()) {
    if (!(await target.isVisible()) || (await target.evaluate((element) => !!element.closest(".blog-foot")))) continue;
    const box = (await target.boundingBox())!;
    expect.soft(box.height, await target.evaluate((element) => element.outerHTML.slice(0, 80))).toBeGreaterThanOrEqual(44);
    expect.soft(box.width, await target.evaluate((element) => element.outerHTML.slice(0, 80))).toBeGreaterThanOrEqual(44);
  }
  for (const field of await root.locator("input[type=text], textarea").all()) {
    expect(await field.evaluate((element) => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(16);
  }
});
