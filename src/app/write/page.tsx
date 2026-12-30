import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Editor } from "../../editor/Editor";
import { listBoards } from "../../server/boards";
import { listDays } from "../../server/posts";
import { currentUser } from "../../server/session";

export const metadata: Metadata = { title: "OLS · 글쓰기" };

export default async function WritePage() {
  // 쿠키를 먼저 읽어서, 설정도 DB도 없는 빌드 때가 아니라 요청마다 그려진다.
  if (!(await currentUser())) redirect("/login?next=/write");
  return <Editor initial={null} boards={listBoards()} days={listDays()} />;
}
