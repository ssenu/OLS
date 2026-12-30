import { latestAllowedDate } from "../lib/dates";
import { needsPlace } from "../lib/place-rule";
import type { Post, PostInput } from "../lib/types";
import { listBoards } from "./boards";
import { fail } from "./http";
import { photosExist } from "./photos";
import { blockPhotoIds } from "./posts";

/**
 * 글을 쓸 때와 고칠 때 함께 하는, 시계와 DB를 봐야 아는 검사. 문제가 없으면 null.
 * stored: 고치는 글의 저장된 모습. 새 글이면 null
 * 동기 함수다. 부른 뒤 저장할 때까지 await를 두지 않아야 그 사이 사진 정리가 끼어들지 못한다.
 */
export function checkPost(input: PostInput, now: Date, stored: Post | null = null): Response | null {
  const board = listBoards().find(({ id }) => id === input.boardId);
  if (!board) return fail(400, "게시판을 골라 주세요");
  if (input.date > latestAllowedDate(now)) return fail(400, "미래 날짜는 쓸 수 없어요");
  if (!input.place && needsPlace(board, stored)) return fail(400, "이 게시판은 장소가 필요해요");

  const own = blockPhotoIds(input.blocks);
  const cover = input.coverPhotoId;
  if (!photosExist(cover === null ? own : [...own, cover])) return fail(400, "사진을 찾을 수 없어요. 다시 올려 주세요");
  if (cover !== null && !own.includes(cover)) return fail(400, "대표 사진은 글에 있는 사진 중에서 골라 주세요");
  return null;
}
