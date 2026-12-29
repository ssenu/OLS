import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { deleteBoard, listBoards, updateBoard } from "../../src/server/boards";
import { openDb, setDb } from "../../src/server/db";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ols-db-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

test("없는 폴더는 만들고, WAL과 외래 키를 켠다", () => {
  const database = openDb(join(dir, "a", "b", "ols.db"));
  expect(database.prepare("PRAGMA journal_mode").get()).toMatchObject({ journal_mode: "wal" });
  expect(database.prepare("PRAGMA foreign_keys").get()).toMatchObject({ foreign_keys: 1 });
  database.close();
});

test("다시 열면 내용이 남아 있고 기본 게시판을 또 넣지 않는다", () => {
  const path = join(dir, "ols.db");
  const first = openDb(path);
  setDb(first);
  const [date, daily] = listBoards();
  updateBoard(date!.id, { name: "둘이서" });
  deleteBoard(daily!.id);
  first.close();

  const second = openDb(path);
  setDb(second);
  expect(listBoards().map((b) => b.name)).toEqual(["둘이서"]);
  second.close();
});
