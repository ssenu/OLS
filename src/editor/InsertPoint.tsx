import { useEffect, useRef } from "react";
import type { BlockType } from "./post-state";
import { BLOCK_NAMES, type BlockActions } from "./use-block-actions";

const CHOICES: BlockType[] = ["text", "photo", "pair", "heading", "divider"];

/** 조각의 종류마다 하나씩, "+ 글" 같은 단추 */
export function InsertButtons({ onPick }: { onPick: (type: BlockType) => void }) {
  return CHOICES.map((type) => (
    <button key={type} type="button" className="write-tool" aria-label={`+ ${BLOCK_NAMES[type]}`} onClick={() => onPick(type)}>
      <span>+</span>{" "}
      {/* 폰에서는 한 줄에 다 들어가게 "나란히"만 보인다. */}
      {type === "pair" ? (
        <>
          <span className="write-wide">사진 </span>나란히
        </>
      ) : (
        BLOCK_NAMES[type]
      )}
    </button>
  ));
}

type Props = { name: string; before: string | null; open: boolean; actions: BlockActions };

/** 조각 사이나 맨 끝의, 바로 그 자리에 끼워 넣는 단추. name은 before 조각의 id이고, 맨 끝은 "end" */
export function InsertPoint({ name, before, open, actions }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const end = before === null;

  useEffect(() => {
    if (open) rootRef.current!.querySelector<HTMLElement>("[role=group] button")!.focus();
  }, [open]);

  function close() {
    actions.openPoint(null);
    rootRef.current!.querySelector("button")!.focus();
  }

  return (
    <div
      ref={rootRef}
      className={end ? "write-point write-point-end" : "write-point"}
      data-open={open || undefined}
      onKeyDown={(event) => open && event.key === "Escape" && close()}
    >
      <button type="button" aria-label="여기에 조각 추가" aria-expanded={open} onClick={() => (open ? close() : actions.openPoint(name))}>
        <span>+</span>
        {end && " 여기에 조각 추가"}
      </button>
      {open && (
        <div role="group" aria-label="넣을 조각">
          <InsertButtons onPick={(type) => actions.insert(type, before)} />
        </div>
      )}
    </div>
  );
}
