import { readPhotoFile } from "../../../server/photo-files";

/** 글처럼 사진도 누구나 볼 수 있다. 지운 사진이 오래 남지 않게 하루까지만 캐시한다. */
export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const bytes = await readPhotoFile((await params).file);
  if (!bytes) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(bytes, {
    headers: {
      "Content-Type": "image/webp",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=86400",
    },
  });
}
