import { useLayoutEffect, useRef } from "react";
import type { Run } from "../../lib/types";
import { insertTransfer, onBeforeInput, readRuns } from "../rich-text";
import { runsToHtml } from "../runs";

type Props = {
  runs: Run[];
  onChange: (runs: Run[]) => void;
  /** 글이 없는 것(사진)을 붙여넣었다 */
  onPhotoPaste: () => void;
};

/**
 * 글 조각. 안의 글은 처음 한 번만 채우고, 그 뒤로는 브라우저의 것이다. React가 다시 그리면
 * 커서가 튀고 한글 조합이 깨지므로, 바뀔 때마다 읽어 가기만 한다.
 */
export function TextBlock({ runs, onChange, onPhotoPaste }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const first = useRef(runs);

  useLayoutEffect(() => {
    const box = ref.current!;
    box.innerHTML = runsToHtml(first.current);
    // React의 onBeforeInput은 이 이벤트가 아니다.
    box.addEventListener("beforeinput", onBeforeInput);
    return () => box.removeEventListener("beforeinput", onBeforeInput);
  }, []);

  return (
    <div
      ref={ref}
      className="text write-text"
      contentEditable
      role="textbox"
      aria-multiline="true"
      aria-label="글"
      data-main
      data-placeholder={runs.length === 0 ? "여기에 적어 주세요" : undefined}
      onInput={(event) => onChange(readRuns(event.currentTarget))}
      onPaste={(event) => {
        event.preventDefault();
        if (!insertTransfer(event.clipboardData)) onPhotoPaste();
      }}
      // 글자를 끌면 브라우저마다 다르게 옮겨져서, 끌기는 조각의 손잡이만 한다.
      onDragStart={(event) => event.preventDefault()}
    />
  );
}
