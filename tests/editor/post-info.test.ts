import { describe, expect, test } from "vitest";
import {
  chooseWeather,
  cutTo,
  fillWeather,
  infoProblems,
  isStaleWeather,
  leaveClock,
  leaveTemp,
  removePlace,
  shownReasons,
  takeLink,
  typeClock,
  typeTemp,
  wantedWeather,
  withSongHidden,
  type InfoField,
} from "../../src/editor/post-info";
import { startPost, toDraft, toPostInput, type PostState } from "../../src/editor/post-state";
import { postInputSchema } from "../../src/lib/post-schema";
import type { Board, Song, Weather } from "../../src/lib/types";

const TODAY = "2026-12-29";
const boards: Board[] = [
  { id: "b1", slug: "date", name: "데이트", position: 0, showPins: true },
  { id: "b2", slug: "daily", name: "일상", position: 1, showPins: false },
];
const place = { name: "서울숲", lat: 37.5, lng: 127 };
const song: Song = { videoId: "abcdefghijk", title: "밤편지", artist: "아이유", start: null, end: null };

const post = (change: Partial<PostState> = {}): PostState => ({ ...startPost({ initial: null, draft: null, boards, today: TODAY }), title: "제목", place, ...change });
const after = (before: PostState, patch: Partial<PostState>): PostState => ({ ...before, ...patch });
const problems = (state: PostState) => infoProblems(state, boards, TODAY).map(({ field, reason }) => [field, reason]);
const fields = (state: PostState) => infoProblems(state, boards, TODAY).map(({ field }) => field);

describe("노래의 두 끝", () => {
  test("10초보다 좁히지 못한다", () => {
    expect(cutTo({ start: 42, end: 137 }, "start", 135, 253)).toEqual({ start: 127, end: 137 });
    expect(cutTo({ start: 42, end: 137 }, "end", 43, 253)).toEqual({ start: 42, end: 52 });
    expect(cutTo({ start: null, end: null }, "start", 250, 253)).toEqual({ start: 243, end: null });
    expect(cutTo({ start: null, end: 137 }, "end", 0, 253)).toEqual({ start: null, end: 10 });
  });

  test("처음과 끝에 닿으면 안 정한 것", () => {
    expect(cutTo({ start: 42, end: null }, "start", 0, 253)).toEqual({ start: null, end: null });
    expect(cutTo({ start: 42, end: 137 }, "start", -5, 253)).toEqual({ start: null, end: 137 });
    expect(cutTo({ start: 42, end: 137 }, "end", 400, 253)).toEqual({ start: 42, end: null });
    expect(cutTo({ start: 42, end: 137 }, "end", 253, 253)).toEqual({ start: 42, end: null });
  });

  test("초는 정수", () => expect(cutTo({ start: null, end: null }, "start", 12.6, 253).start).toBe(13));

  test("곡보다 길게 적어 둔 끝이나 10초도 안 되는 곡에서도 곡 밖으로 나가지 않는다", () => {
    expect(cutTo({ start: null, end: 900 }, "start", 800, 253)).toEqual({ start: 243, end: 900 });
    expect(cutTo({ start: null, end: null }, "start", 5, 8)).toEqual({ start: null, end: null });
    expect(cutTo({ start: 250, end: 260 }, "end", 100, 253)).toEqual({ start: 250, end: null });
  });
});

