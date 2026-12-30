import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, expect, test } from "vitest";

const dir = mkdtempSync(join(tmpdir(), "ols-standalone-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("빌드 결과에서 .env만 지우고, 빌드가 끝나면 저절로 돈다", () => {
  for (const name of [".env", ".env.production", "server.js", "package.json"]) writeFileSync(join(dir, name), "");
  execFileSync(process.execPath, [fileURLToPath(new URL("../../scripts/drop-env.mjs", import.meta.url)), dir]);
  expect(readdirSync(dir).sort()).toEqual(["package.json", "server.js"]);

  const { scripts } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { scripts: Record<string, string> };
  expect(scripts.postbuild).toBe("node scripts/drop-env.mjs .next/standalone");
});
