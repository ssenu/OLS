import { expect, test, type Browser, type Locator, type Page, type Route } from "@playwright/test";
import sharp from "sharp";
import type { Draft } from "../src/editor/draft";
import type { Block, Run } from "../src/lib/types";
import { boardButton, opener, panel, pickDate, unfold } from "./desk";
import { e2eAccount, login, mockBrowserServices, resetData, writer } from "./helpers";

let pageErrors: Error[];
test.beforeEach(async ({ page }) => {
  await mockBrowserServices(page);
  resetData();
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  // 서버와 브라우저가 다르게 그리면 React가 콘솔에 남긴다.
  page.on("console", (message) => {
    if (message.type() === "error" && /hydrat|React error/i.test(message.text())) pageErrors.push(new Error(message.text()));
  });
});
test.afterEach(() => expect(pageErrors).toEqual([]));
test.afterAll(() => resetData());

/* ---------- 화면의 부분들 ---------- */

type Name = "글" | "사진" | "사진 두 장" | "소제목" | "구분선";

const title = (page: Page) => page.getByRole("textbox", { name: "제목", exact: true });
const tools = (page: Page) => page.getByRole("group", { name: "조각 넣기" });
const tool = (page: Page, name: Name) => tools(page).getByRole("button", { name: `+ ${name}`, exact: true });
/** PC에서는 쓰고 있는 조각의 왼쪽에, 폰에서는 아래의 단추 줄에 있다. */
const boldButton = (page: Page) => page.locator("[data-used], .bar").getByRole("button", { name: "굵게" });
const blocks = (page: Page) => page.getByRole("group", { name: /조각, \d+개 중 \d+번째$/ });
const block = (page: Page, position: number) => blocks(page).nth(position - 1);
const text = (scope: Page | Locator) => scope.getByRole("textbox", { name: "글", exact: true });
const heading = (scope: Page | Locator) => scope.getByRole("textbox", { name: "소제목", exact: true });
const caption = (scope: Page | Locator) => scope.getByRole("textbox", { name: "사진 설명" });
const grip = (scope: Locator) => scope.getByRole("button", { name: "끌어서 옮기기" });
/** 글 조각을 누른다. 폰에서는 쓰고 있는 조각의 단추들이 바로 위 조각의 오른쪽 아래를 덮는다. */
const enter = (page: Page, position: number) => text(block(page, position)).click({ position: { x: 10, y: 10 } });
/** 손잡이가 보이게 한 뒤에 그 자리를 잰다. PC는 조각에 마우스를 올리고, 폰은 조각을 누른다. */
async function reach(page: Page, position: number) {
  if (page.viewportSize()!.width >= 768) await block(page, position).hover();
  else await enter(page, position);
  return (await grip(block(page, position)).boundingBox())!;
}
const gaps = (page: Page) => page.getByRole("button", { name: "여기에 조각 추가" });
const publish = (page: Page) => page.getByRole("button", { name: "올리기", exact: true });
const picture = (scope: Locator) => scope.locator("img");

async function open(page: Page) {
  await page.goto("/write");
  await expect(title(page)).toBeVisible();
}

/** 조각마다의 종류. "사진 두 장 조각, 5개 중 2번째" → "사진 두 장" */
async function expectKinds(page: Page, ...kinds: Name[]) {
  const names = () => blocks(page).evaluateAll((list) => list.map((item) => item.getAttribute("aria-label")!.replace(/ 조각, .*/, "")));
  await expect.poll(names).toEqual(kinds);
}

/** 글과 소제목, 사진 설명의 내용을 놓인 순서대로 */
async function expectContents(page: Page, ...contents: string[]) {
  const read = () =>
    blocks(page).evaluateAll((list) =>
      list.map((item) => {
        const field = item.querySelector<HTMLElement>("[contenteditable], input")!;
        return field instanceof HTMLInputElement ? field.value : field.innerText;
      }),
    );
  await expect.poll(read).toEqual(contents);
}

/** 글 조각을 문장마다 하나씩 만든다. 처음의 빈 조각부터 쓴다. */
async function writeTexts(page: Page, ...contents: string[]) {
  for (const [index, content] of contents.entries()) {
    if (index > 0) await tool(page, "글").click();
    await text(block(page, index + 1)).click();
    await page.keyboard.type(content);
  }
}

/* ---------- 보관본 ---------- */

/** 지금 보관된 글. 없거나 시험이 넣어 둔 망가진 보관본이면 null */
const readDraft = (page: Page) =>
  page.evaluate((): Draft | null => {
    try {
      const draft = JSON.parse(localStorage.getItem("ols-draft:new") ?? "null");
      return draft?.input ? draft : null;
    } catch {
      return null;
    }
  });

const keptBlocks = async (page: Page): Promise<Block[]> => (await readDraft(page))?.input.blocks ?? [];
const keptRuns = async (page: Page): Promise<Run[]> => {
  const first = (await keptBlocks(page))[0];
  return first?.type === "text" ? first.runs : [];
};

/** 다른 탭에서 글을 써서 보관하고, page가 그 소식(storage)을 듣고 다시 그릴 때까지 기다린다. */
async function saveInAnotherTab(page: Page, written: string) {
  const heard = page.evaluate(
    (last) =>
      new Promise<void>((resolve) => {
        addEventListener("storage", (event) => {
          if (event.newValue?.includes(last)) requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        });
      }),
    written,
  );
  const tab = await page.context().newPage();
  await tab.goto("/write");
  await text(tab).fill(written);
  await expect.poll(() => keptRuns(tab)).toEqual([{ text: written }]);
  await page.bringToFront();
  await heard;
  await tab.close();
}

/** 화면을 열기 전에 보관본을 넣어 둔다. 새로고침에는 다시 넣지 않는다. */
async function plantDraft(page: Page, value: string) {
  await page.addInitScript((draft) => {
    if (sessionStorage.getItem("planted")) return;
    sessionStorage.setItem("planted", "yes");
    localStorage.setItem("ols-draft:new", draft);
  }, value);
}

const draftOf = (input: Partial<Draft["input"]>): Draft => ({
  input: { boardId: "", title: "", date: "2026-12-29", time: "day", weather: null, temp: null, place: null, song: null, blocks: [], coverPhotoId: null, ...input },
  baseUpdatedAt: null,
  weatherMode: "auto",
  savedAt: "2026-12-29T00:00:00.000Z",
});

/* ---------- 사진 ---------- */

type Picture = { name: string; mimeType: string; buffer: Buffer };

/** 크기로 어느 사진인지 알 수 있게, 너비를 서로 다르게 그린다. */
async function draw(name: string, width: number, background = "#468"): Promise<Picture> {
  const buffer = await sharp({ create: { width, height: 60, channels: 3, background } }).jpeg().toBuffer();
  return { name, mimeType: "image/jpeg", buffer };
}

/** 폰으로 찍은 것만큼 큰 사진. 잡음은 JPEG로 줄어들지 않는다. */
async function drawLarge(name: string, width: number, height: number): Promise<Picture> {
  const noise = { type: "gaussian", mean: 128, sigma: 40 } as const;
  const buffer = await sharp({ create: { width, height, channels: 3, background: "#888", noise } }).jpeg({ quality: 100 }).toBuffer();
  expect(buffer.length).toBeGreaterThan(3_000_000);
  return { name, mimeType: "image/jpeg", buffer };
}

async function choose(page: Page, press: () => Promise<void>, pictures: Picture[]) {
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), press()]);
  await chooser.setFiles(pictures);
  return chooser;
}

/** 서버에 올라간 사진이 보일 때까지 기다린다. */
async function expectSent(scope: Locator, width: number) {
  const image = scope.locator('img[src^="/photos/"]');
  await expect(image).toHaveAttribute("src", /^\/photos\/[A-Za-z0-9]{22}-(view|thumb)\.webp$/);
  // 미리보기는 이제 없다.
  await expect(picture(scope)).toHaveCount(1);
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(width);
}

/** 사진 요청을 붙들어 두고, 시험이 하나씩 답하게 한다. */
async function holdPhotos(page: Page) {
  const waiting: Route[] = [];
  await page.route("**/api/photos", (route) => void waiting.push(route));
  return {
    waiting,
    /** 기다리는 요청이 n개가 되면 맨 앞의 것을 꺼낸다. */
    async take(): Promise<Route> {
      await expect.poll(() => waiting.length).toBeGreaterThan(0);
      return waiting.shift()!;
    },
  };
}

/* ---------- 들어가기 ---------- */

test("로그인하지 않고 /write에 가면 로그인으로", async ({ page }) => {
  await page.goto("/write");
  await expect(page).toHaveURL("/login?next=/write");
  await expect(page.getByLabel("비밀번호")).toBeVisible();
});

test("첫 화면에서 들어오고, '나가기'로 돌아간다", async ({ page }) => {
  await login(page);
  await page.goto("/");
  await page.getByRole("link", { name: "글쓰기" }).first().click();
  await expect(page).toHaveURL("/write");
  await expect(title(page)).toHaveValue("");
  await expectKinds(page, "글");
  await expect(publish(page)).toBeEnabled();
  // 아무것도 안 썼으면 보관하지 않는다.
  await page.getByRole("link", { name: "나가기" }).click();
  await expect(page).toHaveURL("/");
  expect(await readDraft(page)).toBeNull();
});

/* ---------- 글 ---------- */

