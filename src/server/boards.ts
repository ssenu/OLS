import { newId } from "../lib/id";
import type { Board } from "../lib/types";
import { db, transaction } from "./db";

type BoardRow = { id: string; slug: string; name: string; position: number; show_pins: number };

const toBoard = (row: BoardRow): Board => ({
  id: row.id,
  slug: row.slug,
  name: row.name,
  position: row.position,
  showPins: row.show_pins === 1,
});

export function listBoards(): Board[] {
  const rows = db().prepare("SELECT * FROM boards ORDER BY position").all() as BoardRow[];
  return rows.map(toBoard);
}

/** 저장된 이름은 모두 앞뒤 공백을 뺀 것이라, 뺀 이름끼리 비교하면 된다. */
const nameTaken = (name: string, exceptId = "") =>
  db().prepare("SELECT 1 FROM boards WHERE name = ? AND id <> ?").get(name, exceptId) !== undefined;

export function createBoard(input: { name: string; showPins: boolean }): Board | "duplicate" {
  const name = input.name.trim();
  return transaction(db(), () => {
    if (nameTaken(name)) return "duplicate";
    const row = db()
      .prepare(
        `INSERT INTO boards (id, slug, name, position, show_pins)
         VALUES (?, ?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM boards), ?) RETURNING *`,
      )
      .get(newId(), newId(8), name, Number(input.showPins)) as BoardRow;
    return toBoard(row);
  });
}

export function updateBoard(id: string, input: Partial<{ name: string; showPins: boolean }>): Board | "duplicate" | "not-found" {
  const name = input.name?.trim();
  return transaction(db(), () => {
    const current = db().prepare("SELECT * FROM boards WHERE id = ?").get(id) as BoardRow | undefined;
    if (!current) return "not-found";
    if (name !== undefined && nameTaken(name, id)) return "duplicate";
    const row = db()
      .prepare("UPDATE boards SET name = ?, show_pins = ? WHERE id = ? RETURNING *")
      .get(name ?? current.name, input.showPins === undefined ? current.show_pins : Number(input.showPins), id) as BoardRow;
    return toBoard(row);
  });
}

/** 모르는 ID는 무시하고, 목록에 없는 게시판은 원래 순서대로 뒤에 둔다. */
export function reorderBoards(ids: string[]): void {
  transaction(db(), () => {
    const current = listBoards().map((board) => board.id);
    const known = new Set(current);
    // Set은 처음 넣은 순서를 지키고 같은 ID를 한 번만 담는다.
    const ordered = new Set([...ids.filter((id) => known.has(id)), ...current]);
    const update = db().prepare("UPDATE boards SET position = ? WHERE id = ?");
    [...ordered].forEach((id, position) => update.run(position, id));
  });
}

export function deleteBoard(id: string): "ok" | "has-posts" | "not-found" {
  return transaction(db(), () => {
    if (db().prepare("SELECT 1 FROM posts WHERE board_id = ? LIMIT 1").get(id)) return "has-posts";
    return db().prepare("DELETE FROM boards WHERE id = ?").run(id).changes ? "ok" : "not-found";
  });
}

/** 게시판과 저마다의 글 수. 글이 있는 게시판은 지울 수 없어서 관리 화면이 미리 알아야 한다. */
export function listBoardsWithCounts(): (Board & { postCount: number })[] {
  const rows = db()
    .prepare("SELECT boards.*, (SELECT COUNT(*) FROM posts WHERE posts.board_id = boards.id) AS post_count FROM boards ORDER BY position")
    .all() as (BoardRow & { post_count: number })[];
  return rows.map((row) => ({ ...toBoard(row), postCount: row.post_count }));
}
