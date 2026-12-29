import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { clearDraft, draftKeeper, loadDraft, saveDraft, type Draft } from "../../src/editor/draft";

const photoId = "abcdefghijklmnopqrstuv";

const draft: Draft = {
  input: {
    boardId: "b1",
    title: "",
    date: "2026-12-29",
    time: "night",
    weather: "rain",
    temp: -3.5,
    place: { name: "서울숲", lat: 37.5, lng: 127 },
    song: { videoId: "abcdefghijk", title: "밤편지", artist: "아이유", start: 5, end: null },
    blocks: [
      { id: "1", type: "text", runs: [{ text: "가\n" }, { text: "나", bold: true }] },
      { id: "2", type: "photo", photoId, caption: "창가" },
      { id: "3", type: "photo", photoId: "", caption: "아직 안 올라간 사진" },
      { id: "4", type: "pair", photoIds: ["", photoId] },
      { id: "5", type: "heading", text: "" },
      { id: "6", type: "divider" },
    ],
    coverPhotoId: photoId,
  },
  baseUpdatedAt: null,
  weatherMode: "manual",
  savedAt: "2026-12-29T01:02:03.000Z",
};

let stored: Map<string, string>;
beforeEach(() => {
  stored = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  });
});
afterEach(() => vi.unstubAllGlobals());

test("보관한 그대로 돌아오고, 글마다 따로 둔다", () => {
  expect(loadDraft("new")).toBeNull();
  expect(saveDraft("new", draft)).toBe(true);
  expect(saveDraft("post1", { ...draft, baseUpdatedAt: "2026-12-01T00:00:00.000Z" })).toBe(true);
  expect(loadDraft("new")).toEqual(draft);
  expect(loadDraft("post1")!.baseUpdatedAt).toBe("2026-12-01T00:00:00.000Z");
  clearDraft("new");
  expect(loadDraft("new")).toBeNull();
  expect(loadDraft("post1")).not.toBeNull();
});

describe("저장 공간이 꽉 차거나 망가진 보관본은 없는 것으로", () => {
  test("꽉 찼으면 못 했다고 알린다", () => {
    vi.stubGlobal("localStorage", {
      setItem() {
        throw new DOMException("full", "QuotaExceededError");
      },
    });
    expect(saveDraft("new", draft)).toBe(false);
  });

  test("저장 공간을 못 쓰게 막은 브라우저", () => {
    vi.unstubAllGlobals();
    const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("denied", "SecurityError");
      },
    });
    try {
      expect(loadDraft("new")).toBeNull();
      expect(saveDraft("new", draft)).toBe(false);
      expect(() => clearDraft("new")).not.toThrow();
    } finally {
      if (original) Object.defineProperty(globalThis, "localStorage", original);
      else Reflect.deleteProperty(globalThis, "localStorage");
    }
  });

  const change = (edit: (copy: any) => void) => {
    const copy = structuredClone(draft);
    edit(copy);
    return JSON.stringify(copy);
  };
  const broken: Record<string, string> = {
    "잘린 JSON": JSON.stringify(draft).slice(0, 80),
    "다른 값": '"글"',
    null: "null",
    "예전 모양": JSON.stringify({ title: "글", text: "본문" }),
    "본문이 없다": change((copy) => delete copy.input.blocks),
    "모르는 조각": change((copy) => copy.input.blocks.push({ id: "9", type: "video", url: "x" })),
    "글자가 아닌 글": change((copy) => (copy.input.blocks[0].runs = [{ text: 3 }])),
    "사진이 두 장이 아닌 나란히": change((copy) => (copy.input.blocks[3].photoIds = [photoId])),
    "사진 주소에 쓸 수 없는 ID": change((copy) => (copy.input.blocks[1].photoId = "../../api/logout")),
    "겹치는 조각 ID": change((copy) => (copy.input.blocks[1].id = "1")),
    "모르는 날씨": change((copy) => (copy.input.weather = "storm")),
    "장소가 글자": change((copy) => (copy.input.place = "서울숲")),
  };
  for (const [name, text] of Object.entries(broken))
    test(name, () => {
      stored.set("ols-draft:new", text);
      expect(loadDraft("new")).toBeNull();
    });
});

test("한도를 넘은 글은 버리지 않는다", () => {
  const long: Draft = { ...draft, input: { ...draft.input, title: "가".repeat(500), blocks: [{ id: "1", type: "text", runs: [{ text: "나".repeat(30_000) }] }] } };
  saveDraft("new", long);
  expect(loadDraft("new")).toEqual(long);
});

describe("한 화면이 보관하는 일", () => {
  const at = (savedAt: string) => ({ ...draft, savedAt });

  test("이 화면이 읽었거나 보관한 그대로면 뒤처지지 않았다", () => {
    expect(draftKeeper("new", null).outdated()).toBe(false);
    saveDraft("new", at("1"));
    const keeper = draftKeeper("new", "1");
    expect(keeper.outdated()).toBe(false);
    expect(keeper.keep(at("2"))).toBe(true);
    expect(loadDraft("new")).toEqual(at("2"));
    expect(keeper.outdated()).toBe(false);
    expect(keeper.keep(null)).toBe(true);
    expect(loadDraft("new")).toBeNull();
    expect(keeper.outdated()).toBe(false);
  });

  test("다른 화면이 더 보관했거나 지웠으면 뒤처졌다", () => {
    const blank = draftKeeper("new", null);
    saveDraft("new", at("1"));
    expect(blank.outdated()).toBe(true);
    const keeper = draftKeeper("new", "1");
    saveDraft("new", at("2"));
    expect(keeper.outdated()).toBe(true);
    clearDraft("new");
    expect(keeper.outdated()).toBe(true);
  });

  test("이 화면의 글을 올리고 보관본을 지웠으면, 더 보관하지 않고 언제나 뒤처진 것이다", () => {
    saveDraft("new", at("1"));
    const keeper = draftKeeper("new", "1");
    keeper.discard();
    expect(loadDraft("new")).toBeNull();
    expect(keeper.outdated()).toBe(true);
    expect(keeper.keep(at("2"))).toBe(true);
    expect(loadDraft("new")).toBeNull();
  });

  test("글을 올렸으면 이 화면이 아는 보관본만 지운다. 다른 화면에서 더 쓴 글은 남긴다", () => {
    saveDraft("new", at("1"));
    const mine = draftKeeper("new", "1");
    mine.finish();
    expect(loadDraft("new")).toBeNull();
    expect(mine.outdated()).toBe(true);
    expect(mine.keep(at("2"))).toBe(true);
    expect(loadDraft("new")).toBeNull();

    const other = draftKeeper("new", null);
    saveDraft("new", at("3"));
    other.finish();
    expect(loadDraft("new")).toEqual(at("3"));
  });

  test("그만두면 보관본을 건드리지 않는다", () => {
    saveDraft("new", at("2"));
    const keeper = draftKeeper("new", "1");
    keeper.stop();
    keeper.keep(at("3"));
    keeper.keep(null);
    expect(loadDraft("new")).toEqual(at("2"));
  });

  test("보관하지 못하면 알리고, 마지막으로 보관한 것을 기억한다", () => {
    saveDraft("new", at("1"));
    const keeper = draftKeeper("new", "1");
    const { setItem } = localStorage;
    localStorage.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
    expect(keeper.keep(at("2"))).toBe(false);
    expect(keeper.outdated()).toBe(false);
    localStorage.setItem = setItem;
    expect(keeper.keep(at("3"))).toBe(true);
    expect(keeper.outdated()).toBe(false);
  });
});