test.describe("글 조각", () => {
  test.beforeEach(async ({ page }) => {
    await login(page);
    await open(page);
  });

  test("줄바꿈과 공백, HTML처럼 생긴 글자가 쓴 그대로 남는다", async ({ page }) => {
    const box = text(page);
    await box.click();
    await page.keyboard.type("하루  종일");
    for (let n = 0; n < 3; n++) await page.keyboard.press("Enter");
    await page.keyboard.type("<b>걸었다</b> &amp; 👩‍❤️‍👨 ");
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("끝");
    const written = "하루  종일\n\n\n<b>걸었다</b> &amp; 👩‍❤️‍👨 \n끝";
    await expect.poll(() => keptRuns(page)).toEqual([{ text: written }]);

    // 다시 열어도 글자와 높이가 같다.
    const height = await box.evaluate((el) => el.clientHeight);
    await page.reload();
    await expect(box).toHaveJSProperty("innerText", written);
    expect(await box.evaluate((el) => el.clientHeight)).toBe(height);
    await expect(box.locator("b")).toHaveCount(0);
  });

  test("쓰는 상자와 글 화면의 줄 수가 같다. 끝의 빈 줄도", async ({ page }) => {
    const { savePost } = await writer(page);
    const box = text(page);
    await box.click();
    await page.keyboard.type("가");
    for (const _ of [1, 2, 3]) await page.keyboard.press("Enter");
    // 마지막 빈 줄에 커서가 있어서 네 줄로 보인다.
    const lines = (el: HTMLElement) => Math.round(el.clientHeight / parseFloat(getComputedStyle(el).lineHeight));
    const contentLines = await box.evaluate((el) => {
      const { paddingTop, paddingBottom, lineHeight } = getComputedStyle(el);
      return Math.round((el.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom)) / parseFloat(lineHeight));
    });
    expect(contentLines).toBe(4);
    await expect.poll(async () => (await keptRuns(page)).length).toBe(1);
    const id = await savePost({ blocks: await keptBlocks(page) });
    await page.goto(`/post/${id}`);
    expect(await page.locator(".post .text").evaluate(lines)).toBe(4);
  });

  test("굵게는 단추와 Ctrl+B로. 기울임과 밑줄은 아무 일도 하지 않는다", async ({ page }) => {
    const box = text(page);
    await expect(page.locator(".write .bold:enabled")).toHaveCount(0);
    await box.click();
    await expect(boldButton(page)).toHaveAttribute("aria-pressed", "false");
    await page.keyboard.type("오늘은 ");
    await boldButton(page).click();
    // 단추를 눌러도 커서가 글에 남아 있다.
    await expect(box).toBeFocused();
    await expect(boldButton(page)).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.type("첫눈");
    await page.keyboard.press("Control+b");
    await expect(boldButton(page)).toHaveAttribute("aria-pressed", "false");
    await page.keyboard.type("이 왔다");
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Control+i");
    await page.keyboard.press("Control+u");
    await expect(box.locator("i, em, u")).toHaveCount(0);
    await expect.poll(() => keptRuns(page)).toEqual([{ text: "오늘은 " }, { text: "첫눈", bold: true }, { text: "이 왔다" }]);

    // 고른 글자를 굵게 했다가 푼다.
    await boldButton(page).click();
    await expect.poll(() => keptRuns(page)).toEqual([{ text: "오늘은 첫눈이 왔다", bold: true }]);
    await expect(boldButton(page)).toHaveAttribute("aria-pressed", "true");
    await boldButton(page).click();
    await expect.poll(() => keptRuns(page)).toEqual([{ text: "오늘은 첫눈이 왔다" }]);
    // 글 조각 밖에서는 누를 수 없다.
    await title(page).click();
    await expect(boldButton(page)).toBeDisabled();
  });

  /** 다른 곳에서 복사해 온 것을 붙여넣은 것처럼 */
  const paste = (box: Locator, data: Record<string, string>, file?: string) =>
    box.evaluate(
      (el, [items, name]) => {
        const transfer = new DataTransfer();
        for (const [type, value] of Object.entries(items)) transfer.setData(type, value);
        if (name) transfer.items.add(new File(["x"], name, { type: "image/png" }));
        return el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }));
      },
      [data, file] as const,
    );

  test("붙여넣으면 굵게와 줄바꿈만 남고, 되돌리기와 다시 하기가 된다", async ({ page }) => {
    const box = text(page);
    await box.click();
    await page.keyboard.type("앞뒤");
    await page.keyboard.press("ArrowLeft");
    const html = '<!--StartFragment--><h2 style="color:red">제목</h2>\n<p>안<b>녕</b> <i>하세요</i></p><p><img src="https://example.com/a.png" onerror="alert(1)"><a href="https://example.com">링크</a></p>';
    await paste(box, { "text/html": html, "text/plain": "쓰지 않음" });
    const pasted = [{ text: "앞제목\n안" }, { text: "녕", bold: true }, { text: " 하세요\n링크뒤" }];
    await expect.poll(() => keptRuns(page)).toEqual(pasted);
    await expect(box.locator("img, a, h2, i, [style]")).toHaveCount(0);

    await page.keyboard.press("Control+z");
    await expect(box).toHaveJSProperty("innerText", "앞뒤");
    await expect.poll(() => keptRuns(page)).toEqual([{ text: "앞뒤" }]);
    await page.keyboard.press("Control+Shift+z");
    await expect.poll(() => keptRuns(page)).toEqual(pasted);
  });

  test("글자만 붙여넣어도 줄바꿈이 남고, 사진 파일은 들어가지 않는다", async ({ page }) => {
    const box = text(page);
    await box.click();
    await paste(box, { "text/plain": "<b>첫 줄</b>\r\n\r\n  셋째 줄" });
    await expect.poll(() => keptRuns(page)).toEqual([{ text: "<b>첫 줄</b>\n\n  셋째 줄" }]);
    await paste(box, {}, "photo.png");
    await paste(box, { "text/html": '<img src="https://example.com/a.png">' }, "photo.png");
    await expect(page.getByText("사진은 ‘사진’ 단추로 넣어 주세요")).toBeVisible();
    await expect(box).toHaveJSProperty("innerText", "<b>첫 줄</b>\n\n  셋째 줄");
    await expect(box.locator("img")).toHaveCount(0);
  });

  test("여러 조각을 오가며 복사해도 글과 굵기가 그대로다", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "클립보드는 Chromium에서만 시험한다");
    const box = text(block(page, 1));
    await box.click();
    await page.keyboard.type("가  나");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Control+b");
    await page.keyboard.type("다");
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Control+c");
    await tool(page, "글").click();
    await page.keyboard.press("Control+v");
    const same: Run[] = [{ text: "가  나\n\n" }, { text: "다", bold: true }];
    await expect.poll(async () => (await keptBlocks(page)).map((kept) => kept.type === "text" && kept.runs)).toEqual([same, same]);
  });

  test("한글을 이어서 입력해도 글자가 깨지거나 커서가 튀지 않는다", async ({ page, browserName }) => {
    const box = text(page);
    await box.click();
    await page.keyboard.type("처음 끝");
    await page.keyboard.press("ArrowLeft");

    if (browserName === "chromium") {
      // 한글 입력기가 글자를 조합하는 순서 그대로
      const input = await page.context().newCDPSession(page);
      for (const [steps, done] of [[["ㅎ", "하", "한"], "한"], [["ㄱ", "그", "글"], "글"]] as const) {
        for (const step of steps) await input.send("Input.imeSetComposition", { text: step, selectionStart: step.length, selectionEnd: step.length });
        await input.send("Input.insertText", { text: done });
      }
      // 조합이 끝나지 않은 채로 보관할 시간이 지나도 이어진다.
      for (const step of ["ㅅ", "시"]) await input.send("Input.imeSetComposition", { text: step, selectionStart: 1, selectionEnd: 1 });
      await expect.poll(() => keptRuns(page)).toEqual([{ text: "처음 한글시끝" }]);
      await input.send("Input.insertText", { text: "시" });
    } else {
      await page.keyboard.type("한글시");
    }
    await page.keyboard.type("험 ");
    await expect(box).toHaveJSProperty("innerText", "처음 한글시험 끝");
    await expect.poll(() => keptRuns(page)).toEqual([{ text: "처음 한글시험 끝" }]);

    // 제목과 소제목 칸에서도
    await title(page).fill("눈 날");
    await title(page).press("Home");
    await page.keyboard.press("ArrowRight");
    if (browserName === "chromium") {
      const input = await page.context().newCDPSession(page);
      for (const step of ["ㅇ", "오", "온"]) await input.send("Input.imeSetComposition", { text: step, selectionStart: 1, selectionEnd: 1 });
      await input.send("Input.insertText", { text: "온" });
    } else {
      await page.keyboard.type("온");
    }
    await expect(title(page)).toHaveValue("눈온 날");
    expect(await title(page).evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBe(2);
  });

  test("한도를 넘으면 까닭을 알려주고 올리기를 막는다. 쓴 글은 자르지 않는다", async ({ page }) => {
    await title(page).fill("가".repeat(101));
    const reason = page.getByText("제목은 100자까지 쓸 수 있어요 (지금 101자)");
    await expect(reason.first()).toBeVisible();
    await expect(publish(page)).toBeDisabled();
    await title(page).fill("가".repeat(100));
    await expect(reason).toHaveCount(0);
    await expect(publish(page)).toBeEnabled();

    const box = text(page);
    await box.click();
    await paste(box, { "text/plain": "나".repeat(20_001) });
    await expect(block(page, 1).getByText("글 조각 하나는 20,000자까지 쓸 수 있어요 (지금 20,001자)")).toBeVisible();
    await expect(publish(page)).toBeDisabled();
    await page.keyboard.press("Backspace");
    await expect(publish(page)).toBeEnabled();

    await tool(page, "소제목").click();
    await page.keyboard.type("다");
    await page.keyboard.press("Enter");
    await page.keyboard.type("라".repeat(100));
    await expect(heading(page)).toHaveValue(`다${"라".repeat(100)}`);
    await expect(block(page, 2).getByText("소제목은 100자까지 쓸 수 있어요 (지금 101자)")).toBeVisible();
  });
});

/* ---------- 조각 ---------- */

