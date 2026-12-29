import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { resetData } from "../../e2e/helpers";

test("resetData는 .e2e-data가 아닌 폴더를 건드리지 않는다", () => {
  const dir = mkdtempSync(join(tmpdir(), "ols-reset-"));
  try {
    for (const other of [dir, join(dir, ".e2e-data"), "data", "./data", ".e2e-data/..", ""]) {
      expect(() => resetData(other)).toThrow(".e2e-data");
    }
    expect(existsSync(join(dir, "ols.db"))).toBe(false);
    expect(existsSync(join(dir, ".e2e-data"))).toBe(false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
