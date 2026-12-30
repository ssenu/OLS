import { z } from "zod";
import { isDate } from "./dates";
import { TIMES, WEATHERS, type PostInput } from "./types";

// 쓰기 API가 받는 것의 모양과 한도. 시계나 DB를 봐야 아는 것은 server/post-check.ts가 본다.
// z.object는 정하지 않은 칸을 버리므로, 여기 적힌 모양만 저장된다.

export const FIRST_DATE = "1900-01-01";
export const MIN_SONG_SECONDS = 10;
/** 노래의 시작과 끝으로 적을 수 있는 가장 큰 초 */
export const MAX_SONG_SECONDS = 86_400;
export const TEMPS = { min: -90, max: 60 } as const;

/** 글자 수와 개수의 한도. 글쓰기 화면도 이 값으로 미리 알려준다. */
export const LIMITS = { title: 100, text: 20_000, runs: 2000, caption: 200, heading: 100, blocks: 300, placeName: 100, song: 200 } as const;

/** server/photo-files.ts의 사진 ID와 같은 모양 */
const photoId = z.string().regex(/^[A-Za-z0-9]{22}$/);
const blockId = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);
const second = z.number().int().min(0).max(MAX_SONG_SECONDS).nullable();

const run = z
  .object({ text: z.string(), bold: z.boolean().optional() })
  .transform(({ text, bold }) => (bold ? { text, bold } : { text }));

const runs = z
  .array(run)
  .max(LIMITS.runs)
  .refine((list) => list.reduce((sum, { text }) => sum + text.length, 0) <= LIMITS.text, "글 조각 하나는 20,000자까지 쓸 수 있어요")
  .transform((list) => list.filter(({ text }) => text !== ""));

const block = z.discriminatedUnion("type", [
  z.object({ id: blockId, type: z.literal("text"), runs }),
  z.object({ id: blockId, type: z.literal("photo"), photoId, caption: z.string().max(LIMITS.caption) }),
  z.object({ id: blockId, type: z.literal("pair"), photoIds: z.tuple([photoId, photoId]) }),
  z.object({ id: blockId, type: z.literal("heading"), text: z.string().min(1).max(LIMITS.heading) }),
  z.object({ id: blockId, type: z.literal("divider") }),
]);

const place = z.object({
  name: z.string().trim().min(1).max(LIMITS.placeName),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

const song = z
  .object({
    videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
    title: z.string().trim().max(LIMITS.song),
    artist: z.string().trim().max(LIMITS.song),
    start: second,
    end: second,
  })
  .refine(({ start, end }) => end === null || end - (start ?? 0) >= MIN_SONG_SECONDS, "노래 구간은 10초 이상이어야 해요");

export const postInputSchema: z.ZodType<PostInput> = z
  .object({
    boardId: z.string(),
    title: z.string().trim().min(1).max(LIMITS.title),
    date: z.string().refine((value) => isDate(value) && value >= FIRST_DATE, "날짜를 확인해 주세요"),
    time: z.enum(TIMES),
    weather: z.enum(WEATHERS).nullable(),
    temp: z.number().min(TEMPS.min).max(TEMPS.max).nullable(),
    place: place.nullable(),
    song: song.nullable(),
    blocks: z
      .array(block)
      .max(LIMITS.blocks)
      .refine((list) => new Set(list.map(({ id }) => id)).size === list.length, "본문 조각의 ID가 겹쳐요"),
    coverPhotoId: photoId.nullable(),
  })
  .transform((post) => (post.weather === null ? { ...post, temp: null } : post));

/** 새 글의 id는 브라우저가 정해서 보낼 수 있다. lib/id.ts의 newId()와 같은 모양 */
export const postCreateSchema = z.intersection(postInputSchema, z.object({ id: z.string().regex(/^[0-9A-Za-z]{10}$/).optional() }));

/** 고칠 때는 고치기 시작한 글의 updatedAt도 받는다. */
export const postUpdateSchema = z.intersection(postInputSchema, z.object({ expectedUpdatedAt: z.string() }));

const boardName = z.string().trim().min(1).max(20);
export const boardSchema = z.object({ name: boardName, showPins: z.boolean() });
export const boardChangeSchema = boardSchema.partial();
export const boardOrderSchema = z.object({ order: z.array(z.string()) });
export const introSchema = z.object({ intro: z.string().max(200) });

/** 틀린 칸(경로에서 번호를 뺀 것)마다의 문장. 없는 칸은 앞부분의 문장을 쓴다. */
const MESSAGES: Record<string, string> = {
  boardId: "게시판을 골라 주세요",
  title: "제목은 1자에서 100자까지 적어 주세요",
  date: "날짜를 확인해 주세요",
  time: "시간대를 골라 주세요",
  weather: "날씨를 확인해 주세요",
  temp: "기온은 -90도에서 60도 사이로 적어 주세요",
  place: "장소를 확인해 주세요",
  "place.name": "장소 이름은 1자에서 100자까지 적어 주세요",
  song: "노래를 확인해 주세요",
  "song.videoId": "노래 링크를 확인해 주세요",
  "song.title": "노래 제목은 200자까지 적을 수 있어요",
  "song.artist": "가수 이름은 200자까지 적을 수 있어요",
  "song.start": "노래 구간을 확인해 주세요",
  "song.end": "노래 구간을 확인해 주세요",
  blocks: "본문을 확인해 주세요",
  "blocks.type": "본문에 알 수 없는 조각이 있어요",
  "blocks.runs": "글 조각 하나에 꾸밈이 너무 많아요",
  "blocks.runs.text": "본문의 글을 확인해 주세요",
  "blocks.runs.bold": "본문의 글을 확인해 주세요",
  "blocks.text": "소제목은 1자에서 100자까지 적어 주세요",
  "blocks.caption": "사진 설명은 200자까지 쓸 수 있어요",
  "blocks.photoId": "본문의 사진을 확인해 주세요",
  "blocks.photoIds": "본문의 사진을 확인해 주세요",
  coverPhotoId: "대표 사진을 확인해 주세요",
  expectedUpdatedAt: "고치기 시작한 글을 알 수 없어요. 새로고침한 뒤에 다시 해 주세요",
  name: "게시판 이름은 1자에서 20자까지 적어 주세요",
  showPins: "지도에 핀을 보일지 골라 주세요",
  order: "게시판 순서를 확인해 주세요",
  intro: "소개 글은 200자까지 쓸 수 있어요",
};

/** 첫 번째 문제를 한국어 한 문장으로. zod의 영어 문장은 내보내지 않는다. */
export function shapeProblem(error: z.ZodError): string {
  const { code, path, message } = error.issues[0]!;
  // custom은 위의 refine에 우리가 적은 문장이다.
  if (code === "custom") return message;
  // blocks 자체가 너무 긴 것
  if (code === "too_big" && path.length === 1 && path[0] === "blocks") return "본문 조각은 300개까지 넣을 수 있어요";
  const keys = path.filter((key) => typeof key === "string");
  while (keys.length > 0) {
    const found = MESSAGES[keys.join(".")];
    if (found) return found;
    keys.pop();
  }
  return "보낸 내용을 확인해 주세요";
}
