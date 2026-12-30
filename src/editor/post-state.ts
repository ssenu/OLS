import { newId } from "../lib/id";
import { isDate } from "../lib/dates";
import { LIMITS } from "../lib/post-schema";
import type { Block, Board, Post, PostInput, Run } from "../lib/types";
import type { Draft } from "./draft";
import { runsText } from "./runs";
import type { Upload } from "./upload";

// 쓰는 중인 글의 모양과, 그것을 바꾸고 저장할 모양으로 만드는 함수들. 화면과 저장소는 모른다.

/**
 * 사진 한 장의 자리.
 * id: 서버에 있는 사진. upload: 이 화면에서 올리는 사진의 열쇠(uploader). 둘 다 null이면 빈자리.
 * 다 올라간 직후에는 둘 다 있다. 서버의 사진이 화면에 보이면 upload를 지운다.
 */
export type PhotoSlot = { id: string | null; upload: string | null };

export const EMPTY_SLOT: PhotoSlot = { id: null, upload: null };

export type EditorBlock = { id: string } & (
  | { type: "text"; runs: Run[] }
  | { type: "photo"; photos: [PhotoSlot]; caption: string }
  | { type: "pair"; photos: [PhotoSlot, PhotoSlot] }
  | { type: "heading"; text: string }
  | { type: "divider" }
);

export type BlockType = EditorBlock["type"];

/** 쓰는 중인 글의 모든 것. 글 정보 칸들도 여기를 읽고 바꾼다. */
export type PostState = Omit<PostInput, "blocks"> & { blocks: EditorBlock[] } & Required<Pick<Draft, "postId" | "weatherMode" | "weatherFrom" | "baseUpdatedAt" | "typed">>;

/** 고칠 글. 누가 썼는지는 화면에 필요 없어서 브라우저로 보내지 않는다. */
export type EditedPost = Omit<Post, "author" | "createdAt">;

export function newBlock(type: BlockType): EditorBlock {
  const id = newId();
  switch (type) {
    case "text":
      return { id, type, runs: [] };
    case "photo":
      return { id, type, photos: [EMPTY_SLOT], caption: "" };
    case "pair":
      return { id, type, photos: [EMPTY_SLOT, EMPTY_SLOT] };
    case "heading":
      return { id, type, text: "" };
    case "divider":
      return { id, type };
  }
}

export const slotsOf = (block: EditorBlock): PhotoSlot[] => ("photos" in block ? block.photos : []);

/* ---------- 시작과 보관 ---------- */

/** 예전에는 시간대마다 따로 찾았다. 그때 찾은 날씨도 이 글의 것으로 믿고 그대로 둔다. */
const asDay = (path: string | null) => path && path.replace(/&time=\w+$/, "&time=day");

/** 보관본, 고칠 글, 빈 글의 순서로 고른다. today는 이 기기의 YYYY-MM-DD */
export function startPost({ initial, draft, boards, today }: { initial: EditedPost | null; draft: Draft | null; boards: Board[]; today: string }): PostState {
  // 새 글의 id를 여기서 정해 두면, 답을 못 받아서 다시 보내도 글이 둘이 되지 않는다.
  const postId = initial?.id ?? draft?.postId ?? newId();
  const state = draft
    ? fromInput(postId, { ...draft.input, date: isDate(draft.input.date) ? draft.input.date : (initial?.date ?? today) }, draft)
    : initial
      ? fromInput(postId, initial, { weatherMode: "manual", baseUpdatedAt: initial.updatedAt })
      : fromInput(postId, blankInput(boards, today), { weatherMode: "auto", baseUpdatedAt: null });
  return state.blocks.length > 0 ? state : { ...state, blocks: [newBlock("text")] };
}

const blankInput = (boards: Board[], today: string): PostInput => ({
  boardId: boards[0]?.id ?? "",
  title: "",
  date: today,
  time: "day",
  weather: null,
  temp: null,
  place: null,
  song: null,
  blocks: [],
  coverPhotoId: null,
});

