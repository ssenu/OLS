import { formatClock, parseClock } from "../lib/clock";
import { isDate } from "../lib/dates";
import { needsPlace } from "../lib/place-rule";
import { FIRST_DATE, LIMITS, MAX_SONG_SECONDS, MIN_SONG_SECONDS, TEMPS } from "../lib/post-schema";
import type { Board, Post, Song, Weather } from "../lib/types";
import { parseYouTubeUrl } from "../lib/youtube-url";
import { weatherPath, type FoundWeather } from "./lookups";
import { over, type PostState } from "./post-state";

// 글 정보 칸의 규칙: 쓴 글자를 값으로 바꾸고, 올릴 수 없는 까닭을 찾는다. 화면은 모른다.

/** 까닭이 붙는 칸. 화면에서 `info-<이름>`이 그 칸의 id다. */
export type InfoField = "title" | "board" | "date" | "place" | "placeName" | "temp" | "link" | "songTitle" | "artist" | "start" | "end";
/** missing: 필수인데 비어 있다. 아니면 쓴 것이 틀렸다. */
export type InfoProblem = { field: InfoField; reason: string; missing: boolean };
export type Reasons = Partial<Record<InfoField, string>>;

/** 바꿀 것. 받은 글을 그대로 돌려주면 바꿀 것이 없다. */
type Patch = Partial<PostState>;
type Typed = PostState["typed"];

const without = (typed: Typed, ...names: (keyof Typed)[]): Typed => Object.fromEntries(Object.entries(typed).filter(([name]) => !names.includes(name as keyof Typed)));

/** 칸을 떠났다. 읽을 수 있는 글자는 지워서 값이 대신하게 하고, 읽을 수 없으면 그대로 둔다. */
const leave = (post: PostState, name: keyof Typed, read: (text: string) => number | null | undefined): Patch => {
  const text = post.typed[name];
  return text === undefined || read(text) === undefined ? post : { typed: without(post.typed, name) };
};

/* ---------- 날씨 ---------- */

/** "-5", "−5.5", "12도" → 숫자, 비었으면 null, 읽을 수 없으면 undefined */
function parseTemp(text: string): number | null | undefined {
  const plain = text.trim().replace(/[−–—]/g, "-").replace(/\s*(도|°)$/, "");
  if (plain === "") return null;
  if (!/^-?\d{1,2}(\.\d+)?$/.test(plain)) return undefined;
  const temp = Number(plain) || 0; // -0은 0으로
  return temp >= TEMPS.min && temp <= TEMPS.max ? temp : undefined;
}

/** 이 글의 장소와 날짜의 날씨를 찾는 주소. 장소가 없으면 null */
const pathOf = ({ place, date }: PostState) => place && weatherPath(place, date);

/** 지금 찾아야 할 날씨의 주소. 직접 정했거나, 장소나 날짜가 없으면 null */
export const wantedWeather = (post: PostState, today: string) => (post.weatherMode === "auto" && !dateProblem(post.date, today) ? pathOf(post) : null);

/** 다른 장소나 다른 때에 찾은 날씨다. 새로 찾을 때까지만 남아 있다. */
export const isStaleWeather = (post: PostState) => post.weatherMode === "auto" && post.weather !== null && post.weatherFrom !== pathOf(post);

/** 이 글의 장소와 날짜에서 이미 찾은 날씨다. 이어 쓸 때 다시 찾지 않는다. */
export const hasWeather = (post: PostState) => post.weatherMode === "auto" && post.weather !== null && !isStaleWeather(post);

/** 하나를 직접 정한다. 나머지 하나가 다른 곳이나 때의 것이면 함께 남기지 않는다. */
const byHand = (post: PostState): Pick<PostState, "weather" | "temp" | "weatherMode" | "weatherFrom"> => {
  const { weather, temp } = isStaleWeather(post) ? { weather: null, temp: null } : post;
  return { weather, temp, weatherMode: "manual", weatherFrom: null };
};

export const typeTemp = (post: PostState, text: string): Patch => ({ ...byHand(post), temp: parseTemp(text) ?? null, typed: { ...post.typed, temp: text } });

