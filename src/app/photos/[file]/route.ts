import { readPhotoFile } from "../../../server/photo-files";

/** If-None-Match에 이 이름표가 있는지. 앞에 있는 Cloudflare가 약한 것(W/)으로 바꿔 놓은 것도 같은 것으로 본다. */
const has = (header: string | null, etag: string) =>
  (header ?? "").split(",").some((tag) => ["*", etag].includes(tag.trim().replace(/^W\//, "")));

/** 글처럼 사진도 누구나 볼 수 있다. 지운 사진이 오래 남지 않게 하루까지만 캐시한다. */
export async function GET(req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const bytes = await readPhotoFile(file);
  if (!bytes) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  // 한 이름의 파일은 바뀌지 않아서 이름이 곧 이름표다. 하루가 지나면 브라우저는 사진이 아직 있는지만 묻는다.
  const etag = `"${file}"`;
  const headers = { ETag: etag, "Cache-Control": "public, max-age=86400" };
  if (has(req.headers.get("if-none-match"), etag)) return new Response(null, { status: 304, headers });
  return new Response(bytes, { headers: { ...headers, "Content-Type": "image/webp" } });
}