function fromInput(postId: string, input: PostInput, { weatherMode, weatherFrom = null, baseUpdatedAt, typed = {} }: Pick<Draft, "weatherMode" | "weatherFrom" | "baseUpdatedAt" | "typed">): PostState {
  const { boardId, title, date, time, weather, temp, place, song, coverPhotoId } = input;
  return { postId, boardId, title, date, time, weather, temp, place, song, coverPhotoId, weatherMode, weatherFrom: asDay(weatherFrom), baseUpdatedAt, typed, blocks: input.blocks.map(fromBlock) };
}

/** 보관본에서는 ""가 빈자리다. */
const slot = (photoId: string): PhotoSlot => ({ id: photoId || null, upload: null });

function fromBlock(block: Block): EditorBlock {
  switch (block.type) {
    case "photo":
      return { id: block.id, type: block.type, photos: [slot(block.photoId)], caption: block.caption };
    case "pair":
      return { id: block.id, type: block.type, photos: [slot(block.photoIds[0]), slot(block.photoIds[1])] };
    default:
      return block;
  }
}

export function toDraft({ postId, weatherMode, weatherFrom, baseUpdatedAt, typed, blocks, ...rest }: PostState, savedAt: string): Draft {
  return { postId, input: { ...rest, blocks: blocks.map(keptBlock) }, weatherMode, weatherFrom, baseUpdatedAt, typed, savedAt };
}

function keptBlock(block: EditorBlock): Block {
  switch (block.type) {
    case "photo":
      return { id: block.id, type: block.type, photoId: block.photos[0].id ?? "", caption: block.caption };
    case "pair":
      return { id: block.id, type: block.type, photoIds: [block.photos[0].id ?? "", block.photos[1].id ?? ""] };
    default:
      return block;
  }
}

const hasText = (text: string) => text.trim() !== "";

/** 조각에 쓴 것이 있는지. hasPhoto는 어떤 사진까지 있는 것으로 볼지 */
function hasContent(block: EditorBlock, hasPhoto: (photo: PhotoSlot) => boolean): boolean {
  switch (block.type) {
    case "text":
      return hasText(runsText(block.runs));
    case "heading":
      return hasText(block.text);
    case "photo":
      return block.photos.some(hasPhoto) || hasText(block.caption);
    case "pair":
      return block.photos.some(hasPhoto);
    case "divider":
      return false;
  }
}

/** 묻지 않고 지워도 되는 조각. 올리는 중인 사진도 내용이다. */
export const isEmptyBlock = (block: EditorBlock) => !hasContent(block, ({ id, upload }) => id !== null || upload !== null);

/** 보관할 것이 없는 글. 게시판, 날짜, 시간대는 처음부터 정해져 있어서 보지 않는다. */
/** 목록에 나오는 사진. 고르기 전에는, 그리고 고른 사진이 글에서 빠지면 첫 사진이다. missing: 서버에서 찾을 수 없던 사진 */
export function coverOf({ blocks, coverPhotoId }: Pick<PostState, "blocks" | "coverPhotoId">, missing: ReadonlySet<string>): string | null {
  const photos = blocks.flatMap(slotsOf).flatMap(({ id }) => (id !== null && !missing.has(id) ? id : []));
  return photos.find((id) => id === coverPhotoId) ?? photos[0] ?? null;
}

export const isBlank = ({ title, weather, place, song, typed, blocks }: PostState) =>
  !hasText(title) && !hasText(typed.link ?? "") && weather === null && place === null && song === null && !blocks.some((block) => hasContent(block, ({ id }) => id !== null));

/* ---------- 저장할 글 ---------- */

/** 서버에 보낼 글. 빈 조각은 빠지고, 한 장만 채운 나란히는 사진 한 장이 된다. */
export function toPostInput({ postId: _id, weatherMode: _mode, weatherFrom: _from, baseUpdatedAt: _base, typed: _typed, blocks, coverPhotoId, ...rest }: PostState): PostInput {
  const photoIds = blocks.flatMap(slotsOf).map(({ id }) => id);
  return {
    ...rest,
    blocks: blocks.flatMap(savedBlock),
    coverPhotoId: photoIds.includes(coverPhotoId) ? coverPhotoId : null,
  };
}

function savedBlock(block: EditorBlock): Block[] {
  if (block.type === "divider") return [block];
  if (block.type === "text" || block.type === "heading") return isEmptyBlock(block) ? [] : [block];
  const [first, second] = slotsOf(block).flatMap(({ id }) => id ?? []);
  if (first === undefined) return [];
  if (second !== undefined) return [{ id: block.id, type: "pair", photoIds: [first, second] }];
  return [{ id: block.id, type: "photo", photoId: first, caption: block.type === "photo" ? block.caption : "" }];
}