describe("필수 항목", () => {
  test("다 있으면 막지 않는다", () => {
    expect(problems(post())).toEqual([]);
    expect(problems(post({ boardId: "b2", place: null }))).toEqual([]);
  });

  test("빠진 것은 제목, 게시판, 날짜, 장소의 순서로", () => {
    expect(problems(post({ title: " ", boardId: "지운 게시판", date: "", place: null }))).toEqual([
      ["title", "제목을 적어 주세요"],
      ["board", "게시판을 골라 주세요"],
      ["date", "날짜를 골라 주세요"],
    ]);
    expect(fields(post({ title: "", date: "", place: null }))).toEqual(["title", "date", "place"]);
    expect(problems(post({ place: null }))).toEqual([["place", "이 게시판은 장소가 필요해요. 찾아서 고르거나 지도에서 찍어 주세요"]]);
    expect(infoProblems(post({ title: "", place: null }), boards, TODAY).every(({ missing }) => missing)).toBe(true);
  });

  test("장소 없이 올렸던 글은 그 게시판에 있는 동안 장소가 없어도 된다", () => {
    const old = { boardId: "b1", place: null };
    const edited = (change: Partial<PostState>, stored: Parameters<typeof infoProblems>[3]) => infoProblems(post(change), boards, TODAY, stored).map(({ field }) => field);
    expect(edited({ place: null }, old)).toEqual([]);
    expect(edited({ place: null }, { boardId: "b1", place })).toEqual(["place"]);
    expect(edited({ place: null }, { boardId: "b2", place: null })).toEqual(["place"]);
    expect(edited({ place: null }, null)).toEqual(["place"]);
    expect(edited({ place: { ...place, name: "" } }, old)).toEqual(["placeName"]);
  });

  test("손으로 찍은 핀에는 이름이 필요하다. 장소가 선택인 게시판에서도", () => {
    expect(problems(post({ boardId: "b2", place: { ...place, name: " " } }))).toEqual([["placeName", "장소 이름을 적어 주세요"]]);
    expect(problems(post({ place: { ...place, name: "가".repeat(101) } }))).toEqual([["placeName", "장소 이름은 100자까지 쓸 수 있어요 (지금 101자)"]]);
  });

  test("날짜는 오늘까지. 있을 수 없는 날짜도 막는다", () => {
    expect(problems(post({ date: TODAY }))).toEqual([]);
    expect(problems(post({ date: "2026-12-30" }))).toEqual([["date", "미래 날짜는 쓸 수 없어요"]]);
    for (const date of ["0202-12-01", "2026-02-30"]) expect(problems(post({ date }))).toEqual([["date", "날짜를 확인해 주세요"]]);
  });
});

describe("기온", () => {
  const rainy = post({ weather: "rain", temp: 3, weatherMode: "manual" });

  test.each([
    ["-5", -5],
    [" -5 ", -5],
    // 아이폰의 자동 고침이 바꿔 놓는 빼기표
    ["−5", -5],
    ["–5", -5],
    ["-5.5", -5.5],
    ["12도", 12],
    ["12°", 12],
    ["-0", 0],
    ["", null],
  ])("%j → %j", (text, temp) => {
    const typed = after(rainy, typeTemp(rainy, text));
    expect(typed.temp).toBe(temp);
    expect(typed.weatherMode).toBe("manual");
    expect(problems(typed)).toEqual([]);
    // 쓰는 동안에는 쓴 글자 그대로 보인다. 떠나면 값으로 보인다.
    expect(typed.typed.temp).toBe(text);
    expect(leaveTemp(typed).typed).toEqual({});
  });

  test.each(["-", "춥다", "1-2", "--5", "61", "-91"])("%j는 읽을 수 없어서 막고, 쓴 글자는 남는다", (text) => {
    const typed = after(rainy, typeTemp(rainy, text));
    expect(problems(typed)).toEqual([["temp", "기온은 -90에서 60 사이의 숫자로 적어 주세요"]]);
    expect(after(typed, leaveTemp(typed)).typed.temp).toBe(text);
  });
});

/** 그 글의 장소와 때에 찾은 날씨를 채운 글 */
const filled = (state: PostState, weather: Weather = "rain", temp = 12) => after(state, fillWeather(state, { weather, temp }, wantedWeather(state, TODAY)!));

