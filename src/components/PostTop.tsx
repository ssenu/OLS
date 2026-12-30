"use client";

import type { Board, Weather } from "../lib/types";
import { Boards } from "./Boards";
import { CloseButton } from "./CloseButton";
import { Logo } from "./Logo";
import { isPlainClick } from "./plain-click";
import { usePostShell } from "./PostShell";

type Props = {
  weather: Weather | null;
  boards: Board[];
  /** 이 글이 있는 게시판의 slug */
  current?: string;
};

/** 글 위에 늘 보이는 줄. OLS와 X는 보던 목록으로, 게시판은 그 게시판의 목록으로 간다. */
export function PostTop({ weather, boards, current }: Props) {
  const { close } = usePostShell();
  return (
    <header className="top">
      <a
        href="/"
        aria-label="첫 화면으로"
        onClick={(event) => {
          if (!isPlainClick(event)) return;
          event.preventDefault();
          close();
        }}
      >
        <Logo weather={weather} />
      </a>
      <Boards boards={boards} current={current} loggedIn={null} />
      <CloseButton onClick={() => close()} />
    </header>
  );
}