test.describe("조각 다루기", () => {
  test.beforeEach(async ({ page }) => {
    await login(page);
    await open(page);
  });

  test("폰: 새 조각은 누른 조각 바로 아래에 들어가고, 초점이 그리로 간다", async ({ page }, info) => {
    test.skip(info.project.name !== "phone", "PC의 단추들은 끝에 넣는다");
    await expect(gaps(page)).toHaveCount(0);
    await writeTexts(page, "하나", "둘", "셋");
    await text(block(page, 1)).click();
    await tool(page, "소제목").click();
    await expectKinds(page, "글", "소제목", "글", "글");
    await expect(heading(block(page, 2))).toBeFocused();
    await expect(block(page, 2)).toBeInViewport();
    await tool(page, "구분선").click();
    await expectKinds(page, "글", "소제목", "구분선", "글", "글");
    await expect(block(page, 3).locator(":focus")).toHaveCount(1);
    await tool(page, "사진 두 장").click();
    await expect(block(page, 4).getByRole("button", { name: "첫째 사진 고르기" })).toBeFocused();
    await tool(page, "글").click();
    await expect(text(block(page, 5))).toBeFocused();
    await expectKinds(page, "글", "소제목", "구분선", "사진 두 장", "글", "글", "글");
  });

  test("다섯 가지 조각을 끝과 사이에 넣는다. 키보드로도", async ({ page }, info) => {
    test.skip(info.project.name !== "pc", "폰은 누른 조각 아래에 넣는다");
    await writeTexts(page, "하나", "둘");
    // 둘째 조각 앞. 첫 조각의 앞이 0번이다.
    await gaps(page).nth(1).click();
    const choices = page.getByRole("group", { name: "넣을 조각" });
    await choices.getByRole("button", { name: "소제목" }).click();
    await expectKinds(page, "글", "소제목", "글");
    await expect(heading(page)).toBeFocused();
    await expect(choices).toHaveCount(0);

    // 맨 끝에는 단추들이 늘 있고, 어느 조각을 쓰고 있든 끝에 넣는다.
    await text(block(page, 1)).click();
    for (const name of ["사진 두 장", "구분선", "소제목", "글"] as const) await tool(page, name).click();
    await expectKinds(page, "글", "소제목", "글", "사진 두 장", "구분선", "소제목", "글");
    await expect(text(block(page, 7))).toBeFocused();

    await gaps(page).nth(3).focus();
    await page.keyboard.press("Enter");
    await expect(choices.getByRole("button", { name: "+ 글" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(choices).toHaveCount(0);
    await expect(gaps(page).nth(3)).toBeFocused();
    await page.keyboard.press("Enter");
    await choices.getByRole("button", { name: "구분선" }).focus();
    await page.keyboard.press("Enter");
    await expectKinds(page, "글", "소제목", "글", "구분선", "사진 두 장", "구분선", "소제목", "글");

    await gaps(page).first().click();
    await choices.getByRole("button", { name: "+ 글" }).click();
    await page.keyboard.type("맨 앞");
    await expectKinds(page, "글", "글", "소제목", "글", "구분선", "사진 두 장", "구분선", "소제목", "글");
    await expect(text(block(page, 1))).toHaveText("맨 앞");
  });

  test("PC는 조각 왼쪽에 끌기, 위로, 아래로, 지우기, 굵게. 폰은 누른 조각에만 보인다", async ({ page }, info) => {
    await writeTexts(page, "하나", "둘");
    const names = ["끌어서 옮기기", "위로 옮기기", "아래로 옮기기", "지우기"];
    const shown = (position: number) => block(page, position).locator(".hold > button").evaluateAll((list) => list.filter((el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true })).map((el) => el.getAttribute("aria-label")));
    await enter(page, 1);
    if (info.project.name === "phone") {
      await expect.poll(() => shown(1)).toEqual(names);
      expect(await shown(2)).toEqual([]);
      return;
    }
    await expect.poll(() => shown(1)).toEqual([...names, "굵게"]);
    await page.mouse.move(5, 300);
    expect(await shown(2)).toEqual([]);
    await block(page, 2).hover();
    await expect.poll(() => shown(2)).toEqual([...names, "굵게"]);
    const hold = (await block(page, 2).locator(".hold").boundingBox())!;
    const content = (await text(block(page, 2)).boundingBox())!;
    expect(hold.x + hold.width).toBeLessThanOrEqual(content.x);
    // 글이 아닌 조각에는 굵게가 없다.
    await tool(page, "구분선").click();
    await expect.poll(() => shown(3)).toEqual(names);
  });

  test("폰: 단추 줄이 맨 아래에 있고, 자판이 올라오면 그만큼 올라간다", async ({ page }, info) => {
    test.skip(info.project.name !== "phone", "phone만");
    const { height } = page.viewportSize()!;
    const bottom = async () => { const box = (await tools(page).boundingBox())!; return Math.round(box.y + box.height); };
    expect(await bottom()).toBe(height);
    // 시험기에는 자판이 없어서 보이는 높이만 줄인다.
    const cover = (by: number) =>
      page.evaluate((hidden) => {
        Object.defineProperty(visualViewport!, "height", { configurable: true, value: innerHeight - hidden });
        visualViewport!.dispatchEvent(new Event("resize"));
      }, by);
    await cover(300);
    await expect.poll(bottom).toBe(height - 300);
    // 주소창이 접히는 만큼은 자판이 아니다.
    await cover(56);
    await expect.poll(bottom).toBe(height);
  });

  test("조각을 끌어서, ↑↓ 버튼으로 옮긴다", async ({ page }) => {
    await writeTexts(page, "하나", "둘", "셋");
    await block(page, 2).evaluate((el) => el.scrollIntoView({ block: "center" }));
    const from = await reach(page, 1);
    const target = (await block(page, 3).boundingBox())!;
    const x = from.x + from.width / 2;
    const y = from.y + from.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 20, { steps: 4 });
    await expect(page.locator(".write-dragged")).toHaveText(/하나/);
    await page.mouse.move(x, target.y + target.height, { steps: 10 });
    await page.mouse.up();
    await expect(page.locator(".write-dragged")).toHaveCount(0);
    await expectContents(page, "둘", "셋", "하나");
    await expect(grip(block(page, 3))).toBeFocused();

    const up = (position: number) => block(page, position).getByRole("button", { name: "위로 옮기기" });
    const down = (position: number) => block(page, position).getByRole("button", { name: "아래로 옮기기" });
    // dnd-kit은 끌고 놓은 뒤 0.05초 동안의 클릭을 버린다. 놓으면서 생기는 클릭을 막으려는 것이다.
    await page.waitForTimeout(100);
    await up(3).click();
    await expectContents(page, "둘", "하나", "셋");
    await expect(up(2)).toBeFocused();
    await page.keyboard.press("Enter");
    await expectContents(page, "하나", "둘", "셋");
    // 맨 위에 와도 초점을 잃지 않고, 더 눌러도 그대로다.
    await expect(up(1)).toBeFocused();
    await page.keyboard.press("Enter");
    await expectContents(page, "하나", "둘", "셋");
    await down(1).click();
    await expectContents(page, "둘", "하나", "셋");
    await expect(down(2)).toBeFocused();
    // 옮긴 글도 그대로 이어 쓸 수 있다.
    await text(block(page, 2)).click();
    await page.keyboard.press("End");
    await page.keyboard.type("!");
    await expectContents(page, "둘", "하나!", "셋");
    await expect.poll(async () => (await keptBlocks(page)).map((kept) => kept.type === "text" && kept.runs[0]!.text)).toEqual(["둘", "하나!", "셋"]);
  });

  test("화면이 따라오지 못할 만큼 빨리 끌다 놓아도, 손을 뗀 자리에 놓인다", async ({ page }) => {
    await writeTexts(page, "하나", "둘", "셋");
    /** 집고, 움직이고, 놓는 신호를 화면이 한 번도 다시 그려지지 못하게 한꺼번에 보낸다. */
    const flick = (from: number, to: number, otherFinger = false) =>
      page.evaluate(
        ([from, to, otherFinger]) => {
          const rows = [...document.querySelectorAll("[data-block]")];
          const grip = rows[from]!.querySelector(".write-grip")!;
          const start = grip.getBoundingClientRect();
          const end = rows[to]!.getBoundingClientRect();
          const send = (type: string, clientY: number, isPrimary = true) =>
            grip.dispatchEvent(new PointerEvent(type, { clientX: start.x + 5, clientY, button: 0, isPrimary, bubbles: true, cancelable: true }));
          send("pointerdown", start.y + 5);
          for (const y of [start.y + 15, (start.y + end.y) / 2, end.y + end.height / 2]) send("pointermove", y);
          if (otherFinger) send("pointerup", start.y, false);
          else send("pointerup", end.y + end.height / 2);
        },
        [from - 1, to - 1, otherFinger] as const,
      );
    await flick(1, 3);
    await expectContents(page, "둘", "셋", "하나");
    await expect(page.locator(".write-dragged")).toHaveCount(0);
    // 비켜 주던 조각들이 멈춘 뒤에 다시 잰다.
    const moving = () => page.locator("[data-block]").evaluateAll((rows) => rows.filter((row) => getComputedStyle(row).transform !== "none").length);
    await expect.poll(moving).toBe(0);
    await flick(3, 2);
    await expectContents(page, "둘", "하나", "셋");
    await expect(grip(block(page, 2))).toBeFocused();
    await expect.poll(moving).toBe(0);
    // 끄는 동안 화면에 닿은 다른 손가락을 떼면 끌기가 끝난다. 그때도 끌던 손가락이 있는 자리에 놓인다.
    await flick(1, 3, true);
    await expectContents(page, "하나", "셋", "둘");
  });

  test("키 큰 조각은 집자마자 옮겨지지 않고, 손끝이 옆 조각에 닿을 때 옮겨진다", async ({ page }) => {
    await writeTexts(page, "작은 조각", "키 큰 조각\n2\n3\n4\n5\n6\n7\n8");
    // 화면 끝에서 끌면 저절로 스크롤된다.
    await block(page, 1).evaluate((el) => el.scrollIntoView({ block: "center" }));
    const from = (await grip(block(page, 2)).boundingBox())!;
    const x = from.x + from.width / 2;
    const y = from.y + from.height / 2;
    const dragged = page.locator(".write-dragged");
    const place = (position: number) => page.getByText(`${position}번째 자리예요.`);

    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 8, { steps: 2 });
    await expect(dragged).toBeVisible();
    await expect(place(2)).toBeAttached();
    await page.mouse.up();
    await expect(dragged).toHaveCount(0);
    await expectContents(page, "작은 조각", "키 큰 조각\n2\n3\n4\n5\n6\n7\n8");

    // 놓은 조각이 다 보이게 화면이 조금 움직였을 수 있다.
    const above = (await block(page, 1).boundingBox())!;
    const again = (await grip(block(page, 2)).boundingBox())!;
    await page.mouse.move(x, again.y + again.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, above.y + above.height / 2, { steps: 5 });
    await expect(place(1)).toBeAttached();
    await page.mouse.up();
    await expectContents(page, "키 큰 조각\n2\n3\n4\n5\n6\n7\n8", "작은 조각");
  });

  test("긴 글에서 끌면 화면이 따라 스크롤되고, 알려준 자리에 놓인다", async ({ page }) => {
    const many: Block[] = Array.from({ length: 30 }, (_, n) => ({ id: `b${n}`, type: "text", runs: [{ text: `글${n + 1}` }] }));
    await page.evaluate((draft) => localStorage.setItem("ols-draft:new", draft), JSON.stringify(draftOf({ title: "긴 글", blocks: many })));
    await page.reload();
    await expect(blocks(page)).toHaveCount(30);
    await block(page, 1).evaluate((el) => el.scrollIntoView({ block: "center" }));
    const from = await reach(page, 1);
    const { height } = page.viewportSize()!;
    const x = from.x + from.width / 2;
    const start = await page.evaluate(() => window.scrollY);
    const scrolled = async () => (await page.evaluate(() => window.scrollY)) - start;
    await page.mouse.move(x, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, height - 10, { steps: 5 });
    await expect.poll(scrolled).toBeGreaterThan(400);
    // 가운데로 돌아오면 스크롤이 멈춘다.
    await page.mouse.move(x, height / 2, { steps: 5 });
    let last = -1;
    await expect.poll(async () => { const now = await scrolled(); const still = now === last; last = now; return still; }).toBe(true);
    const told = Number(/(\d+)번째/.exec(await page.getByText(/^\d+번째 자리예요\.$/).innerText())![1]);
    expect(told).toBeGreaterThan(5);
    await page.mouse.up();
    await expect(page.locator(".write-dragged")).toHaveCount(0);
    await expect(text(block(page, told))).toHaveText("글1");
    await expect(grip(block(page, told))).toBeFocused();
  });

  test("손잡이에서 키보드로 옮기면 어디로 갔는지 읽어 준다", async ({ page }) => {
    await writeTexts(page, "하나", "둘", "셋");
    await grip(block(page, 1)).focus();
    await page.keyboard.press("ArrowDown");
    await expectContents(page, "둘", "하나", "셋");
    await expect(grip(block(page, 2))).toBeFocused();
    await expect(page.getByText("글 조각을 2번째로 옮겼어요. 모두 3개예요.")).toBeAttached();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await expectContents(page, "둘", "셋", "하나");
    await page.keyboard.press("ArrowUp");
    await expectContents(page, "둘", "하나", "셋");
    await expect(grip(block(page, 2))).toBeFocused();
  });

  test("끌다가 Escape를 누르면 제자리로", async ({ page }) => {
    await writeTexts(page, "하나", "둘");
    const from = await reach(page, 1);
    await page.mouse.move(from.x + 10, from.y + 10);
    await page.mouse.down();
    await page.mouse.move(from.x + 10, from.y + 200, { steps: 8 });
    await expect(page.locator(".write-dragged")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(".write-dragged")).toHaveCount(0);
    await page.mouse.up();
    await expectContents(page, "하나", "둘");
  });

  test("쓴 것이 있는 조각은 한 번 더 묻고, 빈 조각은 바로 지운다", async ({ page }) => {
    await writeTexts(page, "하나", "둘", "셋");
    await tool(page, "소제목").click();
    await expectKinds(page, "글", "글", "글", "소제목");
    const remove = (position: number) => block(page, position).getByRole("button", { name: "지우기" });
    await remove(4).click();
    await expectKinds(page, "글", "글", "글");
    await expect(block(page, 3).locator(":focus")).toHaveCount(1);

    await enter(page, 2);
    await remove(2).click();
    const dialog = page.getByRole("alertdialog", { name: "이 조각을 지울까요?" });
    await dialog.getByRole("button", { name: "취소" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(remove(2)).toBeFocused();
    await expectContents(page, "하나", "둘", "셋");

    await remove(2).click();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expectContents(page, "하나", "둘", "셋");
    await remove(2).click();
    await dialog.getByRole("button", { name: "지우기" }).click();
    await expect(dialog).toHaveCount(0);
    await expectContents(page, "하나", "셋");
    await expect(block(page, 2).locator(":focus")).toHaveCount(1);

    // 모두 지워도 다시 넣을 수 있다.
    for (const _ of [1, 2]) {
      await enter(page, 1);
      await remove(1).click();
      await dialog.getByRole("button", { name: "지우기" }).click();
      await expect(dialog).toHaveCount(0);
    }
    await expectKinds(page);
    await expect(tool(page, "글")).toBeFocused();
    await tool(page, "글").click();
    await expectKinds(page, "글");
  });

  test("조각은 300개까지", async ({ page }) => {
    const many: Block[] = Array.from({ length: 299 }, (_, n) => ({ id: `b${n}`, type: "divider" }));
    await page.evaluate((draft) => localStorage.setItem("ols-draft:new", draft), JSON.stringify(draftOf({ title: "긴 글", blocks: many })));
    await page.reload();
    await expect(blocks(page)).toHaveCount(299);
    await choose(page, () => tool(page, "사진").click(), [await draw("1.jpg", 40), await draw("2.jpg", 41)]);
    await expect(blocks(page)).toHaveCount(300);
    await expect(page.getByText("조각은 300개까지라서 사진 1장만 넣었어요")).toBeVisible();
    await tool(page, "글").click();
    await expect(page.getByText("조각은 300개까지 넣을 수 있어요")).toBeVisible();
    await expect(blocks(page)).toHaveCount(300);
  });
});

test("폰에서 손가락으로는 손잡이만 끌리고, 다른 곳은 화면이 스크롤된다", async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== "pc", "진짜 손가락 신호는 Chromium에만 보낼 수 있다");
  const phone = await phonePage(browser, baseURL!);
  try {
    const { page } = phone;
    await login(page);
    await page.goto("/write");
    await expect(title(page)).toBeVisible();
    await writeTexts(page, "하나", "둘", "셋");
    await text(block(page, 3)).click();
    await page.keyboard.type("\n줄".repeat(30));
    await enter(page, 1);
    // 키보드가 올라온 것처럼, 쓰던 곳의 초점을 푼다.
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    // 조각들이 화면 가운데에 오는 자리. 화면 끝에서 끌면 저절로 스크롤된다.
    const toBlocks = () => block(page, 1).evaluate((el) => { el.scrollIntoView({ block: "center" }); return Math.round(window.scrollY); });
    const base = await toBlocks();

    const touch = await page.context().newCDPSession(page);
    const send = (type: "touchStart" | "touchMove" | "touchEnd", point?: { x: number; y: number }) =>
      touch.send("Input.dispatchTouchEvent", { type, touchPoints: point ? [point] : [] });
    const swipe = async (from: { x: number; y: number }, by: number) => {
      await send("touchStart", from);
      for (let step = 1; step <= 12; step++) await send("touchMove", { x: from.x, y: from.y + (by * step) / 12 });
    };
    const center = async (target: Locator) => {
      const box = (await target.boundingBox())!;
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };

    // 글 위에서 밀면 스크롤만 된다.
    await swipe(await center(text(block(page, 2))), -200);
    await send("touchEnd");
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(base + 100);
    await expect(page.locator(".write-dragged")).toHaveCount(0);
    // 밀던 힘으로 더 흘러가는 동안에는 되돌려지지 않는다.
    await expect(async () => {
      await toBlocks();
      await page.waitForTimeout(100);
      expect(await page.evaluate(() => Math.round(window.scrollY))).toBe(base);
    }).toPass();

    // 손잡이를 끌면 조각이 따라온다.
    const from = await center(grip(block(page, 1)));
    const to = await center(text(block(page, 2)));
    await swipe(from, to.y - from.y);
    await expect(page.locator(".write-dragged")).toHaveText(/하나/);
    expect(await page.evaluate(() => Math.round(window.scrollY))).toBe(base);
    await send("touchEnd");
    await expect(page.locator(".write-dragged")).toHaveCount(0);
    await expect(text(block(page, 1))).toHaveText("둘");
    await expect(text(block(page, 2))).toHaveText("하나");
    // 끌고 나서 키보드가 올라오지 않는다.
    await expect(grip(block(page, 2))).toBeFocused();
  } finally {
    await phone.close();
  }
});

