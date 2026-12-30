import { newId } from "../lib/id";
import type { Block, Place, Post, PostInput, PostSummary, ShelfPost, Spot } from "../lib/types";
import { db, transaction } from "./db";

const PAGE_SIZE = 12;
const EXCERPT_LENGTH = 120;

type PostRow = {
  id: string;
  board_id: string;
  title: string;
  date: string;
  time: Post["time"];
  weather: Post["weather"];
  temp: number | null;
  place_name: string | null;
  lat: number | null;
  lng: number | null;
  song: string | null;
  blocks: string;
  cover_photo_id: string | null;
  author: string;
  created_at: string;
  updated_at: string;
};
type SummaryRow = PostRow & { board_name: string };

const placeOf = (row: PostRow): Place | null => (row.lat === null ? null : { name: row.place_name!, lat: row.lat, lng: row.lng! });

const toPost = (row: PostRow): Post => ({
  id: row.id,
  boardId: row.board_id,
  title: row.title,
  date: row.date,
  time: row.time,
  weather: row.weather,
  temp: row.temp,
  place: placeOf(row),
  song: row.song === null ? null : JSON.parse(row.song),
  blocks: JSON.parse(row.blocks),
  coverPhotoId: row.cover_photo_id,
  author: row.author,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

/** 글에 놓인 순서대로의 사진 ID */
export const blockPhotoIds = (blocks: Block[]): string[] =>
  blocks.flatMap((block) => (block.type === "photo" ? [block.photoId] : block.type === "pair" ? block.photoIds : []));

const photoIdsOf = (post: Post): string[] => [
  ...blockPhotoIds(post.blocks),
  ...(post.coverPhotoId === null ? [] : [post.coverPhotoId]),
];

/** 대표 사진의 ID. 안 골랐으면 첫 사진, 사진이 없으면 null. */
export const coverOf = (post: Post): string | null => post.coverPhotoId ?? blockPhotoIds(post.blocks)[0] ?? null;

/** 첫 글 조각의 앞부분. 이모지가 잘리지 않게 눈에 보이는 글자 단위로 센다. */
export function excerptOf(blocks: Block[]): string {
  const block = blocks.find((b) => b.type === "text");
  if (!block) return "";
  const text = block.runs
    .map((run) => run.text)
    .join("")
    .replace(/\r\n|\r|\n/g, " ");
  let excerpt = "";
  let count = 0;
  for (const { segment } of new Intl.Segmenter("ko").segment(text)) {
    if (count++ === EXCERPT_LENGTH) break;
    excerpt += segment;
  }
  return excerpt;
}

/** 누구나 읽는다. 핀을 끈 게시판의 정확한 곳이 알려지지 않게 좌표는 넣지 않는다. */
function toSummary(row: SummaryRow): PostSummary {
  const post = toPost(row);
  const { id, boardId, title, date, time, weather, temp, song } = post;
  const place = post.place && { name: post.place.name };
  return { id, boardId, boardName: row.board_name, title, date, time, weather, temp, place, song, cover: coverOf(post), excerpt: excerptOf(post.blocks) };
}

/** PostInput을 저장하는 열의 값. 아래 INSERT, UPDATE의 열 순서와 같다. */
const inputValues = (input: PostInput) => [
  input.boardId,
  input.title,
  input.date,
  input.time,
  input.weather,
  input.temp,
  input.place?.name ?? null,
  input.place?.lat ?? null,
  input.place?.lng ?? null,
  input.song === null ? null : JSON.stringify(input.song),
  JSON.stringify(input.blocks),
  input.coverPhotoId,
];

/** 저장된 글이 이 내용 그대로인지. 답을 못 받은 화면은 이미 저장된 글을 다시 보낸다. */
export function isSamePost(post: Post, input: PostInput): boolean {
  const values = inputValues(input);
  return inputValues(post).every((value, i) => value === values[i]);
}

/** 지금 시각. 단, previous보다는 항상 뒤다. */
function timeAfter(previous: string | null): string {
  const floor = previous === null ? 0 : Date.parse(previous) + 1;
  return new Date(Math.max(Date.now(), floor)).toISOString();
}

export function getPost(id: string): Post | null {
  const row = db().prepare("SELECT * FROM posts WHERE id = ?").get(id) as PostRow | undefined;
  return row ? toPost(row) : null;
}

export function createPost(input: PostInput, author: string, id = newId()): Post {
  return transaction(db(), () => {
    // 같은 순간에 올려도 나중에 쓴 글이 뒤가 되게 만든 시각을 겹치지 않게 한다.
    const { latest } = db().prepare("SELECT MAX(created_at) AS latest FROM posts").get() as { latest: string | null };
    const now = timeAfter(latest);
    const row = db()
      .prepare(
        `INSERT INTO posts (board_id, title, date, time, weather, temp, place_name, lat, lng, song, blocks, cover_photo_id,
           id, author, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      )
      .get(...inputValues(input), id, author, now, now) as PostRow;
    return toPost(row);
  });
}

/** expectedUpdatedAt 뒤에 바뀌었으면 "conflict". 단, 지금 글이 이미 이 내용이면 쓰지 않고 그대로 준다. */
export function updatePost(id: string, input: PostInput, expectedUpdatedAt: string): Post | "conflict" | "not-found" {
  return transaction(db(), () => {
    const current = getPost(id);
    if (!current) return "not-found";
    if (current.updatedAt !== expectedUpdatedAt) return isSamePost(current, input) ? current : "conflict";
    const row = db()
      .prepare(
        `UPDATE posts SET board_id = ?, title = ?, date = ?, time = ?, weather = ?, temp = ?, place_name = ?, lat = ?, lng = ?,
           song = ?, blocks = ?, cover_photo_id = ?, updated_at = ?
         WHERE id = ? RETURNING *`,
      )
      .get(...inputValues(input), timeAfter(current.updatedAt), id) as PostRow;
    return toPost(row);
  });
}

/** 지운 글만 쓰던 사진 ID를 돌려준다. 파일을 지우는 것은 부르는 쪽 몫이다. */
export function deletePost(id: string): { photoIds: string[] } | "not-found" {
  return transaction(db(), () => {
    const post = getPost(id);
    if (!post) return "not-found";
    db().prepare("DELETE FROM posts WHERE id = ?").run(id);
    const stillUsed = usedPhotoIds();
    return { photoIds: [...new Set(photoIdsOf(post))].filter((photoId) => !stillUsed.has(photoId)) };
  });
}

export function usedPhotoIds(): Set<string> {
  const rows = db().prepare("SELECT * FROM posts").all() as PostRow[];
  return new Set(rows.flatMap((row) => photoIdsOf(toPost(row))));
}

// 목록의 순서는 (date, created_at, id) 내림차순. 이어 읽기와 이전/다음 글도 같은 순서를 쓴다.
const SUMMARY = "SELECT posts.*, boards.name AS board_name FROM posts JOIN boards ON boards.id = posts.board_id";
const NEWEST_FIRST = "ORDER BY date DESC, created_at DESC, posts.id DESC";

type Position = [date: string, createdAt: string, id: string];

const encodeCursor = (row: PostRow) => Buffer.from(JSON.stringify([row.date, row.created_at, row.id])).toString("base64url");

/** 읽을 수 없으면 null */
function decodeCursor(cursor: string): Position | null {
  try {
    const value: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString());
    const valid = Array.isArray(value) && value.length === 3 && value.every((part) => typeof part === "string");
    return valid ? (value as Position) : null;
  } catch {
    return null;
  }
}

export function listPosts(options: { boardId?: string; cursor?: string; limit?: number }): { items: PostSummary[]; next: string | null } {
  const { boardId, cursor, limit = PAGE_SIZE } = options;
  const conditions: string[] = [];
  const params: string[] = [];
  if (boardId !== undefined) {
    conditions.push("board_id = ?");
    params.push(boardId);
  }
  const after = cursor === undefined ? null : decodeCursor(cursor);
  if (after) {
    conditions.push("(date, created_at, posts.id) < (?, ?, ?)");
    params.push(...after);
  }
  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  // 다음 쪽이 있는지 보려고 하나를 더 읽는다.
  const rows = db()
    .prepare(`${SUMMARY} ${where} ${NEWEST_FIRST} LIMIT ?`)
    .all(...params, limit + 1) as SummaryRow[];
  const page = rows.slice(0, limit);
  return { items: page.map(toSummary), next: rows.length > limit ? encodeCursor(page.at(-1)!) : null };
}

/** 첫 화면에 보일 만큼만. 좌표와 쓴 사람은 브라우저로 가면 안 된다. */
function toShelf(row: PostRow): ShelfPost {
  const post = toPost(row);
  const { id, boardId, title, date, weather, temp } = post;
  return { id, boardId, title, date, weather, temp, place: post.place?.name ?? null, cover: coverOf(post) };
}

/** 모든 글의 요약 */
export function listShelf(): ShelfPost[] {
  return (db().prepare(`SELECT * FROM posts ${NEWEST_FIRST}`).all() as PostRow[]).map(toShelf);
}

/** 지도에 핀으로 보일 자리. 핀을 끈 게시판의 좌표는 주지 않는다. */
export function listSpots(): Spot[] {
  const rows = db().prepare(`SELECT posts.id, lat, lng FROM posts JOIN boards ON boards.id = posts.board_id WHERE boards.show_pins = 1 AND lat IS NOT NULL ${NEWEST_FIRST}`).all() as Spot[];
  return rows.map(({ id, lat, lng }) => ({ id, lat, lng }));
}

export function neighbors(id: string): { prev: ShelfPost | null; next: ShelfPost | null } {
  const current = db().prepare("SELECT date, created_at, id FROM posts WHERE id = ?").get(id) as PostRow | undefined;
  if (!current) return { prev: null, next: null };
  const find = (where: string, order: string): ShelfPost | null => {
    const row = db()
      .prepare(`SELECT * FROM posts WHERE (date, created_at, id) ${where} (?, ?, ?) ORDER BY ${order} LIMIT 1`)
      .get(current.date, current.created_at, current.id) as PostRow | undefined;
    return row ? toShelf(row) : null;
  };
  return {
    prev: find("<", "date DESC, created_at DESC, id DESC"),
    next: find(">", "date, created_at, id"),
  };
}

export function listPins(): (PostSummary & { place: Place })[] {
  const rows = db().prepare(`${SUMMARY} WHERE boards.show_pins = 1 AND lat IS NOT NULL ${NEWEST_FIRST}`).all() as SummaryRow[];
  return rows.map((row) => ({ ...toSummary(row), place: placeOf(row)! }));
}