/** 기온 칸을 떠났다. 읽은 글자는 값이 대신한다. */
export const leaveTemp = (post: PostState): Patch => leave(post, "temp", parseTemp);

/** null이면 날씨 없음. 그러면 기온도 쓰이지 않는다. */
export const chooseWeather = (post: PostState, weather: Weather | null): Patch =>
  weather === null ? { ...byHand(post), weather, temp: null, typed: without(post.typed, "temp") } : { ...byHand(post), weather };

/** path의 날씨를 찾았다. 못 찾았으면(null) 전에 바로 그 path에서 찾은 것만 남긴다. */
export function fillWeather(post: PostState, found: FoundWeather | null, path: string): Patch {
  const { weather, temp } = found ?? (post.weatherFrom === path ? post : { weather: null, temp: null });
  const weatherFrom = weather && path;
  if (post.weatherFrom === weatherFrom && post.weather === weather && post.temp === temp) return post;
  return { weather, temp, weatherFrom, typed: without(post.typed, "temp") };
}

/** 자동으로 찾은 날씨는 그곳의 것이라서 함께 지운다. */
export const removePlace = ({ weatherMode }: PostState): Patch => (weatherMode === "auto" ? { place: null, weather: null, temp: null, weatherFrom: null } : { place: null });

/* ---------- 노래 ---------- */

/** 확인한 링크. 새 영상이면 앞의 노래에 적은 것은 모두 사라진다. */
export function takeLink({ song, typed }: PostState, { videoId, start }: { videoId: string; start: number | null }): Patch {
  if (song?.videoId === videoId) {
    return { song: { ...song, start: start ?? song.start }, typed: start === null ? without(typed, "link") : without(typed, "link", "start") };
  }
  return { song: { videoId, title: "", artist: "", start, end: null }, typed: without(typed, "link", "start", "end") };
}

export const removeSong = ({ typed }: PostState): Patch => ({ song: null, typed: without(typed, "link", "start", "end") });

/** 노래 기능을 껐을 때 쓰는 글. 노래는 두고, 보이지 않는 칸에 적다 만 것과 잘못된 구간이 올리기를 막지 않게 지운다. */
export const withSongHidden = (post: PostState): PostState => ({
  ...post,
  song: post.song && rangeProblem(post.song) ? { ...post.song, start: null, end: null } : post.song,
  typed: without(post.typed, "link", "start", "end"),
});

type Clock = "start" | "end";

/** "1:05" → 65, 비었으면 null, 읽을 수 없으면 undefined */
function readClock(text: string): number | null | undefined {
  if (text.trim() === "") return null;
  const seconds = parseClock(text);
  return seconds === null || seconds > MAX_SONG_SECONDS ? undefined : seconds;
}

export const typeClock = ({ song, typed }: PostState, which: Clock, text: string): Patch => ({
  song: song && { ...song, [which]: readClock(text) ?? null },
  typed: { ...typed, [which]: text },
});

/** 시간 칸을 떠났다. 읽은 글자는 1:05의 모양이 된다. */
export const leaveClock = (post: PostState, which: Clock): Patch => leave(post, which, readClock);

/** 손잡이 하나를 옮긴다. 구간은 10초 이상이고 곡 밖으로 나가지 않는다. 처음과 끝에 닿으면 null(안 정함)이다. length: 곡의 길이(초) */
export function cutTo({ start, end }: Pick<Song, "start" | "end">, which: Clock, seconds: number, length: number): Pick<Song, "start" | "end"> {
  if (which === "start") return { start: Math.max(0, Math.round(Math.min(seconds, Math.min(end ?? length, length) - MIN_SONG_SECONDS))) || null, end };
  const to = Math.round(Math.max(seconds, (start ?? 0) + MIN_SONG_SECONDS));
  return { start, end: to < length ? to : null };
}

/** 손잡이와 "여기부터", "여기까지". 그 시간 칸에 적다 만 글자는 사라진다. */
export const setClock = ({ song, typed }: PostState, which: Clock, seconds: number, length: number): Patch => ({
  song: song && { ...song, ...cutTo(song, which, seconds, length) },
  typed: without(typed, which),
});