/** 손가락으로 만지는 360px Chromium */
async function phonePage(browser: Browser, baseURL: string) {
  const context = await browser.newContext({ baseURL, viewport: { width: 360, height: 664 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3, locale: "ko-KR", timezoneId: "Asia/Seoul" });
  const page = await context.newPage();
  await mockBrowserServices(page);
  page.on("pageerror", (error) => pageErrors.push(error));
  return { page, close: () => context.close() };
}

/* ---------- 사진 ---------- */

test.describe("사진", () => {
  test.beforeEach(async ({ page }) => {
    await login(page);
    await open(page);
  });

  test("사진 3장을 한꺼번에 고르면 고른 순서대로 사진 조각 3개", async ({ page }, info) => {
    const photos = await holdPhotos(page);
    await writeTexts(page, "앞", "뒤");
    await enter(page, 1);
    const add = async () => {
      if (info.project.name === "phone") return tool(page, "사진").click();
      await gaps(page).nth(1).click();
      await page.getByRole("group", { name: "넣을 조각" }).getByRole("button", { name: "+ 사진", exact: true }).click();
    };
    const chooser = await choose(page, add, [await draw("a.jpg", 40), await draw("b.jpg", 41), await draw("c.jpg", 42)]);
    expect(chooser.isMultiple()).toBe(true);
    // 올라가기 전에도 자리와 미리보기가 있다.
    await expectKinds(page, "글", "사진", "사진", "사진", "글");
    for (const [index, width] of [40, 41, 42].entries()) {
      const image = picture(block(page, index + 2));
      await expect(image).toHaveAttribute("src", /^blob:/);
      await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(width);
    }
    // 두 장씩 보낸다.
    await expect.poll(() => photos.waiting.length).toBe(2);
    await expect(page.getByText("기다리는 중")).toHaveCount(1);
    await expect(publish(page)).toBeDisabled();
    await expect(page.getByText("사진 3장을 올리는 중이에요")).toBeVisible();

    // 둘째가 먼저 끝나도 순서는 고른 대로다.
    const [first, second] = [await photos.take(), await photos.take()];
    await second.continue();
    await expectSent(block(page, 3), 41);
    await expect(page.getByText("사진 2장을 올리는 중이에요")).toBeVisible();
    await (await photos.take()).continue();
    await first.continue();
    for (const [index, width] of [40, 41, 42].entries()) await expectSent(block(page, index + 2), width);
    await expect(publish(page)).toBeEnabled();
    await expect(page.locator('img[src^="blob:"]')).toHaveCount(0);

    // 마지막 사진 뒤에 이어 쓴다.
    await caption(block(page, 2)).fill("창가 자리에서");
    await expect.poll(async () => (await keptBlocks(page)).map((kept) => (kept.type === "photo" ? kept.caption : kept.type))).toEqual(["text", "창가 자리에서", "", "", "text"]);
    for (const kept of await keptBlocks(page)) if (kept.type === "photo") expect(kept.photoId).toMatch(/^[A-Za-z0-9]{22}$/);
  });

  test("큰 사진 여러 장을 한꺼번에 골라도 화면이 버티고, 고른 순서대로 모두 올라간다", async ({ page, browserName }) => {
    test.slow();
    // 서버가 줄여도 어느 사진인지 알 수 있게, 가로와 세로의 비를 서로 다르게 그린다.
    const heights = [1300, 1400, 1500, 1600, 1700, 1800];
    const pictures = await Promise.all(heights.map((height) => drawLarge(`${height}.jpg`, 2000, height)));
    if (browserName === "chromium") {
      // Chromium은 얼마나 보냈는지를 드물게 알려서, 천천히 보내야 막대가 움직인다. WebKit은 1초에도 수백 번 알린다.
      const devtools = await page.context().newCDPSession(page);
      await devtools.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: 8_000_000 });
    }
    await page.evaluate(() => {
      const shown: number[] = [];
      Object.assign(window, { shown });
      new MutationObserver((changes) => {
        for (const { target } of changes) shown.push(Number((target as Element).getAttribute("aria-valuenow")));
      }).observe(document.body, { subtree: true, attributeFilter: ["aria-valuenow"] });
    });
    await choose(page, () => tool(page, "사진").click(), pictures);
    await expect(blocks(page)).toHaveCount(1 + heights.length);

    const sent = page.locator('.write-slot img[src^="/photos/"]');
    const ratios = () => sent.evaluateAll((list: HTMLImageElement[]) => list.map((img) => (img.naturalHeight / img.naturalWidth).toFixed(2)));
    await expect.poll(ratios, { timeout: 60_000 }).toEqual(heights.map((height) => (height / 2000).toFixed(2)));
    await expect(page.locator('img[src^="blob:"]')).toHaveCount(0);
    await expect(publish(page)).toBeEnabled();
    const shown = await page.evaluate(() => (window as unknown as { shown: number[] }).shown);
    expect(shown.filter((percent) => percent > 0 && percent < 100)).not.toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test("전송이 실패한 사진에 '다시 시도'가 나오고, 다 올라가기 전에는 올리기를 누를 수 없다", async ({ page }) => {
    const photos = await holdPhotos(page);
    await writeTexts(page, "쓰던 글");
    await choose(page, () => tool(page, "사진").click(), [await draw("a.jpg", 40), await draw("b.jpg", 41)]);
    const [first, second] = [await photos.take(), await photos.take()];
    await first.fulfill({ status: 500, json: { error: "문제가 생겼어요. 잠시 뒤에 다시 해 주세요." } });
    await second.continue();

    const failed = block(page, 2);
    await expect(failed.getByText("문제가 생겼어요. 잠시 뒤에 다시 해 주세요.")).toBeVisible();
    await expectSent(block(page, 3), 41);
    await expect(publish(page)).toBeDisabled();
    await expect(page.getByText("올리지 못한 사진이 1장 있어요")).toBeVisible();
    // 실패한 사진의 설명도 미리 적을 수 있다.
    await caption(failed).fill("실패한 사진");

    // 연결이 끊긴 때
    await failed.getByRole("button", { name: "다시 시도" }).click();
    await (await photos.take()).abort("internetdisconnected");
    await expect(failed.getByText("사진을 보내지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.")).toBeVisible();
    await failed.getByRole("button", { name: "다시 시도" }).click();
    await (await photos.take()).continue();
    await expectSent(failed, 40);
    await expect(caption(failed)).toHaveValue("실패한 사진");
    await expect(text(block(page, 1))).toHaveText("쓰던 글");
    await expect(publish(page)).toBeEnabled();
    await expect(page.getByText("올리지 못한 사진")).toHaveCount(0);
  });

  test("서버가 받지 않는 파일은 까닭을 보이고 다른 사진을 고르게 한다", async ({ page }) => {
    const wrong = { name: "가짜.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not a photo") };
    await choose(page, () => tool(page, "사진").click(), [wrong]);
    const failed = block(page, 2);
    await expect(failed.getByText("JPEG, PNG, WebP, HEIC 사진만 올릴 수 있어요")).toBeVisible();
    await expect(failed.getByText("가짜.jpg")).toBeVisible();
    await expect(failed.getByRole("button", { name: "다시 시도" })).toHaveCount(0);
    await caption(failed).fill("설명은 남는다");
    const chooser = await choose(page, () => failed.getByRole("button", { name: "다른 사진 고르기" }).click(), [await draw("b.jpg", 41)]);
    expect(chooser.isMultiple()).toBe(false);
    await expectSent(failed, 41);
    await expect(caption(failed)).toHaveValue("설명은 남는다");
    await expect(publish(page)).toBeEnabled();
  });

  test("40MB가 넘는 파일은 보내지 않고 알려준다", async ({ page }) => {
    const photos = await holdPhotos(page);
    await tool(page, "사진").evaluate((button) =>
      button.addEventListener(
        "click",
        () => {
          // 큰 파일을 시험기에서 넘기면 느려서 화면 안에서 만든다.
          const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
          const transfer = new DataTransfer();
          transfer.items.add(new File([new Uint8Array(40 * 1024 * 1024 + 1)], "큰 사진.jpg", { type: "image/jpeg" }));
          input.files = transfer.files;
          input.dispatchEvent(new Event("change", { bubbles: true }));
        },
        { once: true },
      ),
    );
    await Promise.all([page.waitForEvent("filechooser"), tool(page, "사진").click()]);
    await expect(block(page, 2).getByText("사진 한 장은 40MB까지 올릴 수 있어요")).toBeVisible();
    await expect(block(page, 2).getByRole("button", { name: "다른 사진 고르기" })).toBeVisible();
    expect(photos.waiting).toHaveLength(0);
  });

  test("브라우저가 그릴 수 없는 HEIC는 이름을 보인다", async ({ page }) => {
    const photos = await holdPhotos(page);
    await choose(page, () => tool(page, "사진").click(), [{ name: "IMG_0001.HEIC", mimeType: "image/heic", buffer: Buffer.from("heic") }]);
    await expect(block(page, 2).getByText("IMG_0001.HEIC")).toBeVisible();
    await expect(picture(block(page, 2))).toHaveCount(0);
    await (await photos.take()).abort();
  });

  test("고르기 창의 형식: 사파리 쪽에는 HEIC를 적지 않는다", async ({ page, browserName }) => {
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), tool(page, "사진").click()]);
    await expect(page.locator('input[type="file"]')).toBeHidden();
    const accept = await chooser.element().getAttribute("accept");
    expect(accept).toBe(browserName === "webkit" ? "image/jpeg,image/png,image/webp" : "image/jpeg,image/png,image/webp,.heic,.heif");
    // 고르지 않고 닫으면 아무것도 생기지 않는다.
    await expectKinds(page, "글");
  });

  test("올리는 중인 조각을 지우면 전송을 멈춘다", async ({ page }) => {
    const photos = await holdPhotos(page);
    await choose(page, () => tool(page, "사진").click(), [await draw("a.jpg", 40), await draw("b.jpg", 41)]);
    await photos.take();
    const cancelled = page.waitForEvent("requestfailed", (request) => request.url().endsWith("/api/photos"));
    // 폰에서는 고른 조각에만 ✕가 보인다. 지금은 마지막에 넣은 셋째 조각이다.
    await picture(block(page, 2)).click();
    await block(page, 2).getByRole("button", { name: "지우기" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "지우기" }).click();
    await cancelled;
    await expectKinds(page, "글", "사진");
    await expect(page.getByText("사진 1장을 올리는 중이에요")).toBeVisible();
    await (await photos.take()).continue();
    await expectSent(block(page, 2), 41);
    await expect(publish(page)).toBeEnabled();
  });

  test("나란히: 한 장씩 채우고, 한 장을 빼고, 두 장을 한꺼번에 채운다", async ({ page }) => {
    await tool(page, "사진 두 장").click();
    const pair = block(page, 2);
    await expect(publish(page)).toBeDisabled();
    await expect(page.getByText("사진을 고르지 않은 조각이 1개 있어요")).toBeVisible();

    const slots = pair.locator(".write-slot");
    let chooser = await choose(page, () => pair.getByRole("button", { name: "둘째 사진 고르기" }).click(), [await draw("b.jpg", 41)]);
    await expectSent(slots.nth(1), 41);
    // 한 장만 있어도 올릴 수 있다. 사진 한 장으로 저장된다.
    await expect(publish(page)).toBeEnabled();
    chooser = await choose(page, () => pair.getByRole("button", { name: "첫째 사진 고르기" }).click(), [await draw("a.jpg", 40)]);
    expect(chooser.isMultiple()).toBe(false);
    await expectSent(slots.nth(0), 40);
    await expect.poll(async () => { const kept = (await keptBlocks(page))[1]; return kept?.type === "pair" && kept.photoIds.every(Boolean); }).toBe(true);

    for (const name of ["첫째 사진 빼기", "둘째 사진 빼기"]) await pair.getByRole("button", { name }).click();
    await expect(picture(pair)).toHaveCount(0);
    chooser = await choose(page, () => pair.getByRole("button", { name: "첫째 사진 고르기" }).click(), [await draw("c.jpg", 42), await draw("d.jpg", 43), await draw("e.jpg", 44)]);
    expect(chooser.isMultiple()).toBe(true);
    await expectSent(slots.nth(0), 42);
    await expectSent(slots.nth(1), 43);
    await expect(page.getByText("여기에는 두 장까지라서 앞의 두 장만 넣었어요")).toBeVisible();
    await expectKinds(page, "글", "사진 두 장");
  });

  test("로그인이 풀리면 새 탭에서 로그인하고 돌아와 다시 보낸다. 고른 사진은 그대로 있다", async ({ page }) => {
    await writeTexts(page, "밤새 쓴 글");
    await page.context().clearCookies();
    await choose(page, () => tool(page, "사진").click(), [await draw("a.jpg", 40), await draw("b.jpg", 41)]);
    const failed = [block(page, 2), block(page, 3)] as const;
    for (const each of failed) await expect(each.getByText("로그인이 풀렸어요. 새 탭에서 로그인한 뒤, 여기로 돌아와 ‘다시 시도’를 눌러 주세요.")).toBeVisible();

    // 이 화면을 떠나면 사진을 잃으므로 묻는다.
    const asked = page.waitForEvent("dialog");
    await page.evaluate(() => void setTimeout(() => location.reload()));
    const dialog = await asked;
    expect(dialog.type()).toBe("beforeunload");
    await dialog.dismiss();

    const [tab] = await Promise.all([page.context().waitForEvent("page"), failed[0].getByRole("link", { name: "로그인" }).click()]);
    await mockBrowserServices(tab);
    // 새 탭이 /write로 가면 두 탭이 보관본 하나를 함께 쓰게 된다.
    await expect(tab).toHaveURL("/login?next=/");
    await tab.getByLabel("아이디").fill(e2eAccount.id);
    await tab.getByLabel("비밀번호").fill(e2eAccount.password);
    await tab.getByRole("button", { name: "로그인" }).click();
    await expect(tab).toHaveURL("/");
    await tab.close();

    await expect(page).toHaveURL("/write");
    await expect(text(block(page, 1))).toHaveText("밤새 쓴 글");
    for (const each of failed) await each.getByRole("button", { name: "다시 시도" }).click();
    await expectSent(failed[0], 40);
    await expectSent(failed[1], 41);
    await expect(publish(page)).toBeEnabled();
  });

  test("올라가지 못한 사진은 보관할 수 없다. 자리와 설명은 남기고 다시 고르게 한다", async ({ page }) => {
    const photos = await holdPhotos(page);
    await choose(page, () => tool(page, "사진").click(), [await draw("a.jpg", 40)]);
    await (await photos.take()).abort("internetdisconnected");
    await caption(block(page, 2)).fill("창가");
    page.once("dialog", (dialog) => void dialog.accept());
    await page.reload();
    await expect(page.getByText("쓰던 글을 이어서 쓰고 있어요")).toBeVisible();
    await expect(caption(block(page, 2))).toHaveValue("창가");
    await expect(block(page, 2).getByRole("button", { name: "사진 고르기" })).toBeVisible();
    await expect(publish(page)).toBeDisabled();
  });

  test("올리는 중에 새로고침하면 브라우저가 한 번 묻는다", async ({ page }) => {
    const photos = await holdPhotos(page);
    await writeTexts(page, "글");
    await choose(page, () => tool(page, "사진").click(), [await draw("a.jpg", 40)]);
    const sending = await photos.take();
    const asked = page.waitForEvent("dialog");
    // page.reload()는 취소된 새로고침을 끝까지 기다린다.
    await page.evaluate(() => void setTimeout(() => location.reload()));
    const dialog = await asked;
    expect(dialog.type()).toBe("beforeunload");
    await dialog.dismiss();
    await expect(text(block(page, 1))).toHaveText("글");
    await sending.continue();
    await expectSent(block(page, 2), 40);
    // 다 올라갔으면 묻지 않는다.
    page.once("dialog", (unexpected) => {
      pageErrors.push(new Error(`묻지 않아야 한다: ${unexpected.type()}`));
      void unexpected.accept();
    });
    await page.reload();
    await expectSent(block(page, 2), 40);
  });

  test("다시 보낼 수 있는 사진이 남아 있을 때도, 고른 사진을 잃기 전에 묻는다", async ({ page }) => {
    const photos = await holdPhotos(page);
    await choose(page, () => tool(page, "사진").click(), [await draw("a.jpg", 40)]);
    await (await photos.take()).abort("internetdisconnected");
    await expect(block(page, 2).getByRole("button", { name: "다시 시도" })).toBeVisible();
    const asked = page.waitForEvent("dialog");
    await page.evaluate(() => void setTimeout(() => location.reload()));
    const dialog = await asked;
    expect(dialog.type()).toBe("beforeunload");
    await dialog.dismiss();
    await block(page, 2).getByRole("button", { name: "다시 시도" }).click();
    await (await photos.take()).continue();
    await expectSent(block(page, 2), 40);
  });

  test("목록에서 들어와서 올리는 중에 뒤로 가도 한 번 묻는다", async ({ page, browserName }) => {
    const photos = await holdPhotos(page);
    await page.goto("/");
    await page.getByRole("link", { name: "글쓰기" }).first().click();
    await writeTexts(page, "글");
    await choose(page, () => tool(page, "사진").click(), [await draw("a.jpg", 40)]);
    const sending = await photos.take();
    const asked = page.waitForEvent("dialog");
    await page.evaluate(() => void setTimeout(() => history.back()));
    const dialog = await asked;
    expect(dialog.type()).toBe("beforeunload");
    await dialog.dismiss();
    await expect(page).toHaveURL("/write");
    await expect(text(block(page, 1))).toHaveText("글");
    if (browserName === "webkit") {
      // 사파리는 묻기도 전에 보내던 것을 멈춘다. 남기로 했으면 다시 보낼 수 있다.
      await block(page, 2).getByRole("button", { name: "다시 시도" }).click();
      await (await photos.take()).continue();
    } else {
      await sending.continue();
    }
    await expectSent(block(page, 2), 40);
    // 다 올라갔으면 묻지 않고 돌아간다.
    page.once("dialog", (unexpected) => {
      pageErrors.push(new Error(`묻지 않아야 한다: ${unexpected.type()}`));
      void unexpected.accept();
    });
    await page.evaluate(() => void setTimeout(() => history.back()));
    await expect(page).toHaveURL("/");
  });
});

