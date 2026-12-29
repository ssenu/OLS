import { parseYouTubeUrl } from "../../../lib/youtube-url";
import { fail, handle, noStore } from "../../../server/http";
import { songInfo } from "../../../server/song-info";

export const GET = noStore(
  handle(async (req) => {
    const link = parseYouTubeUrl(new URL(req.url).searchParams.get("url") ?? "");
    if (!link) return fail(400, "유튜브 링크를 넣어 주세요");
    return Response.json({ ...link, ...(await songInfo(link.videoId)) });
  }),
);
