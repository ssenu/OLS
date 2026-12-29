import { z } from "zod";
import { TIMES, WEATHERS, type PostInput } from "../lib/types";

/** 쓰던 글을 이 기기에 보관한다. key는 새 글이면 "new", 고치는 글이면 그 글의 id. */
export type Draft = {
  /** 아직 올라가지 않은 사진의 자리는 사진 ID가 ""이다. */
  input: PostInput;
  /** 고치기 시작한 글의 updatedAt. 새 글이면 null */
  baseUpdatedAt: string | null;
  weatherMode: "auto" | "manual";
  savedAt: string;
};

const nameOf = (key: string) => `ols-draft:${key}`;

const photoId = z.string().regex(/^([A-Za-z0-9]{22})?$/);
const id = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);
const second = z.number().nullable();

const block = z.discriminatedUnion("type", [
  z.object({ id, type: z.literal("text"), runs: z.array(z.object({ text: z.string(), bold: z.literal(true).optional() })) }),
  z.object({ id, type: z.literal("photo"), photoId, caption: z.string() }),
  z.object({ id, type: z.literal("pair"), photoIds: z.tuple([photoId, photoId]) }),
  z.object({ id, type: z.literal("heading"), text: z.string() }),
  z.object({ id, type: z.literal("divider") }),
]);

/** 모양만 본다. 비어 있거나 한도를 넘은 글도 쓰던 글이므로 버리지 않는다. */
const draftSchema: z.ZodType<Draft> = z.object({
  input: z.object({
    boardId: z.string(),
    title: z.string(),
    date: z.string(),
    time: z.enum(TIMES),
    weather: z.enum(WEATHERS).nullable(),
    temp: z.number().nullable(),
    place: z.object({ name: z.string(), lat: z.number(), lng: z.number() }).nullable(),
    song: z.object({ videoId: z.string(), title: z.string(), artist: z.string(), start: second, end: second }).nullable(),
    blocks: z.array(block).refine((list) => new Set(list.map((item) => item.id)).size === list.length),
    coverPhotoId: z.string().nullable(),
  }),
  baseUpdatedAt: z.string().nullable(),
  weatherMode: z.enum(["auto", "manual"]),
  savedAt: z.string(),
});

/** 없거나, 망가졌거나, 예전 모양이거나, 저장 공간을 못 쓰면 null */
export function loadDraft(key: string): Draft | null {
  try {
    return draftSchema.safeParse(JSON.parse(localStorage.getItem(nameOf(key)) ?? "null")).data ?? null;
  } catch {
    return null;
  }
}

/** 보관하지 못하면(꽉 찼거나 막혔으면) false */
export function saveDraft(key: string, draft: Draft): boolean {
  try {
    localStorage.setItem(nameOf(key), JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(key: string): void {
  try {
    localStorage.removeItem(nameOf(key));
  } catch {
    // 저장 공간을 못 쓰면 지울 것도 없다.
  }
}
