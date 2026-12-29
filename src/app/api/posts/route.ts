import { postInputSchema } from "../../../lib/post-schema";
import { listBoards } from "../../../server/boards";
import { fail, handle, noStore, readInput } from "../../../server/http";
import { checkPost } from "../../../server/post-check";
import { createPost, listPosts } from "../../../server/posts";

const BODY_LIMIT = 4 * 1024 * 1024;

/** 누구나 읽는 목록. */
export const GET = noStore(async (req: Request) => {
  const query = new URL(req.url).searchParams;
  const slug = query.get("board");
  const board = listBoards().find((b) => b.slug === slug);
  if (slug !== null && !board) return fail(404, "없는 게시판이에요");
  return Response.json(listPosts({ boardId: board?.id, cursor: query.get("cursor") ?? undefined }));
});

export const POST = handle(async (req, { user }) => {
  const input = await readInput(req, BODY_LIMIT, postInputSchema);
  if (input instanceof Response) return input;
  // 검사부터 저장까지는 await 없이 이어진다.
  const refused = checkPost(input, new Date());
  if (refused) return refused;
  return Response.json({ id: createPost(input, user.id).id }, { status: 201 });
});
