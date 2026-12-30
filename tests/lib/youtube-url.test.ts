import { expect, test } from "vitest";
import { parseYouTubeUrl } from "../../src/lib/youtube-url";

const ID = "dQw4w9WgXcQ";

test.each([
  [`https://www.youtube.com/watch?v=${ID}`, null],
  [`https://youtu.be/${ID}?t=65`, 65],
  [`https://youtu.be/${ID}?si=x&t=1m5s`, 65],
  [`https://youtu.be/${ID}?t=65s`, 65],
  [`https://youtu.be/${ID}?t=1h2m3s`, 3723],
  [`https://youtu.be/${ID}?t=abc`, null],
  [`https://music.youtube.com/watch?v=${ID}&list=x`, null],
  [`https://youtube.com/shorts/${ID}`, null],
  [`https://m.youtube.com/watch?v=${ID}&start=9`, 9],
  [`https://www.youtube.com/embed/${ID}?start=30`, 30],
  [`https://www.youtube.com/live/${ID}?si=x`, null],
  [`http://youtu.be/${ID}/`, null],
  [`  youtu.be/${ID}?t=5 `, 5],
  [`www.youtube.com/watch?v=${ID}`, null],
  [`HTTPS://WWW.YOUTUBE.COM/watch?v=${ID}`, null],
])("%s", (url, start) => expect(parseYouTubeUrl(url)).toEqual({ videoId: ID, start }));

test.each([
  "",
  "아무 글",
  `https://evil.example/watch?v=${ID}`,
  `https://youtube.com.evil.example/watch?v=${ID}`,
  `https://notyoutube.com/watch?v=${ID}`,
  `https://youtube.com:8080/watch?v=${ID}`,
  `ftp://youtube.com/watch?v=${ID}`,
  `javascript:alert(1)`,
  "https://youtu.be/짧음",
  "https://youtu.be/dQw4w9WgXc",
  `https://youtu.be/${ID}x`,
  `https://youtu.be/${ID}/more`,
  `https://www.youtube.com/channel/${ID}`,
  `https://www.youtube.com/?v=${ID}`,
  "https://www.youtube.com/embed/videoseries?list=x",
])("%s → null", (url) => expect(parseYouTubeUrl(url)).toBeNull());
