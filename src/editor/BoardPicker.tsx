import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { Board } from "../lib/types";
import { fieldProps } from "./fields";
import type { Reasons } from "./post-info";

type Props = {
  boards: Board[];
  boardId: string;
  reasons: Reasons;
  disabled: boolean;
  onPick: (id: string) => void;
};

/** 게시판 고르기. 누르면 목록이 아래로 펼쳐진다. */
export function BoardPicker({ boards, boardId, reasons, disabled, onPick }: Props) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const board = boards.find(({ id }) => id === boardId);

  const items = () => [...menu.current!.querySelectorAll<HTMLElement>("[role=menuitemradio]")];
  useEffect(() => {
    if (open) (menu.current!.querySelector<HTMLElement>("[aria-checked=true]") ?? items()[0])?.focus();
  }, [open]);

  function close() {
    setOpen(false);
    button.current!.focus();
  }

  function onKeyDown(event: KeyboardEvent) {
    if (!open) return;
    const all = items();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 }[event.key];
    if (event.key === "Escape") close();
    else if (to !== undefined) all.at(to % all.length)?.focus();
    else return;
    event.preventDefault();
  }

  return (
    <div className="drop" onKeyDown={onKeyDown} onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && setOpen(false)}>
      <button
        {...fieldProps("board", reasons)}
        ref={button}
        type="button"
        className={board ? "word" : "word empty"}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={board ? `게시판, ${board.name}` : "게시판 고르기"}
        disabled={disabled}
        onClick={(event) => {
          // 사파리는 누른 단추에 초점을 주지 않는다.
          event.currentTarget.focus();
          setOpen(!open);
        }}
      >
        <span>{board?.name ?? "게시판 고르기"}</span>
        <Down />
      </button>
      {open && (
        // 목록의 여백을 눌러도 닫히지 않게 초점을 받는다.
        <div ref={menu} className="menu" role="menu" aria-label="게시판" tabIndex={-1}>
          {boards.map(({ id, name }) => (
            <button
              key={id}
              type="button"
              role="menuitemradio"
              aria-checked={id === boardId}
              tabIndex={-1}
              onClick={() => {
                onPick(id);
                close();
              }}
            >
              {name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** 누르면 고를 수 있다는 ▾ */
export const Down = () => (
  <svg className="down" viewBox="0 0 11 7" aria-hidden="true">
    <path d="M0 0h11L5.5 7z" />
  </svg>
);