/* ---------- 조각 바꾸기 ---------- */

/** before 조각 앞에 넣는다. null이거나 그 사이 지워졌으면 끝에. */
export function insertBlocks(blocks: EditorBlock[], added: EditorBlock[], before: string | null): EditorBlock[] {
  const found = blocks.findIndex(({ id }) => id === before);
  const at = found === -1 ? blocks.length : found;
  return [...blocks.slice(0, at), ...added, ...blocks.slice(at)];
}

/** to번째 자리로 옮긴다. 옮길 수 없으면 같은 목록을 준다. */
export function moveBlock(blocks: EditorBlock[], id: string, to: number): EditorBlock[] {
  const from = blocks.findIndex((block) => block.id === id);
  if (from === -1 || from === to || to < 0 || to >= blocks.length) return blocks;
  const moved = blocks.toSpliced(from, 1);
  moved.splice(to, 0, blocks[from]!);
  return moved;
}

/** 다 올라간 사진의 ID를 제자리에 넣는다. 넣을 것이 없으면 같은 목록을 준다. */
export function attachPhotos(blocks: EditorBlock[], uploads: ReadonlyMap<string, Upload>): EditorBlock[] {
  const arrived = ({ id, upload }: PhotoSlot) => (id === null && upload !== null ? uploads.get(upload)?.photo?.id : undefined);
  if (!blocks.some((block) => slotsOf(block).some(arrived))) return blocks;
  return blocks.map((block) => {
    if (!("photos" in block) || !block.photos.some(arrived)) return block;
    const photos = block.photos.map((photo) => ({ ...photo, id: arrived(photo) ?? photo.id }));
    return { ...block, photos } as EditorBlock;
  });
}

/* ---------- 막는 까닭 ---------- */

export const over = (what: string, length: number, limit: number) =>
  length > limit ? `${what} ${limit.toLocaleString("ko")}자까지 쓸 수 있어요 (지금 ${length.toLocaleString("ko")}자)` : null;

/** 서버는 제목의 앞뒤 공백을 빼고 센다. */
export const titleProblem = (title: string) => over("제목은", title.trim().length, LIMITS.title);

/** 이 조각이 한도를 넘었으면 그 까닭 */
export function blockProblem(block: EditorBlock): string | null {
  switch (block.type) {
    case "text":
      return over("글 조각 하나는", runsText(block.runs).length, LIMITS.text) ?? (block.runs.length > LIMITS.runs ? "글 조각 하나에 꾸밈이 너무 많아요" : null);
    case "heading":
      return over("소제목은", block.text.length, LIMITS.heading);
    case "photo":
      return over("사진 설명은", block.caption.length, LIMITS.caption);
    default:
      return null;
  }
}

/**
 * 지금 올릴 수 없는 까닭을 모두. 비어 있으면 올릴 수 있다.
 * missing: 서버에서 찾을 수 없던 사진의 ID
 */
export function publishProblems({ title, blocks }: PostState, uploads: ReadonlyMap<string, Upload>, missing: ReadonlySet<string>): string[] {
  const photos = blocks.flatMap(slotsOf);
  const failed = photos.filter(({ id, upload }) => id === null && upload !== null && uploads.get(upload)?.status === "failed").length;
  const coming = photos.filter(({ id, upload }) => id === null && upload !== null).length - failed;
  const lost = photos.filter(({ id }) => id !== null && missing.has(id)).length;
  const unchosen = blocks.filter((block) => "photos" in block && block.photos.every(({ id, upload }) => id === null && upload === null)).length;
  const problems = [
    coming > 0 && `사진 ${coming}장을 올리는 중이에요`,
    failed > 0 && `올리지 못한 사진이 ${failed}장 있어요`,
    lost > 0 && `찾을 수 없는 사진이 ${lost}장 있어요`,
    unchosen > 0 && `사진을 고르지 않은 조각이 ${unchosen}개 있어요`,
    titleProblem(title),
    ...blocks.map(blockProblem),
  ];
  return [...new Set(problems.filter((problem) => typeof problem === "string"))];
}
