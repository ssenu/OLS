import type { Metadata } from "next";
import { BlogView } from "../../components/BlogView";
import { listBoards } from "../../server/boards";

export const metadata: Metadata = { title: "OLS · 블로그" };

export default function BlogPage() {
  return <BlogView boards={listBoards()} />;
}
