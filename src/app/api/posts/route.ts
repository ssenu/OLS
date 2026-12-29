import { postCreateSchema } from "../../../lib/post-schema";
import { listBoards } from "../../../server/boards";
import { fail, handle, noStore, readInput } from "../../../server/http";
import { checkPost } from "../../../server/post-check";
import { createPost, getPost, isSamePost, listPosts } from "../../../server/posts";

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
  const body = await readInput(req, BODY_LIMIT, postCreateSchema);
  if (body instanceof Response) return body;
  const { id, ...input } = body;
  // 여기부터 저장까지는 await 없이 이어진다.
  // 답을 못 받은 화면은 같은 id로 다시 보낸다. 그 사이 글이 달라졌으면 말없이 덮지 않는다.
  const posted = id === undefined ? null : getPost(id);
  if (posted) {
    if (isSamePost(posted, input)) return Response.json({ id }, { status: 201 });
    return Response.json({ error: "이 글은 이미 올라가 있어요", updatedAt: posted.updatedAt }, { status: 409 });
  }
  const refused = checkPost(input, new Date());
  if (refused) return refused;
  return Response.json({ id: createPost(input, user.id, id).id }, { status: 201 });
});
