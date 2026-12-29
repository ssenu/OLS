"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import type { Board } from "../lib/types";

/** "전체"와 게시판들. slug가 없으면 "전체"를 보는 중이다. */
export function BoardTabs({ boards, slug }: { boards: Pick<Board, "slug" | "name">[]; slug?: string }) {
  const ref = useRef<HTMLElement>(null);

  // 게시판이 많으면 지금 탭이 가려져 있을 수 있다. scrollIntoView는 문서까지 움직이므로 탭 줄만 민다.
  useEffect(() => {
    const row = ref.current!;
    const tab = row.querySelector<HTMLElement>("[aria-current]")!;
    const offset = tab.getBoundingClientRect().left - row.getBoundingClientRect().left;
    row.scrollLeft += offset - (row.clientWidth - tab.offsetWidth) / 2;
  }, [slug]);

  return (
    <nav ref={ref} className="blog-tabs" aria-label="게시판">
      {[{ slug: undefined, name: "전체" }, ...boards].map((board) => (
        <Link key={board.slug ?? ""} href={board.slug ? `/blog/${board.slug}` : "/blog"} aria-current={board.slug === slug ? "page" : undefined}>
          {board.name}
        </Link>
      ))}
    </nav>
  );
}
