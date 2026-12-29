export const WEATHERS = ["clear", "partly", "cloudy", "rain", "snow"] as const;
export type Weather = (typeof WEATHERS)[number];

export const TIMES = ["day", "sunset", "night"] as const;
export type TimeOfDay = (typeof TIMES)[number];

/** 줄바꿈은 text 안의 \n */
export type Run = { text: string; bold?: true };

export type Block = { id: string } & (
  | { type: "text"; runs: Run[] }
  | { type: "photo"; photoId: string; caption: string }
  | { type: "pair"; photoIds: [string, string] }
  | { type: "heading"; text: string }
  | { type: "divider" }
);

export type Place = { name: string; lat: number; lng: number };

export type Song = { videoId: string; title: string; artist: string; start: number | null; end: number | null };

export type Board = { id: string; slug: string; name: string; position: number; showPins: boolean };

export type PostInput = {
  boardId: string;
  title: string;
  /** YYYY-MM-DD */
  date: string;
  time: TimeOfDay;
  weather: Weather | null;
  temp: number | null;
  place: Place | null;
  song: Song | null;
  blocks: Block[];
  coverPhotoId: string | null;
};

export type Post = PostInput & { id: string; author: string; createdAt: string; updatedAt: string };

export type PostSummary = Pick<Post, "id" | "boardId" | "title" | "date" | "time" | "weather" | "temp" | "song"> & {
  boardName: string;
  /** 좌표는 핀에만 있다. */
  place: Pick<Place, "name"> | null;
  /** 사진 ID */
  cover: string | null;
  excerpt: string;
};

export type PostLink = { id: string; title: string };
