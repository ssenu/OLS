import { boardOrderSchema, boardSchema } from "../../../lib/post-schema";
import { createBoard, listBoards, reorderBoards } from "../../../server/boards";
import { fail, handle, readInput, SMALL_BODY } from "../../../server/http";

export const POST = handle(async (req) => {
  const input = await readInput(req, SMALL_BODY, boardSchema);
  if (input instanceof Response) return input;
  const board = createBoard(input);
  if (board === "duplicate") return fail(409, "같은 이름의 게시판이 있어요");
  return Response.json(board, { status: 201 });
});

export const PUT = handle(async (req) => {
  const input = await readInput(req, SMALL_BODY, boardOrderSchema);
  if (input instanceof Response) return input;
  reorderBoards(input.order);
  return Response.json({ boards: listBoards() });
});