describe("날씨", () => {
  test("고르면 직접 정한 것이 된다. 기온은 그대로 두고, '없음'이면 기온도 지운다", () => {
    const auto = filled(post());
    expect(after(auto, chooseWeather(auto, "snow"))).toMatchObject({ weather: "snow", temp: 12, weatherMode: "manual" });
    const half = after(auto, typeTemp(auto, "-"));
    expect(after(half, chooseWeather(half, null))).toMatchObject({ weather: null, temp: null, weatherMode: "manual", typed: {} });
  });

  test("장소를 지우면 그곳에서 찾은 날씨도 지운다. 직접 고른 날씨는 남는다", () => {
    const auto = post({ weather: "rain", temp: 12 });
    expect(after(auto, removePlace(auto))).toMatchObject({ place: null, weather: null, temp: null });
    const manual = post({ weather: "rain", temp: 12, weatherMode: "manual" });
    expect(after(manual, removePlace(manual))).toMatchObject({ place: null, weather: "rain", temp: 12 });
  });

  test("장소와 날짜가 있고 자동일 때만 찾는다. 핀을 조금 옮긴 것은 같은 날씨다", () => {
    const wanted = wantedWeather(post(), TODAY);
    expect(wanted).toBe("/api/weather?lat=37.5&lng=127&date=2026-12-29&time=day");
    expect(wantedWeather(post({ place: { ...place, name: "옆 골목", lat: 37.5038, lng: 126.9962 } }), TODAY)).toBe(wanted);
    expect(wantedWeather(post({ place: { ...place, lat: 37.52 } }), TODAY)).not.toBe(wanted);
    for (const none of [{ place: null }, { weatherMode: "manual" as const }, { date: "" }, { date: "2026-12-30" }]) expect(wantedWeather(post(none), TODAY)).toBeNull();
  });

  test("찾은 날씨는 그 날짜와 장소에서만 믿는다", () => {
    const rainy = filled(post());
    expect(isStaleWeather(rainy)).toBe(false);
    for (const change of [{ date: "2026-12-01" }, { place: { ...place, lat: 35 } }, { date: "" }]) expect(isStaleWeather({ ...rainy, ...change })).toBe(true);
    expect(isStaleWeather({ ...rainy, place: { ...place, name: "이름만" } })).toBe(false);
    // 어느 때의 것인지 모르는 날씨도 믿지 않는다. 직접 정한 것은 언제나 그 글의 것이다.
    expect(isStaleWeather(post({ weather: "rain", temp: 12 }))).toBe(true);
    expect(isStaleWeather({ ...post({ weather: "rain", temp: 12 }), weatherMode: "manual" })).toBe(false);
  });

  test("못 찾았으면 그때의 날씨만 남기고, 다른 때의 것은 지운다", () => {
    const rainy = filled(post());
    expect(fillWeather(rainy, null, wantedWeather(rainy, TODAY)!)).toBe(rainy);
    const empty = post();
    expect(fillWeather(empty, null, wantedWeather(empty, TODAY)!)).toBe(empty);
    // 이어 쓰는 글에 같은 날씨를 또 찾았으면 바뀐 것이 없어서, 보관본을 새로 쓰지 않는다.
    expect(fillWeather(rainy, { weather: "rain", temp: 12 }, wantedWeather(rainy, TODAY)!)).toBe(rainy);
    // 날짜를 바꿨다가 되돌렸는데 두 번째에 못 찾은 것
    const other = filled({ ...rainy, date: "2026-12-02" }, "snow", -9);
    const back = { ...other, date: rainy.date };
    expect(after(back, fillWeather(back, null, wantedWeather(back, TODAY)!))).toMatchObject({ weather: null, temp: null, weatherMode: "auto" });
  });

  test("다른 때의 날씨가 남아 있을 때 하나를 직접 정하면, 나머지 하나는 버린다", () => {
    const stale = { ...filled(post()), date: "2026-07-01" };
    expect(after(stale, chooseWeather(stale, "clear"))).toMatchObject({ weather: "clear", temp: null, weatherMode: "manual" });
    expect(after(stale, typeTemp(stale, "30"))).toMatchObject({ weather: null, temp: 30, weatherMode: "manual" });
    const current = filled(post());
    expect(after(current, typeTemp(current, "9"))).toMatchObject({ weather: "rain", temp: 9 });
  });
});

describe("노래 링크", () => {
  test("새 링크는 앞의 노래를 모두 바꾼다. 링크의 시작 시간이 시작 지점이다", () => {
    const old = post({ song: { ...song, start: 30, end: 90 }, typed: { link: "youtu.be/ABCDEFGHIJK?t=65", start: "어", end: "1:3", temp: "-" } });
    expect(after(old, takeLink(old, { videoId: "ABCDEFGHIJK", start: 65 }))).toMatchObject({
      song: { videoId: "ABCDEFGHIJK", title: "", artist: "", start: 65, end: null },
    });
    expect(takeLink(old, { videoId: "ABCDEFGHIJK", start: 65 }).typed).toEqual({ temp: "-" });
  });

  test("같은 영상의 링크면 적어 둔 것은 남고, 링크에 시간이 있으면 시작만 바뀐다", () => {
    const same = post({ song: { ...song, start: 30, end: 90 }, typed: { link: "youtu.be/abcdefghijk", end: "1:" } });
    expect(takeLink(same, { videoId: song.videoId, start: null })).toEqual({ song: { ...song, start: 30, end: 90 }, typed: { end: "1:" } });
    expect(takeLink(same, { videoId: song.videoId, start: 5 }).song).toEqual({ ...song, start: 5, end: 90 });
  });

  test("영상 링크가 아닌 글자가 남아 있으면 막는다. 비어 있으면 노래가 없는 것이다", () => {
    expect(problems(post({ typed: { link: "노래 제목" } }))).toEqual([["link", "유튜브 링크를 넣어 주세요"]]);
    expect(problems(post({ typed: { link: " " } }))).toEqual([]);
  });

  test("제목과 가수의 한도", () => {
    expect(problems(post({ song: { ...song, title: "가".repeat(201), artist: "나".repeat(200) } }))).toEqual([["songTitle", "곡 제목은 200자까지 쓸 수 있어요 (지금 201자)"]]);
  });
});

