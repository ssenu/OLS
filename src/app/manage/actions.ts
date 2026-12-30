"use server";

import { revalidatePath } from "next/cache";
import type { ManageState } from "../../components/board-changes";
import { listBoardsWithCounts } from "../../server/boards";
import { currentUser } from "../../server/session";
import { getIntro } from "../../server/settings";

/**
 * 관리 화면이 저장한 뒤에 서버에 있는 것을 다시 읽는다. 로그인이 풀렸으면 null.
 * router.refresh()는 실패하면 화면을 새로 열어서 적던 글이 사라지므로 쓰지 않는다.
 */
export async function readManageState(): Promise<ManageState | null> {
  if (!(await currentUser())) return null;
  // 브라우저에 남아 있는 옛 탭, 핀, 소개 글을 버리게 한다.
  revalidatePath("/", "layout");
  return { boards: listBoardsWithCounts(), intro: getIntro() };
}
