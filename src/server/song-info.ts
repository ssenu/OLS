import { env } from "./env";
import { badShape, badStatus, fetchOutside, logOutsideFailure } from "./http";

type SongInfo = { status: "ok"; title: string; artist: string } | { status: "blocked" | "not-found" | "unavailable" };

/** 영상의 제목과 가수. 퍼가기가 막혔거나 없는 영상이면 그렇게 알린다. */
export async function songInfo(videoId: string): Promise<SongInfo> {
  try {
    const res = await fetchOutside(env().urls.oembed, {
      format: "json",
      url: `https://www.youtube.com/watch?v=${videoId}`,
    });
    if (res.status === 401 || res.status === 403) return { status: "blocked" };
    if (res.status === 400 || res.status === 404) return { status: "not-found" };
    if (!res.ok) throw badStatus(res.status);
    const { title, author_name } = ((await res.json()) ?? {}) as Record<string, unknown>;
    if (typeof title !== "string" || typeof author_name !== "string") throw badShape();
    // 유튜브 뮤직이 자동으로 만든 채널은 "가수 - Topic"이다.
    return { status: "ok", title, artist: author_name.replace(/ - Topic$/, "") };
  } catch (error) {
    logOutsideFailure("노래 정보 조회", error);
    return { status: "unavailable" };
  }
}
