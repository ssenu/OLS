import { boardChangeSchema } from "../../../../lib/post-schema";
import { deleteBoard, listBoards, updateBoard } from "../../../../server/boards";
import { fail, handle, readInput, SMALL_BODY } from "../../../../server/http";

const missing = () => fail(404, "없는 게시판이에요");

export const PUT = handle(async (req, { params }) => {
  const input = await readInput(req, SMALL_BODY, boardChangeSchema);
  if (input instanceof Response) return input;
  const board = updateBoard(params.id!, input);
  if (board === "not-found") return missing();
  if (board === "duplicate") return fail(409, "같은 이름의 게시판이 있어요");
  return Response.json(board);
});

export const DELETE = handle(async (_req, { params }) => {
  const boards = listBoards();
  // 글을 쓰려면 게시판이 하나는 있어야 한다.
  if (boards.length === 1 && boards[0]!.id === params.id) return fail(409, "게시판은 하나 이상 있어야 해요");
  const result = deleteBoard(params.id!);
  if (result === "not-found") return missing();
  if (result === "has-posts") return fail(409, "글이 있는 게시판은 지울 수 없어요");
  return new Response(null, { status: 204 });
});
