import { MAX_PHOTO_BYTES } from "../../../lib/photo-limit";
import { fail, handle } from "../../../server/http";
import { savePhoto } from "../../../server/photos";

// Content-Length에는 사진 말고 multipart 머리글도 들어 있어서 조금 여유를 둔다.
const MULTIPART_ROOM = 1024 * 1024;

const tooLarge = () => fail(413, "사진 한 장은 40MB까지 올릴 수 있어요");

export const POST = handle(async (req) => {
  if (Number(req.headers.get("content-length")) > MAX_PHOTO_BYTES + MULTIPART_ROOM) return tooLarge();

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return fail(400, "올릴 사진을 골라 주세요.");
  if (file.size > MAX_PHOTO_BYTES) return tooLarge();

  const result = await savePhoto(Buffer.from(await file.arrayBuffer()));
  if (result === "unsupported") return fail(415, "JPEG, PNG, WebP, HEIC 사진만 올릴 수 있어요");
  if (result === "too-large") return tooLarge();
  return Response.json(result, { status: 201 });
});
