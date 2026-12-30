"use client";

import Link from "next/link";
import { useEffect, useRef, type MouseEvent } from "react";
import type { Board } from "../lib/types";
import { LoginLink } from "./LoginLink";
import { isPlainClick } from "./plain-click";
import "./boards.css";

type Props = {
  boards: Board[];
  /** 고른 게시판의 slug. 전체면 null, 고른 것이 없으면 undefined */
  current: string | null | undefined;
  /** null이면 로그인, 글쓰기 쪽을 그리지 않는다. */
  loggedIn: boolean | null;
  /** 없으면 보통 링크다. */
  onPick?(slug: string | null): void;
};

/** 게시판과 로그인이 한 줄에 있는 메뉴. 다 안 들어가면 이 줄만 옆으로 민다. */
export function Boards({ boards, current, loggedIn, onPick }: Props) {
  const navRef = useRef<HTMLElement>(null);
  // 고른 게시판이 밀려나 있으면 보이는 데까지 민다.
  useEffect(() => {
    const nav = navRef.current!;
    const chosen = nav.querySelector("[aria-current]")?.getBoundingClientRect();
    const { left, right } = nav.getBoundingClientRect();
    if (chosen && (chosen.left < left || chosen.right > right)) nav.scrollLeft += chosen.left + chosen.width / 2 - (left + right) / 2;
  }, [current]);

  function pick(event: MouseEvent, slug: string | null) {
    if (!onPick || !isPlainClick(event)) return;
    event.preventDefault();
    onPick(slug);
  }

  return (
    <nav ref={navRef} className="boards" aria-label="게시판">
      {[{ slug: null, name: "전체" }, ...boards].map(({ slug, name }) => (
        <Link
          key={slug ?? ""}
          href={slug === null ? "/" : `/?board=${encodeURIComponent(slug)}`}
          prefetch={false}
          aria-current={slug === current ? "true" : undefined}
          onClick={(event) => pick(event, slug)}
        >
          {name}
        </Link>
      ))}
      {loggedIn && (
        <>
          {/* Link가 아니다. 글쓰기를 떠날 때 늘 화면을 새로 열어야, 사진을 올리는 중에 뒤로 가도 브라우저가 묻는다. */}
          <a href="/write" className="gap">
            글쓰기
          </a>
          <Link href="/manage">관리</Link>
        </>
      )}
      {loggedIn !== null && <LoginLink loggedIn={loggedIn} />}
    </nav>
  );
}
