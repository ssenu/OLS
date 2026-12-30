import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { BoardManager } from "../../components/BoardManager";
import { listBoardsWithCounts } from "../../server/boards";
import { currentUser } from "../../server/session";
import { getIntro } from "../../server/settings";

export const metadata: Metadata = { title: "OLS · 관리" };

export default async function ManagePage() {
  // 빌드할 때는 설정도 DB도 없다. 요청이 온 뒤에 읽는다.
  await connection();
  if (!(await currentUser())) redirect("/login?next=/manage");
  return <BoardManager boards={listBoardsWithCounts()} intro={getIntro()} />;
}
