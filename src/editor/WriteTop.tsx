import { useEffect, useLayoutEffect, useRef } from "react";
import { CloseIcon } from "../components/CloseButton";
import { Logo } from "../components/Logo";
import type { Board, Weather } from "../lib/types";
import { BoardPicker } from "./BoardPicker";
import type { Reasons } from "./post-info";
import { PublishNotice } from "./PublishNotice";
import type { Refused } from "./use-publish";

type Props = {
  weather: Weather | null;
  boards: Board[];
  boardId: string;
  onBoard: (id: string) => void;
  reasons: Reasons;
  /** 지금 글이 이 기기에 보관되어 있다. */
  kept: boolean;
  /** 글을 이 기기에 보관하지 못하고 있다. */
  notKept: boolean;
  /** 지금 누를 수 없는 까닭 */
  waiting: string[];
  sending: boolean;
  refused: Refused | null;
  postId: string;
  /** 새 글이 아니라 고치는 글이다. */
  editing: boolean;
  ready: () => boolean;
  onPublish: () => void;
  onPublishAsNew: () => void;
  onOverwrite: () => void;
};

/** 늘 위에 보이는 줄: 나가기, 게시판, 올리기. 올리기에 얽힌 알림은 바로 아래에 나온다. */
export function WriteTop({ weather, boards, boardId, onBoard, reasons, kept, notKept, waiting, sending, refused, postId, editing, ready, onPublish, onPublishAsNew, onOverwrite }: Props) {
  const send = useRef<HTMLButtonElement>(null);
  const blocked = waiting.length > 0 || sending;
  const back = editing ? `/post/${postId}` : "/";

  // 보내는 동안 누를 수 없던 단추는 초점을 잃는다.
  useEffect(() => {
    if (refused && document.activeElement === document.body) send.current!.focus({ preventScroll: true });
  }, [refused]);

  const bar = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    // 알림이 나오면 높아진다. 그 아래에 붙는 것과 스크롤이 이 높이를 비켜 간다.
    const watcher = new ResizeObserver(() => document.documentElement.style.setProperty("--write-bar", `${bar.current!.offsetHeight}px`));
    watcher.observe(bar.current!);
    return () => {
      watcher.disconnect();
      document.documentElement.style.removeProperty("--write-bar");
    };
  }, []);

  return (
    <header ref={bar} className="write-bar">
      <div className="top">
        {/* Link가 아니라서, 사진을 올리는 중이면 떠나기 전에 브라우저가 묻는다. */}
        <a href={back} aria-label={editing ? "글로 돌아가기" : "첫 화면으로"}>
          <Logo weather={weather} />
        </a>
        <BoardPicker boards={boards} boardId={boardId} reasons={reasons} disabled={sending} onPick={onBoard} />
        <span className="kept" data-on={kept || undefined}>
          이 기기에 보관됨
        </span>
        <button ref={send} type="button" className="send" disabled={blocked} onClick={onPublish}>
          {sending ? "올리는 중…" : "올리기"}
        </button>
        <a className="x" href={back} aria-label="나가기">
          <CloseIcon />
        </a>
      </div>
      <p className="notice" role="status">
        {notKept && "이 기기에 글을 보관하지 못하고 있어요. 다 올릴 때까지 이 화면을 닫지 마세요."}
      </p>
      <PublishNotice refused={refused} blocked={blocked} postId={postId} editing={editing} ready={ready} onPublishAsNew={onPublishAsNew} onOverwrite={onOverwrite} />
      <div className="waiting" role="status">
        {waiting.map((reason) => (
          <p key={reason}>{reason}</p>
        ))}
      </div>
    </header>
  );
}
