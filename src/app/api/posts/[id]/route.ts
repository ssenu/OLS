import { postUpdateSchema } from "../../../../lib/post-schema";
import { fail, handle, readInput } from "../../../../server/http";
import { deletePhotos } from "../../../../server/photos";
import { checkPost } from "../../../../server/post-check";
import { deletePost, getPost, updatePost } from "../../../../server/posts";

const BODY_LIMIT = 4 * 1024 * 1024;

const missing = () => fail(404, "없는 글이에요");

export const PUT = handle(async (req, { params }) => {
  const input = await readInput(req, BODY_LIMIT, postUpdateSchema);
  if (input instanceof Response) return input;
  // 검사부터 저장까지는 await 없이 이어진다.
  // 지워진 글은 사진도 지워졌을 수 있어서, "사진이 없다"보다 먼저 알린다.
  const stored = getPost(params.id!);
  if (!stored) return missing();
  const refused = checkPost(input, new Date(), stored);
  if (refused) return refused;

  const post = updatePost(params.id!, input, input.expectedUpdatedAt);
  if (post === "not-found") return missing();
  // 덮어쓰기로 하면 이 updatedAt을 보낸다.
  if (post === "conflict") return Response.json({ error: "그 사이 글이 바뀌었어요", updatedAt: getPost(params.id!)!.updatedAt }, { status: 409 });
  return Response.json({ id: post.id, updatedAt: post.updatedAt });
});

export const DELETE = handle(async (_req, { params }) => {
  const removed = deletePost(params.id!);
  if (removed === "not-found") return missing();
  try {
    await deletePhotos(removed.photoIds);
  } catch (error) {
    // 글은 이미 지워졌다.
    console.error("지운 글의 사진 파일을 지우지 못했어요", error);
  }
  return new Response(null, { status: 204 });
});
