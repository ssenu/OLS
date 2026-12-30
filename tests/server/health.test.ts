import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { GET } from "../../src/app/api/health/route";
import { db } from "../../src/server/db";
import { testEnv } from "./api-helpers";

const dir = mkdtempSync(join(tmpdir(), "ols-health-"));
const dataDir = join(dir, "data");
/** 관리자(root)는 읽기 전용이어도 쓸 수 있고, Windows는 폴더의 읽기 전용을 알려 주지 않는다. */
const isRoot = process.getuid?.() === 0;
const isWindows = process.platform === "win32";

const log = vi.spyOn(console, "error").mockImplementation(() => {});
beforeAll(() => void Object.assign(process.env, testEnv, { OLS_DATA_DIR: dataDir }));
beforeEach(() => void log.mockClear());
afterEach(() => expect(GET().status).toBe(200));
afterAll(() => {
  db().close();
  rmSync(dir, { recursive: true, force: true });
});

async function expectBroken() {
  const broken = GET();
  expect(broken.status).toBe(503);
  // 누구나 볼 수 있는 답이라서 까닭은 서버의 기록에만 남긴다.
  expect(await broken.json()).toEqual({ ok: false });
  expect(log).toHaveBeenCalledOnce();
}

test("데이터 폴더를 만들 수 없으면 503, 만들 수 있게 되면 200", async () => {
  // 폴더가 있어야 할 자리에 파일이 있다.
  writeFileSync(dataDir, "");
  await expectBroken();

  rmSync(dataDir);
  const fine = GET();
  expect(fine.status).toBe(200);
  expect(await fine.json()).toEqual({ ok: true });
});

test.skipIf(isRoot)("데이터베이스를 읽을 수만 있으면 503", async () => {
  const file = join(dataDir, "ols.db");
  chmodSync(file, 0o444);
  await expectBroken();
  chmodSync(file, 0o644);
});

test.skipIf(isRoot || isWindows).each(["", "photos"])("폴더에 쓸 수 없으면 503: data/%s", async (name) => {
  const folder = join(dataDir, name);
  mkdirSync(folder, { recursive: true });
  chmodSync(folder, 0o555);
  await expectBroken();
  chmodSync(folder, 0o755);
});

test.skipIf(isRoot)("사진 폴더가 없는 것은 괜찮고, 있는데 쓸 수 없으면 503", async () => {
  const photos = join(dataDir, "photos");
  rmSync(photos, { recursive: true, force: true });
  expect(GET().status).toBe(200);
  // Windows에서도 볼 수 있게 폴더 대신 읽기 전용 파일을 둔다.
  writeFileSync(photos, "");
  chmodSync(photos, 0o444);
  await expectBroken();
  chmodSync(photos, 0o644);
  rmSync(photos);
});
