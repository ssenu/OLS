import Link from "next/link";
import type { Board } from "../lib/types";
import { listPosts } from "../server/posts";
import { currentUser } from "../server/session";
import { BoardTabs } from "./BoardTabs";
import { Credits } from "./Credits";
import { LoginLink } from "./LoginLink";
import { PostList } from "./PostList";
import "./blog.css";

/** /blog와 /blog/<slug>의 화면. board가 없으면 모든 게시판의 글. */
export async function BlogView({ boards, board }: { boards: Board[]; board?: Board }) {
  // 쿠키를 먼저 읽어서, 빌드할 때 미리 그려지지 않게 한다.
  const loggedIn = (await currentUser()) !== null;
  return (
    <div className="blog">
      <header className="blog-head">
        <h1>
          <Link href="/">OLS</Link>
        </h1>
        <BoardTabs boards={boards.map(({ slug, name }) => ({ slug, name }))} slug={board?.slug} />
        <div className="blog-links">
          <Link href="/">지도로</Link>
          {loggedIn && (
            <>
              <Link href="/write" className="blog-write">
                글쓰기
              </Link>
              <Link href="/manage">관리</Link>
            </>
          )}
        </div>
      </header>
      <main>
        {/* 게시판이 바뀌면 불러온 글을 이어 쓰지 않는다. */}
        <PostList key={board?.slug ?? ""} initial={listPosts({ boardId: board?.id })} slug={board?.slug} />
      </main>
      <footer className="blog-foot">
        <LoginLink loggedIn={loggedIn} />
        <Credits />
      </footer>
    </div>
  );
}
