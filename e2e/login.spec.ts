import { expect, test } from "@playwright/test";
import { e2eAccount, expectThick, login, mockBrowserServices, resetData, writer } from "./helpers";

test.beforeEach(({ page }) => mockBrowserServices(page));
test.afterAll(() => resetData());

// 서버는 연달아 틀린 횟수를 세므로, 일부러 틀리는 시험은 여기 한 번뿐이고 곧바로 성공한다.
test("로그인하면 첫 화면으로, 로그아웃하면 다시 로그인", async ({ page }) => {
  await page.goto("/");
  const link = page.getByRole("link", { name: "로그인" });
  await link.click();

  await page.getByLabel("아이디").fill(e2eAccount.id);
  await page.getByLabel("비밀번호").fill("wrong-password");
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page.getByText("아이디나 비밀번호가 맞지 않아요")).toBeVisible();
  await expect(page).toHaveURL("/login");

  await page.getByLabel("비밀번호").fill(e2eAccount.password);
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page).toHaveURL("/");

  const logout = page.getByRole("button", { name: "로그아웃" });
  await logout.click();
  await expect(link).toBeVisible();
  await page.reload();
  await expect(link).toBeVisible();
});

test("로그인한 사람이 /login을 열면 next로 바로 간다", async ({ page }) => {
  await login(page);
  await page.goto("/login");
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("button", { name: "로그아웃" })).toBeVisible();

  await page.goto("/login?next=%2F%3Ffrom%3Dlogin");
  await expect(page).toHaveURL("/?from=login");
  await page.goto("/login?next=%2F%2Fevil.example");
  await expect(page).toHaveURL("/");

  // 한글 주소도 옮겨 갈 수 있다 (없는 화면이라 404).
  const res = await page.goto("/login?next=%2F%EC%9A%B0%EB%A6%AC");
  expect(res!.status()).toBe(404);
  await expect(page).toHaveURL("/%EC%9A%B0%EB%A6%AC");
});

test("로그인: 가운데 한 줄에 OLS, 아이디, 비밀번호, 검은 단추. OLS는 첫 화면으로 간다", async ({ page }) => {
  await page.goto("/login");
  const logo = page.getByRole("link", { name: "첫 화면으로" });
  const button = page.getByRole("button", { name: "로그인" });
  const parts = [logo, page.getByLabel("아이디"), page.getByLabel("비밀번호"), button];
  const boxes = await Promise.all(parts.map(async (part) => (await part.boundingBox())!));
  const { width } = page.viewportSize()!;
  for (const [index, box] of boxes.entries()) {
    expect(box.height).toBeGreaterThanOrEqual(44);
    if (index > 0) {
      expect(box.y).toBeGreaterThanOrEqual(boxes[index - 1]!.y + boxes[index - 1]!.height);
      // 칸과 단추는 폭이 같고 가운데에 있다.
      expect(Math.abs(box.x * 2 + box.width - width)).toBeLessThanOrEqual(1);
      expect(Math.abs(box.width - boxes[1]!.width)).toBeLessThanOrEqual(1);
    }
  }
  for (const field of [parts[1]!, parts[2]!]) {
    await expect(field).toHaveCSS("border-bottom-width", "4px");
    await expect(field).toHaveCSS("border-bottom-color", "rgb(0, 0, 0)");
    await expect(field).toHaveCSS("border-top-width", "0px");
  }
  await expect(button).toBeEnabled();
  await expect(button).toHaveCSS("background-color", "rgb(0, 0, 0)");
  await expect(button).toHaveCSS("color", "rgb(255, 255, 255)");
  await logo.click();
  await expect(page).toHaveURL("/");
});

test("없는 화면은 굵은 검은 테두리 안에 있고, 첫 화면으로 돌아가는 길이 있다", async ({ page }) => {
  await page.goto("/zzz");
  const back = page.getByRole("link", { name: "첫 화면으로 가기" });
  await expectThick(page.locator(".plain-paper"));
  expect((await back.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await back.click();
  await expect(page).toHaveURL("/");
});

test("어느 화면에도 다섯 색 밖의 색이 없다", async ({ page }) => {
  const { savePhoto, savePost } = await writer(page);
  const id = await savePost({ title: "겨울 바다", weather: "snow", temp: 2, blocks: [{ id: "1", type: "text", runs: [{ text: "바다를 봤다." }] }, { id: "2", type: "photo", photoId: await savePhoto(60, 40), caption: "바다" }] });
  const strange = () =>
    page.evaluate(() => {
      const known = ["0, 0, 0", "255, 255, 255", "107, 107, 107", "196, 196, 196", "239, 239, 239"];
      const found = new Set<string>();
      for (const el of document.querySelectorAll("body, body *")) {
        // 사진과 유튜브, 글쓰기의 지도에는 다른 색이 있다.
        if (el.closest("img, iframe, .write-map, nextjs-portal") || !el.checkVisibility({ visibilityProperty: true })) continue;
        for (const part of ["", "::before", "::after"]) {
          const style = getComputedStyle(el, part || null);
          if (part && style.content === "none") continue;
          const colors = [["color", style.color], ["background", style.backgroundColor], ["image", style.backgroundImage.replace(/^url.*/, "none")]];
          for (const side of ["Top", "Right", "Bottom", "Left"] as const) if (parseFloat(style[`border${side}Width`]) > 0) colors.push(["border", style[`border${side}Color`]]);
          if (el instanceof SVGElement) colors.push(["fill", style.fill], ["stroke", style.stroke]);
          for (const [color] of style.boxShadow.matchAll(/rgba?\([^)]*\)/g)) colors.push(["shadow", color]);
          for (const [name, color] of colors as [string, string][]) {
            const rgb = /^rgba?\((\d+, \d+, \d+)(?:, ([\d.]+))?\)$/.exec(color);
            if (color === "none" || rgb?.[2] === "0" || (rgb && known.includes(rgb[1]!))) continue;
            found.add(`${el.tagName}.${el.getAttribute("class")}${part} ${name} ${color}`);
          }
        }
      }
      return [...found];
    });
  const visit = async (path: string, ready: string) => {
    await page.goto(path);
    await expect(page.locator(ready).first()).toBeVisible();
    expect(await strange(), path).toEqual([]);
  };
  await visit("/", ".rows .item");
  await visit(`/post/${id}`, ".post .col");
  await visit("/write", "#info-title");
  await visit(`/post/${id}/edit`, ".write-slot img");
  await visit("/manage", ".manage-row");
  await page.getByRole("button", { name: "여행 삭제" }).or(page.getByRole("button", { name: "일상 삭제" })).first().click();
  await expect(page.locator(".manage-confirm, .manage-problem").first()).toBeVisible();
  expect(await strange(), "관리에서 묻는 창").toEqual([]);
  await visit("/zzz", ".plain-paper");
  await page.context().clearCookies();
  await visit("/login", "form");
});
