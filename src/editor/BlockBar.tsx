import { BoldButton } from "./BoldButton";
import { InsertButtons } from "./InsertPoint";
import { useKeyboardInset } from "./keyboard";
import type { BlockType } from "./post-state";

/** 폰의 맨 아래에 붙은 단추 줄. 자판이 올라오면 그 위로 올라간다. 넓은 화면에는 없다. */
export function BlockBar({ onPick }: { onPick: (type: BlockType) => void }) {
  useKeyboardInset();
  return (
    <div className="bar" role="group" aria-label="조각 넣기">
      <InsertButtons bare onPick={onPick} />
      <BoldButton />
    </div>
  );
}