/* ---------- 이어 쓰기 ---------- */

test.describe("이어 쓰기", () => {
  test.beforeEach(({ page }) => login(page));

  test("쓰다가 새로고침하면 그대로 이어진다. '비우고 새로 쓰기'로 새로 시작한다", async ({ page }) => {
    await open(page);
    await expect(page.getByText("쓰던 글을 이어서 쓰고 있어요")).toHaveCount(0);
    await title(page).fill("성수동 산책");
    await writeTexts(page, "첫 줄");
    await tool(page, "소제목").click();
    await page.keyboard.type("돌아오는 길");
    await tool(page, "구분선").click();
    await choose(page, () => tool(page, "사진").click(), [await draw("a.jpg", 40)]);
    await expectSent(block(page, 4), 40);
    // 1초를 기다리지 않고 떠나도 마지막 글자까지 남는다.
    await caption(block(page, 4)).fill("창가");
    await page.reload();

    await expect(page.getByText("쓰던 글을 이어서 쓰고 있어요")).toBeVisible();
    await expect(title(page)).toHaveValue("성수동 산책");
    await expectKinds(page, "글", "소제목", "구분선", "사진");
    await expect(text(page)).toHaveText("첫 줄");
    await expect(heading(page)).toHaveValue("돌아오는 길");
    await expect(caption(page)).toHaveValue("창가");
    await expectSent(block(page, 4), 40);
    await expect(publish(page)).toBeEnabled();

    const empty = page.getByRole("button", { name: "비우고 새로 쓰기" });
    const dialog = page.getByRole("dialog", { name: "쓰던 글을 비울까요?" });
    await empty.click();
    await dialog.getByRole("button", { name: "취소" }).click();
    await expect(title(page)).toHaveValue("성수동 산책");
    await expect(empty).toBeFocused();
    await empty.click();
    await dialog.getByRole("button", { name: "비우기" }).click();
    await expect(title(page)).toHaveValue("");
    await expect(title(page)).toBeFocused();
    await expectKinds(page, "글");
    await expect(text(page)).toHaveText("");
    await expect(page.getByText("쓰던 글을 이어서 쓰고 있어요")).toHaveCount(0);
    expect(await readDraft(page)).toBeNull();
    await page.reload();
    await expect(title(page)).toHaveValue("");
    await expect(page.getByText("쓰던 글을 이어서 쓰고 있어요")).toHaveCount(0);
    // 새로 시작한 뒤에도 이어서 보관한다.
    await title(page).fill("새 글");
    await expect.poll(async () => (await readDraft(page))?.input.title).toBe("새 글");
    // 다 지우면 보관하지 않는다.
    await title(page).fill("");
    await expect.poll(() => readDraft(page)).toBeNull();
  });

  test("화면이 가려지는 순간 마지막 글자까지 보관한다", async ({ page }) => {
    await open(page);
    await writeTexts(page, "앞부분");
    // 폰은 다른 앱으로 간 화면을 알리지 않고 없애기도 한다. 1초 뒤의 보관이 먼저 오지 않게 한 번에 한다.
    const kept = await page.evaluate(async () => {
      document.execCommand("insertText", false, " 마지막 글자까지");
      await new Promise(requestAnimationFrame);
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
      return localStorage.getItem("ols-draft:new");
    });
    expect(kept).toContain("앞부분 마지막 글자까지");
  });

  test("서버가 보낸 화면에는 입력 칸이 없어서, 준비되기 전에 친 글을 잃지 않는다", async ({ page }) => {
    const html = await (await page.request.get("/write")).text();
    expect(html).toContain("post write");
    expect(html).not.toContain("contenteditable");
    expect(html).not.toMatch(/<input(?![^>]*type="hidden")|<textarea/);
  });

  for (const [name, draft] of Object.entries({
    "잘린 JSON": '{"input":{"title":"글',
    "예전 모양": JSON.stringify({ title: "글", body: "본문" }),
    "모르는 조각": JSON.stringify(draftOf({ title: "글", blocks: [{ id: "1", type: "video" } as unknown as Block] })),
  }))
    test(`망가진 보관본은 없는 것으로 보고 새 글을 연다 (${name})`, async ({ page }) => {
      await plantDraft(page, draft);
      await open(page);
      await expect(title(page)).toHaveValue("");
      await expect(page.getByText("쓰던 글을 이어서 쓰고 있어요")).toHaveCount(0);
      await writeTexts(page, "새 글");
      await expect.poll(() => keptRuns(page)).toEqual([{ text: "새 글" }]);
    });

  test("저장 공간이 꽉 차거나 막혀 있으면 한 번 알리고, 떠날 때 묻는다", async ({ page }) => {
    await page.addInitScript(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException("full", "QuotaExceededError");
      };
    });
    await open(page);
    const notice = page.getByText("이 기기에 글을 보관하지 못하고 있어요");
    await expect(notice).toHaveCount(0);
    await writeTexts(page, "보관되지 않는 글");
    await expect(notice).toBeVisible();
    await expect(publish(page)).toBeEnabled();
    const asked = page.waitForEvent("dialog");
    const leaving = page.getByRole("link", { name: "나가기" }).click();
    const dialog = await asked;
    expect(dialog.type()).toBe("beforeunload");
    await dialog.dismiss();
    await leaving;
    await expect(text(page)).toHaveText("보관되지 않는 글");
  });

  test("보관해 보기도 전에 떠나려 하면 그때 보관하고, 안 되면 묻는다", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      const { setItem } = Storage.prototype;
      Storage.prototype.setItem = () => {
        throw new DOMException("full", "QuotaExceededError");
      };
      Object.assign(window, { makeRoom: () => (Storage.prototype.setItem = setItem) });
    });
    await text(page).click();
    // 쓰고 1초가 지나기 전에 새로고침한다.
    const writeAndReload = (more: string) =>
      page.evaluate(async (words) => {
        document.execCommand("insertText", false, words);
        await new Promise(requestAnimationFrame);
        setTimeout(() => location.reload());
      }, more);
    const asked = page.waitForEvent("dialog");
    await writeAndReload("방금 쓴 글");
    const dialog = await asked;
    expect(dialog.type()).toBe("beforeunload");
    await dialog.dismiss();
    await expect(text(page)).toHaveText("방금 쓴 글");
    await expect(page.getByText("이 기기에 글을 보관하지 못하고 있어요")).toBeVisible();

    // 자리가 생겼으면 떠날 때 보관하고, 묻지 않는다.
    page.once("dialog", (unexpected) => {
      pageErrors.push(new Error(`묻지 않아야 한다: ${unexpected.type()}`));
      void unexpected.accept();
    });
    await page.evaluate(() => (window as unknown as { makeRoom(): void }).makeRoom());
    await writeAndReload(" 하나 더");
    await expect(page.getByText("쓰던 글을 이어서 쓰고 있어요")).toBeVisible();
    await expect(text(page)).toHaveText("방금 쓴 글 하나 더");
  });

  test("두 탭을 열어 두면 서로를 바꾸지 않고, 나중에 보관한 쪽이 남는다", async ({ page }) => {
    await open(page);
    await saveInAnotherTab(page, "다른 탭의 글");
    await expect(text(page)).toHaveText("");
    await writeTexts(page, "이 탭의 글");
    await expect.poll(() => keptRuns(page)).toEqual([{ text: "이 탭의 글" }]);
  });

  test("보관하지 못한다는 알림은 긴 글의 끝을 쓸 때도 보이고, 쓰는 조각을 가리지 않는다", async ({ page }) => {
    const many = Array.from({ length: 25 }, (_, n): Block => ({ id: String(n), type: "text", runs: [{ text: `${n + 1}번째 글` }] }));
    await plantDraft(page, JSON.stringify(draftOf({ title: "긴 글", blocks: many })));
    await open(page);
    await page.evaluate(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException("full", "QuotaExceededError");
      };
    });
    await text(block(page, 25)).click();
    await page.keyboard.type("에 더 쓴다");
    const notice = page.getByText("이 기기에 글을 보관하지 못하고 있어요");
    await expect(notice).toBeInViewport({ ratio: 1 });
    const onTop = (el: HTMLElement) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    };
    expect(await notice.evaluate(onTop)).toBe(true);

    // 위로 옮기며 스크롤해도 조각과 그 단추들이 알림 밑으로 들어가지 않는다.
    await grip(block(page, 25)).focus();
    for (let n = 25; n > 5; n--) await page.keyboard.press("ArrowUp");
    const moved = block(page, 5);
    await expect(text(moved)).toContainText("에 더 쓴다");
    await expect(notice).toBeInViewport({ ratio: 1 });
    const shown = (await notice.boundingBox())!;
    const bottom = shown.y + shown.height;
    await expect.poll(async () => (await moved.getByRole("button", { name: "위로" }).boundingBox())!.y).toBeGreaterThanOrEqual(bottom);
  });

  test("서버에서 사라진 사진은 알려주고, 바꾸거나 지울 때까지 올리기를 막는다", async ({ page }) => {
    const { savePhoto } = await writer(page);
    const alive = await savePhoto(50, 60);
    const gone = "Z".repeat(22);
    const kept: Block[] = [
      { id: "1", type: "photo", photoId: gone, caption: "사라진 사진" },
      { id: "2", type: "pair", photoIds: [alive, gone] },
    ];
    await plantDraft(page, JSON.stringify(draftOf({ title: "오래된 글", blocks: kept })));
    await open(page);
    await expect(block(page, 1).getByText("사진을 찾을 수 없어요")).toBeVisible();
    await expect(block(page, 2).getByText("사진을 찾을 수 없어요")).toBeVisible();
    await expect(page.getByText("찾을 수 없는 사진이 2장 있어요")).toBeVisible();
    await expect(publish(page)).toBeDisabled();

    await choose(page, () => block(page, 1).getByRole("button", { name: "다른 사진 고르기" }).click(), [await draw("b.jpg", 41)]);
    await expectSent(block(page, 1).locator(".write-slot"), 41);
    await expect(caption(block(page, 1))).toHaveValue("사라진 사진");
    await expect(publish(page)).toBeDisabled();
    await block(page, 2).getByRole("button", { name: "둘째 사진 빼기" }).click();
    await expect(publish(page)).toBeEnabled();
  });
});

