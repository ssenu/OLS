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
