import type { Metadata } from "next";
import { connection } from "next/server";
import { BlogView } from "../../components/BlogView";
import { listBoards } from "../../server/boards";

export const metadata: Metadata = { title: "OLS · 블로그" };

export default async function BlogPage() {
  // 빌드할 때는 설정도 DB도 없다. 요청이 온 뒤에 읽는다.
  await connection();
  return <BlogView boards={listBoards()} />;
}
