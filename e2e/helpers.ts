import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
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

/** 브라우저가 직접 받는 바깥 자원(지도 스타일, 유튜브)을 가짜로 바꾼다. 화면을 열기 전에 부른다. */
export async function mockBrowserServices(page: Page) {
  await page.route("https://tiles.openfreemap.org/styles/**", (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  );
  await page.route("https://www.youtube.com/iframe_api*", (route) =>
    route.fulfill({ path: fakeYouTube, contentType: "text/javascript" }),
  );
}
