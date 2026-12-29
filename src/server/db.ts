import { randomInt } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { env } from "./env";

/** 처음 설치할 때 있는 게시판. 순서대로 놓인다. */
export const DEFAULT_BOARDS = [
  { slug: "date", name: "데이트", showPins: true },
  { slug: "daily", name: "일상", showPins: false },
] as const;

const SCHEMA = `
CREATE TABLE boards (id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL UNIQUE, position INTEGER NOT NULL, show_pins INTEGER NOT NULL);
CREATE TABLE photos (id TEXT PRIMARY KEY, width INTEGER NOT NULL, height INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE posts (id TEXT PRIMARY KEY, board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE RESTRICT, title TEXT NOT NULL,
  date TEXT NOT NULL, time TEXT NOT NULL, weather TEXT, temp INTEGER, place_name TEXT, lat REAL, lng REAL,
  song TEXT, blocks TEXT NOT NULL, cover_photo_id TEXT, author TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX posts_order ON posts (date DESC, created_at DESC, id DESC);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

export function newId(length = 10): string {
  return Array.from({ length }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
}

/** 여러 줄을 바꿀 때 모두 되거나 모두 안 되게 한다. */
export function transaction<T>(database: DatabaseSync, work: () => T): T {
  database.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    database.exec("COMMIT");
    return result;
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

export function seedBoards(database: DatabaseSync): void {
  const insert = database.prepare("INSERT INTO boards (id, slug, name, position, show_pins) VALUES (?, ?, ?, ?, ?)");
  DEFAULT_BOARDS.forEach((board, position) => insert.run(newId(), board.slug, board.name, position, Number(board.showPins)));
}

export function openDb(path: string): DatabaseSync {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const database = new DatabaseSync(path);
  database.exec("PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL");
  // 여러 프로세스가 동시에 처음 열어도 한 번만 만들도록 트랜잭션 안에서 버전을 본다.
  transaction(database, () => {
    const { user_version } = database.prepare("PRAGMA user_version").get() as { user_version: number };
    if (user_version >= 1) return;
    database.exec(SCHEMA);
    seedBoards(database);
    database.exec("PRAGMA user_version = 1");
  });
  return database;
}

// 개발 중 새로고침으로 모듈이 다시 읽혀도 하나만 열리게 globalThis에 둔다.
const shared = globalThis as typeof globalThis & { olsDb?: DatabaseSync };

export function db(): DatabaseSync {
  // 주석이 없으면 빌드가 이 경로를 따라가 실제 DB를 결과물에 복사한다.
  shared.olsDb ??= openDb(join(/*turbopackIgnore: true*/ env().dataDir, "ols.db"));
  return shared.olsDb;
}

/** 시험에서 쓸 DB를 끼워 넣는다. */
export function setDb(database: DatabaseSync): void {
  shared.olsDb = database;
}
