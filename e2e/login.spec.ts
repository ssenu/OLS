import { expect, test } from "@playwright/test";
import { e2eAccount, login, mockBrowserServices, showRecent } from "./helpers";

test.beforeEach(({ page }) => mockBrowserServices(page));

// 서버는 연달아 틀린 횟수를 세므로, 일부러 틀리는 시험은 여기 한 번뿐이고 곧바로 성공한다.
test("로그인하면 첫 화면으로, 로그아웃하면 다시 작은 로그인", async ({ page }) => {
  await page.goto("/");
  await showRecent(page);
  const link = page.getByRole("link", { name: "로그인" });
  await expect(link).toHaveCSS("font-size", "11px");
  await link.click();

  await page.getByLabel("아이디").fill(e2eAccount.id);
  await page.getByLabel("비밀번호").fill("wrong-password");
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page.getByText("아이디나 비밀번호가 맞지 않아요")).toBeVisible();
  await expect(page).toHaveURL("/login");

  await page.getByLabel("비밀번호").fill(e2eAccount.password);
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page).toHaveURL("/");

  await showRecent(page);
  const logout = page.getByRole("button", { name: "로그아웃" });
  await expect(logout).toHaveCSS("font-size", "11px");
  await logout.click();
  await expect(link).toBeVisible();
  await page.reload();
  await showRecent(page);
  await expect(link).toBeVisible();
});

test("로그인한 사람이 /login을 열면 next로 바로 간다", async ({ page }) => {
  await login(page);
  await page.goto("/login");
  await expect(page).toHaveURL("/");
  await showRecent(page);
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

test("로그인과 없는 화면도 하늘빛 유리 위에 있고, 첫 화면으로 돌아가는 길이 있다", async ({ page }) => {
  for (const path of ["/login", "/zzz"]) {
    await page.goto(path);
    const back = page.getByRole("link", { name: "첫 화면으로 가기" });
    await expect(back).toBeVisible();
    const paper = (await page.locator(".plain-paper").boundingBox())!;
    const { width } = page.viewportSize()!;
    // 가운데에 있고, 글자가 화면 끝에 붙지 않는다.
    expect(Math.abs(paper.x * 2 + paper.width - width), path).toBeLessThanOrEqual(1);
    expect((await page.locator(".plain h1").boundingBox())!.x - paper.x, path).toBeGreaterThanOrEqual(16);
    for (const target of await page.locator(".plain :is(a, button, input)").all()) {
      expect((await target.boundingBox())!.height, `${path} ${await target.evaluate((el) => el.outerHTML)}`).toBeGreaterThanOrEqual(44);
    }
    await back.click();
    await expect(page).toHaveURL("/");
  }
});