/* ---------- 뒤로 가기 ---------- */

// 브라우저는 떠난 화면을 그대로 두었다가 뒤로 가면 되살린다. 그 사이에 다른 /write에서 글을 더 썼을 수 있다.
test.describe("뒤로 가기로 되살아난 화면", () => {
  let cached: Browser;
  let page: Page;
  test.beforeEach(async ({ playwright, browserName, baseURL }) => {
    test.skip(browserName !== "chromium", "화면을 되살리게 할 수 있는 시험용 브라우저는 Chromium뿐이다");
    // Playwright는 이 기능을 꺼 두고 띄우고, 평소에 쓰는 작은 Chromium(headless shell)에는 이 기능이 없다.
    cached = await playwright.chromium.launch({ channel: "chromium", ignoreDefaultArgs: ["--disable-back-forward-cache"] });
    page = await (await cached.newContext({ baseURL, locale: "ko-KR" })).newPage();
    page.on("pageerror", (error) => pageErrors.push(error));
    page.on("dialog", (dialog) => void dialog.accept());
    await mockBrowserServices(page);
    await page.addInitScript(() => addEventListener("pageshow", (event) => Object.assign(window, { revived: event.persisted })));
    await login(page);
    await page.goto("/");
  });
  test.afterEach(() => cached?.close());

  const enter = async () => {
    await page.getByRole("link", { name: "글쓰기" }).first().click();
    await expect(title(page)).toBeVisible();
  };
  const leave = async () => {
    await page.getByRole("link", { name: "나가기" }).click();
    await expect(page).toHaveURL("/");
  };
  /** 되살아난 화면에는 load가 다시 오지 않아서 page.goBack()은 끝나지 않는다. */
  const back = async (path: string) => {
    await page.evaluate(() => void setTimeout(() => history.back()));
    await expect(page).toHaveURL(path);
  };
  const expectRevived = () => page.waitForFunction(() => (window as { revived?: boolean }).revived);
  const append = async (more: string) => {
    await text(page).click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(more);
  };

  test("그 사이에 더 쓴 글을 보여주고, 거기에 이어서 보관한다", async () => {
    await enter();
    await append("처음에 쓴 글");
    await leave();
    await enter();
    await append(", 나중에 더 쓴 글");
    // 목록을 지나 처음의 /write로
    await back("/");
    await back("/write");
    await expectRevived();
    await expect(text(page)).toHaveText("처음에 쓴 글, 나중에 더 쓴 글");
    await append("!");
    await expect.poll(() => keptRuns(page)).toEqual([{ text: "처음에 쓴 글, 나중에 더 쓴 글!" }]);
  });

  // 목록을 거치지 않으면, 떠나는 화면이 마지막 글을 보관하기 조금 전에 이 화면이 되살아나기도 한다.
  for (const [name, rested] of [
    ["쉬지 않고 쓰다가", false],
    ["일부가 보관된 뒤에 더 쓰다가", true],
  ] as const)
    test(`${name} 두 화면 뒤로 바로 가도, 마지막 글자까지 이어 쓴다`, async () => {
      // beforeunload를 보내지 않는 브라우저도 있다. 그러면 떠나는 화면은 pagehide에서야 보관한다.
      await page.addInitScript(() => addEventListener("beforeunload", (event) => event.stopImmediatePropagation(), true));
      await enter();
      await append("처음에 쓴 글");
      await leave();
      await enter();
      let written = "처음에 쓴 글, 나중에 더 쓴 글";
      await append(", 나중에 더 쓴 글");
      if (rested) {
        await expect.poll(() => keptRuns(page)).toEqual([{ text: written }]);
        await page.keyboard.type(", 그리고 마지막 말");
        written += ", 그리고 마지막 말";
      }
      await page.evaluate(() => void setTimeout(() => history.go(-2)));
      await expectRevived();
      await expect(text(page)).toHaveText(written);
      await append("!");
      await expect.poll(() => keptRuns(page)).toEqual([{ text: `${written}!` }]);
    });

  test("되살아난 뒤에 고치기 시작했으면, 다른 탭이 보관해도 쓰던 글을 바꾸지 않는다", async () => {
    await enter();
    await append("쓰던 글");
    await leave();
    await back("/write");
    await expectRevived();
    await append("에 이어서");
    await saveInAnotherTab(page, "다른 탭의 글");
    await expect(text(page)).toHaveText("쓰던 글에 이어서");
  });

  test("그 사이에 보관본이 없어졌으면 빈 글로 시작하고, 지운 글을 되살리지 않는다", async () => {
    await enter();
    await append("이미 올린 글");
    await leave();
    await enter();
    await page.getByRole("button", { name: "비우고 새로 쓰기" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "비우기" }).click();
    await expect(text(page)).toHaveText("");
    await back("/");
    await back("/write");
    await expectRevived();
    await expect(text(page)).toHaveText("");
    await expect(page.getByText("쓰던 글을 이어서 쓰고 있어요")).toHaveCount(0);
    expect(await readDraft(page)).toBeNull();
    await append("새 글");
    await expect.poll(() => keptRuns(page)).toEqual([{ text: "새 글" }]);
  });

  test("보관하지 못한 채 떠났던 화면이 되살아나도, 그 뒤에 보관한 글을 덮지 않는다", async () => {
    await enter();
    await append("보관한 글");
    await expect.poll(() => keptRuns(page)).toEqual([{ text: "보관한 글" }]);
    await page.evaluate(() => {
      const { setItem } = Storage.prototype;
      Storage.prototype.setItem = function (name, value) {
        if (!(window as { revived?: boolean }).revived) throw new DOMException("full", "QuotaExceededError");
        setItem.call(this, name, value);
      };
    });
    await append("에 보관하지 못한 말");
    await leave();
    await enter();
    await append(", 더 쓴 글");
    await back("/");
    await back("/write");
    await expectRevived();
    await expect(text(page)).toHaveText("보관한 글, 더 쓴 글");
    expect(await keptRuns(page)).toEqual([{ text: "보관한 글, 더 쓴 글" }]);
  });

  test("그 사이에 달라진 것이 없으면 떠날 때의 화면 그대로다", async () => {
    await enter();
    await append("쓰던 글");
    await title(page).evaluate((el) => el.setAttribute("data-same", "yes"));
    await leave();
    await back("/write");
    await expectRevived();
    await append("에 이어서");
    await expect.poll(() => keptRuns(page)).toEqual([{ text: "쓰던 글에 이어서" }]);
    await expect(title(page)).toHaveAttribute("data-same", "yes");
  });
});

