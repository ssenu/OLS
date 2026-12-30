import { z } from "zod";
import { TIMES, WEATHERS, type PostInput } from "../lib/types";

/** 쓰던 글을 이 기기에 보관한다. key는 새 글이면 "new", 고치는 글이면 그 글의 id. */
export type Draft = {
  /** 이 글의 id. 새 글이면 이 브라우저가 정한 것이다. */
  postId?: string;
  /** 아직 올라가지 않은 사진의 자리는 사진 ID가 ""이다. */
  input: PostInput;
  /** 고치기 시작한 글의 updatedAt. 새 글이면 null */
  baseUpdatedAt: string | null;
  weatherMode: "auto" | "manual";
  /** 자동으로 찾은 날씨가 어느 날짜, 시간대, 장소의 것인지(그것을 찾은 주소). 직접 정했거나 모르면 null */
  weatherFrom?: string | null;
  /** 글 정보 칸에 쓰다가 만, 아직 값이 되지 못한 글자. 예: 확인하지 않은 링크, "1:" */
  typed?: { link?: string; temp?: string; start?: string; end?: string };
  savedAt: string;
};

const nameOf = (key: string) => `ols-draft:${key}`;

const photoId = z.string().regex(/^([A-Za-z0-9]{22})?$/);
const id = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);
const second = z.number().nullable();
const typed = z.string().optional();

const block = z.discriminatedUnion("type", [
  z.object({ id, type: z.literal("text"), runs: z.array(z.object({ text: z.string(), bold: z.literal(true).optional() })) }),
  z.object({ id, type: z.literal("photo"), photoId, caption: z.string() }),
  z.object({ id, type: z.literal("pair"), photoIds: z.tuple([photoId, photoId]) }),
  z.object({ id, type: z.literal("heading"), text: z.string() }),
  z.object({ id, type: z.literal("divider") }),
]);

/** 모양만 본다. 비어 있거나 한도를 넘은 글도 쓰던 글이므로 버리지 않는다. */
const draftSchema: z.ZodType<Draft> = z.object({
  postId: z.string().regex(/^[0-9A-Za-z]{10}$/).optional(),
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
  weatherFrom: z.string().nullable().optional(),
  typed: z.object({ link: typed, temp: typed, start: typed, end: typed }).optional(),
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

/**
 * 화면 하나가 글을 보관하는 일. 마지막으로 읽거나 쓴 보관본을 기억해서, 그 뒤에 다른 화면이 쓰거나 지운 것을 알아본다.
 * savedAt: 이 화면이 읽은 보관본의 것. 없었으면 null
 */
export function draftKeeper(key: string, savedAt: string | null) {
  let known = savedAt;
  let stopped = false;
  /** 이 화면의 글은 더 보관하지 않는다. */
  const stop = () => {
    stopped = true;
  };
  /** 이 화면의 글을 이어서 쓰면 안 된다: 보관본이 이 화면이 아는 것과 다르거나, 이미 그만두었다. */
  const outdated = () => stopped || (loadDraft(key)?.savedAt ?? null) !== known;
  return {
    stop,
    /** 보관할 것이 없는 글(null)이면 보관본을 지운다. 보관하지 못하면 false */
    keep(draft: Draft | null): boolean {
      if (stopped) return true;
      if (draft === null) clearDraft(key);
      else if (!saveDraft(key, draft)) return false;
      known = draft?.savedAt ?? null;
      return true;
    },
    /** 글을 비웠다. 보관본을 지우고 그만둔다. */
    discard() {
      stop();
      clearDraft(key);
    },
    /** 글이 올라갔다. 그만두고, 그 사이 다른 화면에서 더 쓴 보관본이 아니면 지운다. */
    finish() {
      if (!outdated()) clearDraft(key);
      stop();
    },
    outdated,
  };
}
