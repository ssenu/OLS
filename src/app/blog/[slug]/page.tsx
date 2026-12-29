import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BlogView } from "../../../components/BlogView";
import { listBoards } from "../../../server/boards";

type Props = { params: Promise<{ slug: string }> };

async function find(params: Props["params"]) {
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