/* ---------- 떨어뜨린 파일 ---------- */

test("파일을 떨어뜨려도 화면을 떠나지 않고, 글에도 들어가지 않는다", async ({ page }) => {
  await login(page);
  await open(page);
  await writeTexts(page, "쓰던 글");
  for (const target of [page.locator("body"), title(page), text(page), page.locator(".where")]) {
    const prevented = await target.evaluate((el) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File(["x"], "photo.png", { type: "image/png" }));
      return ["dragover", "drop"].map((type) => !el.dispatchEvent(new DragEvent(type, { dataTransfer: transfer, bubbles: true, cancelable: true })));
    });
    expect(prevented).toEqual([true, true]);
  }
  await expect(text(page)).toHaveText("쓰던 글");
  await expectKinds(page, "글");
});

test("진짜로 떨어뜨린 파일과 글", async ({ page, browserName }, info) => {
  test.skip(browserName !== "chromium", "끌어다 놓기 신호는 Chromium에만 보낼 수 있다");
  await login(page);
  await open(page);
  await writeTexts(page, "쓰던 글");
  const file = info.outputPath("photo.jpg");
  await sharp({ create: { width: 40, height: 60, channels: 3, background: "#468" } }).jpeg().toFile(file);
  const drag = await page.context().newCDPSession(page);
  const box = (await text(page).boundingBox())!;
  const drop = async (at: { x: number; y: number }, data: { items: { mimeType: string; data: string }[]; files?: string[] }) => {
    for (const type of ["dragEnter", "dragOver", "drop"] as const)
      await drag.send("Input.dispatchDragEvent", { type, ...at, data: { ...data, dragOperationsMask: 1 } });
  };
  for (const at of [{ x: 5, y: 5 }, { x: box.x + 20, y: box.y + 20 }]) await drop(at, { items: [], files: [file] });
  await expect(page).toHaveURL("/write");
  await expect(text(page)).toHaveText("쓰던 글");

  // 다른 곳에서 끌어 온 글은 붙여넣기처럼 굵게와 줄바꿈만 남는다.
  await drop({ x: box.x + box.width - 20, y: box.y + box.height / 2 }, { items: [{ mimeType: "text/html", data: '<i>끌어 온</i> <b>글</b><img src="https://example.com/a.png">' }] });
  await expect.poll(() => keptRuns(page)).toEqual([{ text: "쓰던 글끌어 온 " }, { text: "글", bold: true }]);
  await expect(text(page).locator("img, i")).toHaveCount(0);
});

