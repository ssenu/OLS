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
              {/* Link가 아니다. 글쓰기를 떠날 때 늘 화면을 새로 열어야, 사진을 올리는 중에 뒤로 가도 브라우저가 묻는다. */}
              <a href="/write" className="blog-write">
                글쓰기
              </a>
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