describe("노래 구간", () => {
  const withTimes = (start: string, end: string) => {
    let state = post({ song });
    state = after(state, typeClock(state, "start", start));
    return after(state, typeClock(state, "end", end));
  };

  test("1:05처럼 적은 것을 초로 바꾸고, 떠나면 같은 모양으로 보인다", () => {
    const state = withTimes("65", "1:48");
    expect(state.song).toMatchObject({ start: 65, end: 108 });
    expect(state.typed).toEqual({ start: "65", end: "1:48" });
    expect(after(state, leaveClock(state, "start")).typed).toEqual({ end: "1:48" });
    expect(problems(state)).toEqual([]);
    expect(withTimes("", "").song).toMatchObject({ start: null, end: null });
  });

  test.each([
    ["1:5", "", "start", "시간은 1:05처럼 적어 주세요"],
    ["", "한참 뒤", "end", "시간은 1:05처럼 적어 주세요"],
    ["100000", "", "start", "시간은 1:05처럼 적어 주세요"],
    ["1:05", "0:40", "end", "끝은 시작보다 뒤여야 해요"],
    ["1:05", "1:05", "end", "끝은 시작보다 뒤여야 해요"],
    ["1:05", "1:14", "end", "노래 구간은 10초 이상이어야 해요"],
    ["", "0:09", "end", "노래 구간은 10초 이상이어야 해요"],
  ] as const)("%j에서 %j까지는 막는다", (start, end, field, reason) => {
    const state = withTimes(start, end);
    expect(problems(state)).toEqual([[field, reason]]);
  });

  test("읽을 수 없는 시간은 칸을 떠나도 그대로 남는다", () => {
    const state = withTimes("1:5", "");
    expect(after(state, leaveClock(state, "start")).typed.start).toBe("1:5");
  });

  test("화면이 막지 않은 구간은 서버도 받는다", () => {
    for (const [start, end] of [["1:05", "1:15"], ["", "0:10"], ["1:05", ""]] as const) {
      const state = withTimes(start, end);
      expect(problems(state)).toEqual([]);
      expect(postInputSchema.safeParse(toPostInput(state)).success).toBe(true);
    }
  });
});

describe("까닭을 보일 때", () => {
  const reasons = (state: PostState, tried: boolean, typing: InfoField | null = null) => Object.keys(shownReasons(infoProblems(state, boards, TODAY), tried, typing));

  test("빠진 것은 올리기를 눌러 본 뒤에, 틀린 것은 바로", () => {
    const state = post({ title: "", place: null, typed: { link: "노래 제목" } });
    expect(reasons(state, false)).toEqual(["link"]);
    expect(reasons(state, true)).toEqual(["title", "place", "link"]);
  });

  test("쓰고 있는 칸은 다 쓸 때까지 기다린다. 시작을 쓰는 동안에는 구간도", () => {
    const state = post({ song: { ...song, start: 100, end: 65 } });
    expect(reasons(state, false)).toEqual(["end"]);
    expect(reasons(state, false, "end")).toEqual([]);
    expect(reasons(state, false, "start")).toEqual([]);
    expect(reasons(state, false, "temp")).toEqual(["end"]);
    // 눌러 본 뒤에는 고쳐질 때까지 보인다.
    expect(reasons(state, true, "end")).toEqual(["end"]);
  });
});

test("다 쓰지 못한 글자도 보관되고, 저장할 글에는 들어가지 않는다", () => {
  const state = post({ typed: { link: "youtu.be/", start: "1:", temp: "-" } });
  const draft = JSON.parse(JSON.stringify(toDraft(state, "2026-12-29T00:00:00.000Z")));
  expect(startPost({ initial: null, draft, boards, today: TODAY }).typed).toEqual(state.typed);
  expect(draft.input).not.toHaveProperty("typed");
  expect(toPostInput(state)).not.toHaveProperty("typed");
});

describe("노래 기능을 껐을 때", () => {
  test("노래는 두고, 적다 만 링크와 구간만 지운다", () => {
    const hidden = withSongHidden(post({ song: { ...song, start: 5, end: 65 }, typed: { link: "링크 아님", start: "1:0x", end: "?", temp: "1x" } }));
    expect(hidden.song).toEqual({ ...song, start: 5, end: 65 });
    expect(hidden.typed).toEqual({ temp: "1x" });
  });
  test("올릴 수 없는 구간은 비운다", () => expect(withSongHidden(post({ song: { ...song, start: 60, end: 62 } })).song).toEqual(song));
  test("노래가 없으면 없는 그대로", () => expect(withSongHidden(post()).song).toBeNull());
});
