import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Editor } from "../../../../editor/Editor";
import { listBoards } from "../../../../server/boards";
import { getPost, listDays } from "../../../../server/posts";
import { currentUser } from "../../../../server/session";

export const metadata: Metadata = { title: "OLS · 글 고치기" };

export default async function EditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!(await currentUser())) redirect(`/login?next=${encodeURIComponent(`/post/${id}/edit`)}`);
  const post = getPost(id);
  if (!post) notFound();
  // 쓴 사람의 계정은 브라우저로 보내지 않는다.
  const { author: _author, createdAt: _createdAt, ...initial } = post;
  return <Editor initial={initial} boards={listBoards()} days={listDays(id)} />;
}
