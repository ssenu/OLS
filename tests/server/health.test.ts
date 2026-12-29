import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { GET } from "../../src/app/api/health/route";
import { db } from "../../src/server/db";
import { testEnv } from "./api-helpers";

const dir = mkdtempSync(join(tmpdir(), "ols-health-"));
const dataDir = join(dir, "data");
beforeAll(() => void Object.assign(process.env, testEnv, { OLS_DATA_DIR: dataDir }));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("데이터 폴더를 쓸 수 없으면 503, 쓸 수 있게 되면 200", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  // 폴더가 있어야 할 자리에 파일이 있다.
  writeFileSync(dataDir, "");
  const broken = GET();
  expect(broken.status).toBe(503);
  // 누구나 볼 수 있는 답이라서 까닭은 서버의 기록에만 남긴다.
  expect(await broken.json()).toEqual({ ok: false });
  expect(log).toHaveBeenCalledOnce();

  rmSync(dataDir);
  const fine = GET();
  expect(fine.status).toBe(200);
  expect(await fine.json()).toEqual({ ok: true });
  db().close();
});
