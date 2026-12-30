import { useEffect, useRef, type ReactNode } from "react";
import type { BlockType } from "./post-state";
import { BLOCK_NAMES, type BlockActions } from "./use-block-actions";

const CHOICES: { type: BlockType; icon: ReactNode }[] = [
  { type: "text", icon: <path d="M3 6h22M3 14h22M3 22h13" /> },
  { type: "photo", icon: <path d="M2 4h24v20H2zM3 21l7-8 5 5 4-4 6 6" /> },
  { type: "pair", icon: <path d="M2 4h10v20H2zM16 4h10v20H16z" /> },
  { type: "heading", icon: <path d="M6 4v20M22 4v20M6 14h16" strokeWidth="5" /> },
  { type: "divider", icon: <path d="M3 14h22" strokeWidth="5" /> },
];

/** 조각의 종류마다 하나씩. bare면 그림만 보인다. */
export function InsertButtons({ onPick, bare = false }: { onPick: (type: BlockType) => void; bare?: boolean }) {
  return CHOICES.map(({ type, icon }) => (
    <button key={type} type="button" aria-label={`+ ${BLOCK_NAMES[type]}`} onClick={() => onPick(type)}>
      <svg viewBox="0 0 28 28" aria-hidden="true">
        {icon}
      </svg>
      {!bare && BLOCK_NAMES[type]}
    </button>
  ));
}

type Props = { before: string; open: boolean; actions: BlockActions };

/** before 조각의 바로 앞에 끼워 넣는 줄. 폰에는 없고, 맨 아래의 단추 줄이 쓰던 조각 뒤에 넣는다. */
export function InsertPoint({ before, open, actions }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) rootRef.current!.querySelector<HTMLElement>("[role=group] button")!.focus();
  }, [open]);

  function close() {
    actions.openPoint(null);
    rootRef.current!.querySelector("button")!.focus();
  }

  return (
    <div ref={rootRef} className="gap" data-open={open || undefined} onKeyDown={(event) => open && event.key === "Escape" && close()}>
      <button type="button" className="gap-line" aria-label="여기에 조각 추가" aria-expanded={open} onClick={() => (open ? close() : actions.openPoint(before))}>
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M8 0v16M0 8h16" />
        </svg>
      </button>
      {open && (
        <div className="adds" role="group" aria-label="넣을 조각">
          <InsertButtons onPick={(type) => actions.insert(type, before)} />
        </div>
      )}
    </div>
  );
}
