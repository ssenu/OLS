import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { deleteBoard, listBoards, updateBoard } from "../../src/server/boards";
import { openDb, setDb, transaction } from "../../src/server/db";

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

test("되돌리기까지 실패해도 처음 오류를 알린다", () => {
  const database = openDb(":memory:");
  const work = () => {
    // 디스크가 가득 찬 것 같은 오류에서는 SQLite가 먼저 되돌려 놓는다.
    database.exec("ROLLBACK");
    throw new Error("디스크가 가득 찼어요");
  };
  expect(() => transaction(database, work)).toThrow("디스크가 가득 찼어요");
  expect(transaction(database, () => "다음 것")).toBe("다음 것");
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