/** 정한 구간을 글에서처럼 틀 수 있다. */
export const canPlayPart = ({ song, typed }: PostState) => song !== null && !clockProblem(typed.start) && !clockProblem(typed.end) && !rangeProblem(song);

/** 시간 칸에 보일 글자 */
export function clockText({ song, typed }: PostState, which: Clock): string {
  const seconds = song?.[which] ?? null;
  return typed[which] ?? (seconds === null ? "" : formatClock(seconds));
}

/* ---------- 까닭 ---------- */

/** 고치는 글의 저장된 모습 가운데 여기서 보는 것. 새 글이면 null */
export type Stored = Pick<Post, "boardId" | "place"> | null;

/** 지금 이대로는 올릴 수 없는 까닭. 데려갈 순서대로다. today는 이 기기의 YYYY-MM-DD */
export function infoProblems(post: PostState, boards: Board[], today: string, stored: Stored = null): InfoProblem[] {
  const { title, boardId, date, place, song, typed } = post;
  const board = boards.find(({ id }) => id === boardId);
  const missing = (field: InfoField, reason: string) => ({ field, reason, missing: true });
  const wrong = (field: InfoField, reason: string | null | false) => (reason ? { field, reason, missing: false } : null);
  const link = typed.link?.trim();
  return [
    title.trim() === "" && missing("title", "제목을 적어 주세요"),
    !board && missing("board", "게시판을 골라 주세요"),
    date === "" ? missing("date", "날짜를 골라 주세요") : wrong("date", dateProblem(date, today)),
    board && !place && needsPlace(board, stored) && missing("place", "이 게시판은 장소가 필요해요. 찾아서 고르거나 지도에서 찍어 주세요"),
    place && (place.name.trim() === "" ? missing("placeName", "장소 이름을 적어 주세요") : wrong("placeName", over("장소 이름은", place.name.trim().length, LIMITS.placeName))),
    wrong("temp", parseTemp(typed.temp ?? "") === undefined && `기온은 ${TEMPS.min}에서 ${TEMPS.max} 사이의 숫자로 적어 주세요`),
    wrong("link", !!link && !parseYouTubeUrl(link) && "유튜브 링크를 넣어 주세요"),
    song && wrong("songTitle", over("곡 제목은", song.title.trim().length, LIMITS.song)),
    song && wrong("artist", over("가수 이름은", song.artist.trim().length, LIMITS.song)),
    song && wrong("start", clockProblem(typed.start)),
    song && wrong("end", clockProblem(typed.end) ?? (clockProblem(typed.start) ? null : rangeProblem(song))),
  ].filter((problem) => !!problem);
}

export function dateProblem(date: string, today: string): string | null {
  if (!isDate(date) || date < FIRST_DATE) return "날짜를 확인해 주세요";
  return date > today ? "미래 날짜는 쓸 수 없어요" : null;
}

const clockProblem = (text = "") => (readClock(text) === undefined ? "시간은 1:05처럼 적어 주세요" : null);

function rangeProblem({ start, end }: { start: number | null; end: number | null }): string | null {
  if (end === null) return null;
  const from = start ?? 0;
  if (end <= from) return "끝은 시작보다 뒤여야 해요";
  return end - from < MIN_SONG_SECONDS ? `노래 구간은 ${MIN_SONG_SECONDS}초 이상이어야 해요` : null;
}

/**
 * 지금 칸 옆에 보일 까닭. 빠진 것은 올리기를 눌러 본(tried) 뒤에, 틀린 것은 그 칸을 다 쓴 뒤에 보인다.
 * typing: 지금 쓰고 있는 칸
 */
export function shownReasons(problems: InfoProblem[], tried: boolean, typing: InfoField | null): Reasons {
  // 시작을 쓰는 동안에는 구간이 아직 정해지지 않았다.
  const waiting = ({ field }: InfoProblem) => field === typing || (field === "end" && typing === "start");
  return Object.fromEntries(problems.filter((problem) => tried || (!problem.missing && !waiting(problem))).map(({ field, reason }) => [field, reason]));
}
