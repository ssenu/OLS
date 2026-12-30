import { expect, test } from "@playwright/test";
import { mockBrowserServices } from "./helpers";

test.beforeEach(({ page }) => mockBrowserServices(page));

test("첫 화면이 뜨고 검색에 잡히지 않는다", async ({ page }) => {
  const res = await page.goto("/");
  expect(res!.headers()["x-robots-tag"]).toBe("noindex");
  expect(res!.headers()["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  await expect(page.getByRole("heading", { level: 1, name: "OLS" })).toBeVisible();
});

test("없는 주소는 404", async ({ request }) => expect((await request.get("/zzz")).status()).toBe(404));

test("http로 온 방문자는 같은 곳의 https로 넘기고, https와 서버 안의 요청은 그대로 받는다", async ({ request }) => {
  const visit = (path: string, scheme?: string) =>
    request.get(path, { maxRedirects: 0, headers: scheme ? { "cf-visitor": JSON.stringify({ scheme }) } : {} });
  for (const path of ["/", "/post/abc?board=daily&year=2025", "/login?next=%2Fwrite", "/photos/none.webp"]) {
    const moved = await visit(path, "http");
    expect(moved.status(), path).toBe(308);
    expect(new URL(moved.headers().location!).href, path).toBe(`https://127.0.0.1${path}`);
  }
  expect((await visit("/", "https")).status()).toBe(200);
  expect((await visit("/")).status()).toBe(200);
  expect((await visit("/api/health")).status()).toBe(200);
});
