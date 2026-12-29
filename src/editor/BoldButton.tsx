import { useEffect, useState } from "react";
import { isBoldSelected, toggleBold } from "./rich-text";

const EVENTS = ["selectionchange", "focusin", "keyup", "input"] as const;

/** "굵게". 글 조각 안에 커서가 있을 때만 누를 수 있고, 지금 굵은지 보여준다. */
export function BoldButton() {
  /** 커서가 글 조각 밖이면 null */
  const [bold, setBold] = useState<boolean | null>(null);

  useEffect(() => {
    const read = () => setBold(isBoldSelected());
    for (const name of EVENTS) document.addEventListener(name, read);
    return () => {
      for (const name of EVENTS) document.removeEventListener(name, read);
    };
  }, []);

  return (
    <button
      type="button"
      className="write-tool"
      aria-pressed={bold ?? false}
      disabled={bold === null}
      // 누르는 순간 초점이 단추로 옮겨 가면 폰의 키보드가 내려간다.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => {
        toggleBold();
        setBold(isBoldSelected());
      }}
    >
      <b aria-hidden="true">B</b> 굵게
    </button>
  );
}
