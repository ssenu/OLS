import type { Board, Post } from "./types";

/**
 * 이 게시판의 글에 장소가 꼭 있어야 하는지. 글쓰기 화면과 서버가 함께 쓴다.
 * stored: 고치는 글의 저장된 모습. 새 글이면 null. 핀을 켜기 전에 장소 없이 쓴 글은, 그 게시판에 있는 동안 없어도 된다.
 */
export const needsPlace = (board: Board, stored: Pick<Post, "boardId" | "place"> | null) =>
  board.showPins && !(stored?.boardId === board.id && stored.place === null);