/* ---------- 폰 ---------- */

test("360px에서 옆으로 넘치지 않고, 손가락으로 누를 만큼 크다", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone만");
  await login(page);
  const { savePhoto } = await writer(page);
  const ids = [await savePhoto(400, 300), await savePhoto(300, 400), await savePhoto(300, 300)] as const;
  const kept: Block[] = [
    { id: "1", type: "text", runs: [{ text: `${"가".repeat(200)} ${"longword".repeat(20)}` }] },
    { id: "2", type: "photo", photoId: ids[0], caption: "창가 자리에서" },
    { id: "3", type: "pair", photoIds: [ids[1], ids[2]] },
    { id: "4", type: "heading", text: "돌아오는 길에 들른 조금 긴 이름의 가게" },
    { id: "5", type: "divider" },
    { id: "6", type: "pair", photoIds: ["", ""] },
  ];
  await plantDraft(page, JSON.stringify(draftOf({ title: "아주 긴 제목을 쓰는 날도 있어서 제목이 길어졌어요", blocks: kept })));
  await open(page);
  await expect(picture(block(page, 3))).toHaveCount(2);

  const check = async () => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    const small = await page.locator("button, a, input, textarea, [contenteditable]").evaluateAll((list) =>
      list.flatMap((el) => {
        if (!el.checkVisibility({ visibilityProperty: true })) return [];
        const { width, height } = el.getBoundingClientRect();
        // 보이는 크기보다 넓게 눌리는 단추는 ::after가 그 자리를 채운다.
        const after = getComputedStyle(el, "::after");
        const tall = Math.max(height, parseFloat(after.height) || 0);
        const wide = Math.max(width, parseFloat(after.width) || 0);
        const name = el.getAttribute("aria-label") ?? el.textContent;
        const problems = [];
        if (tall < 44 || wide < 44) problems.push(`${name}: ${wide}×${tall}`);
        // 아이폰은 16px보다 작은 칸에 적기 시작하면 화면을 확대한다. radio에는 적을 글자가 없다.
        if (el.matches("input:not([type=radio]), textarea, [contenteditable]") && parseFloat(getComputedStyle(el).fontSize) < 16) problems.push(`${name}: 작은 글자`);
        return problems;
      }),
    );
    expect(small).toEqual([]);
  };
  await check();
  // 고른 조각의 단추들과, 지울지 묻는 줄
  await caption(block(page, 2)).click();
  await check();
  await block(page, 2).getByRole("button", { name: "지우기" }).tap();
  await check();
  await page.getByRole("alertdialog").getByRole("button", { name: "취소" }).tap();
  await page.getByRole("button", { name: "비우고 새로 쓰기" }).tap();
  await check();
  await page.getByRole("dialog").getByRole("button", { name: "취소" }).tap();

  // 맨 아래 조각까지 스크롤하면 아래의 단추 줄에 가리지 않는다.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const last = async () => { const box = (await block(page, 6).boundingBox())!; return box.y + box.height; };
  const bar = (await tools(page).boundingBox())!;
  await expect.poll(last).toBeLessThanOrEqual(bar.y);
});

/* ---------- 틀 ---------- */

test("글 화면과 같은 자리: 날짜, 제목, 본문의 왼쪽과 폭이 같은 글을 읽을 때와 1px 안", async ({ page }, info) => {
  const { savePost } = await writer(page);
  const id = await savePost({ title: "겨울 바다에서 노을 보기", weather: "clear", temp: 2, song: null, blocks: [{ id: "t", type: "text", runs: [{ text: "바다를 봤다." }] }] });
  const measure = (selectors: string[]) => page.evaluate((list) => list.map((one) => { const { x, y, width } = document.querySelector(one)!.getBoundingClientRect(); return { x, y, width }; }), selectors);
  await page.goto(`/post/${id}`);
  await expect(page.locator(".post-shell .name")).toBeVisible();
  const reading = await measure([".post-shell .date > span", ".post-shell .date .mark", ".post-shell .where b", ".post-shell .name", ".post-shell .body"]);
  await page.goto(`/post/${id}/edit`);
  await expect(title(page)).toBeVisible();
  const writing = await measure([".write .date button", ".write .date .mark", ".write .where b", ".write .name", ".write .body"]);
  const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(1);
  for (const [i, { x, y, width }] of writing.entries()) {
    // 장소는 앞의 ▾만큼 오른쪽으로 밀린다.
    if (i !== 2) near(x, reading[i]!.x);
    if (i !== 2) near(width, reading[i]!.width);
    // 본문 위에는, PC에서는 제목 위에도 노래 칸이 있다.
    if (i < (info.project.name === "phone" ? 4 : 3)) near(y, reading[i]!.y);
  }
});

test("날짜를 누르면 달력이 펼쳐지고, 글이 있는 날에는 그날의 날씨 표시가 있다", async ({ page }) => {
  const { savePost } = await writer(page);
  await savePost({ title: "눈 온 날", date: "2026-11-03", weather: "snow" });
  const own = await savePost({ title: "고칠 글", date: "2026-11-05", weather: "rain" });
  const day = (name: RegExp) => panel(page).getByRole("button", { name });
  await open(page);
  await page.getByRole("button", { name: /^날짜 고르기, \d+월$/ }).click();
  await pickDate(page, "2026-11-04");
  // 고르면 접히고, 누른 단추로 초점이 돌아온다.
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "날짜 고르기, 11월" })).toBeFocused();
  await unfold(page, "day");
  await expect(day(/^11월 3일, 글이 있어요$/).locator(".mark")).toHaveAttribute("data-weather", "snow");
  await expect(day(/^11월 5일, 글이 있어요$/).locator(".mark")).toHaveAttribute("data-weather", "rain");
  await expect(day(/^11월 6일$/).locator(".mark")).toHaveCount(0);

  // 고치는 글은 뺀다.
  await page.goto(`/post/${own}/edit`);
  await unfold(page, "day");
  await expect(day(/^11월 5일$/)).toHaveAttribute("aria-pressed", "true");
  await expect(day(/^11월 3일, 글이 있어요$/)).toBeVisible();
});

test("Escape는 펼친 칸을 닫고 누른 단추로 초점이 돌아간다. 한 번에 하나만 펼친다", async ({ page }) => {
  await login(page);
  await open(page);
  for (const [which, name] of [["day", "날짜"], ["place", "장소"], ["sky", "날씨"]] as const) {
    await opener(page, which).focus();
    await page.keyboard.press("Enter");
    await expect(panel(page)).toHaveCount(1);
    await expect(page.getByRole("region", { name, exact: true })).toBeVisible();
    expect(await panel(page).evaluate((el) => el.contains(document.activeElement))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
    await expect(opener(page, which)).toBeFocused();
  }
  await opener(page, "day").click();
  await opener(page, "sky").click();
  await expect(panel(page)).toHaveCount(1);
  await opener(page, "sky").click();
  await expect(panel(page)).toHaveCount(0);
});

test("게시판을 키보드로 고른다. Escape로 닫으면 그대로다", async ({ page }) => {
  await login(page);
  await open(page);
  const menu = page.getByRole("menu", { name: "게시판" });
  await expect(boardButton(page)).toHaveText("데이트");
  await boardButton(page).focus();
  await page.keyboard.press("Enter");
  await expect(menu.getByRole("menuitemradio", { name: "데이트" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(boardButton(page)).toBeFocused();
  await expect(boardButton(page)).toHaveText("데이트");
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(boardButton(page)).toHaveText("일상");
  await expect(boardButton(page)).toBeFocused();
  // 다른 곳을 누르면 닫힌다.
  await boardButton(page).click();
  await expect(menu).toBeVisible();
  await title(page).click();
  await expect(menu).toHaveCount(0);
});

test("제목은 길면 줄이 늘고, Enter나 붙여넣은 줄바꿈은 들어가지 않는다", async ({ page }) => {
  await login(page);
  await open(page);
  const height = () => title(page).evaluate((el) => el.getBoundingClientRect().height);
  const one = await height();
  await title(page).pressSequentially("가나");
  await page.keyboard.press("Enter");
  await expect(title(page)).toHaveValue("가나");
  await title(page).evaluate((el: HTMLTextAreaElement) => document.execCommand("insertText", false, " 다라\n마바") || el);
  await expect(title(page)).toHaveValue("가나 다라 마바");
  await title(page).fill("긴 제목 ".repeat(8));
  expect(await height()).toBeGreaterThan(one * 1.8);
  // 잘린 글자가 없다.
  expect(await title(page).evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
});

test("보관되면 '이 기기에 보관됨'이 보인다", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "폰에는 자리가 없어서 없다");
  await login(page);
  await open(page);
  const kept = page.getByText("이 기기에 보관됨");
  await expect(kept).toBeHidden();
  await title(page).fill("첫 글");
  await expect(kept).toBeVisible();
});
