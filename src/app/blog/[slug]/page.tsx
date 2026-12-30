import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { BlogView } from "../../../components/BlogView";
import { listBoards } from "../../../server/boards";

type Props = { params: Promise<{ slug: string }> };

async function find(params: Props["params"]) {
  // 빌드할 때는 설정도 DB도 없다. 요청이 온 뒤에 읽는다.
  await connection();
  const { slug } = await params;
  const boards = listBoards();
  return { boards, board: boards.find((board) => board.slug === slug) };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { board } = await find(params);
  return board ? { title: `OLS · ${board.name}` } : {};
}

export default async function BoardPage({ params }: Props) {
  const { boards, board } = await find(params);
  if (!board) notFound();
  return <BlogView boards={boards} board={board} />;
}
