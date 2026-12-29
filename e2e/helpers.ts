import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";

const fakeYouTube = fileURLToPath(new URL("./fake-youtube.js", import.meta.url));

/** 브라우저가 직접 받는 바깥 자원(지도 스타일, 유튜브)을 가짜로 바꾼다. 화면을 열기 전에 부른다. */
export async function mockBrowserServices(page: Page) {
  await page.route("https://tiles.openfreemap.org/styles/**", (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  );
  await page.route("https://www.youtube.com/iframe_api*", (route) =>
    route.fulfill({ path: fakeYouTube, contentType: "text/javascript" }),
  );
}
