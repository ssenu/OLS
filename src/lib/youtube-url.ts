const SHORT_HOST = "youtu.be";
const HOSTS = ["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", SHORT_HOST];

/** t 값: 65, 65s, 1m5s, 1h2m3s */
function parseStart(value: string | null): number | null {
  const match = /^(?=.)(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(value ?? "");
  if (!match) return null;
  const [, h = 0, m = 0, s = 0] = match;
  return Number(h) * 3600 + Number(m) * 60 + Number(s);
}

function videoIdOf(url: URL): string | null {
  const [first, second, ...rest] = url.pathname.split("/").filter(Boolean);
  if (rest.length > 0) return null;
  if (url.host === SHORT_HOST) return second ? null : (first ?? null);
  if (first === "watch") return second ? null : url.searchParams.get("v");
  if (first === "shorts" || first === "embed" || first === "live") return second ?? null;
  return null;
}

/** 유튜브 영상 링크에서 영상 ID와 시작 지점(초)을 꺼낸다. 영상 링크가 아니면 null. */
export function parseYouTubeUrl(input: string): { videoId: string; start: number | null } | null {
  const text = input.trim();
  const url = URL.parse(text.includes("://") ? text : `https://${text}`);
  if (!url || !["http:", "https:"].includes(url.protocol) || !HOSTS.includes(url.host)) return null;
  const videoId = videoIdOf(url);
  // /embed/videoseries는 재생목록인데 길이가 영상 ID와 같다.
  if (!videoId || videoId === "videoseries" || !/^[\w-]{11}$/.test(videoId)) return null;
  return { videoId, start: parseStart(url.searchParams.get("t") ?? url.searchParams.get("start")) };
}
