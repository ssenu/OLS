import type { Run } from "../lib/types";
import { htmlToRuns, runsText, runsToHtml } from "./runs";

// 글 조각(contentEditable)을 브라우저의 편집 명령으로 고친다. 그래야 되돌리기(Ctrl+Z)가 이어진다.
// execCommand는 낡은 표시가 붙었지만 대신할 것이 없고, 모든 브라우저에서 된다.

/** 우리가 부른 명령인지. 사파리는 이때도 beforeinput을 보낸다. */
let ours = false;

function run(command: string, value?: string): boolean {
  ours = true;
  try {
    return document.execCommand(command, false, value);
  } finally {
    ours = false;
  }
}

export function toggleBold() {
  run("bold");
}

/** 고른 글자가 굵은지. 글 조각 안이 아니면 null */
export function isBoldSelected(): boolean | null {
  // 사파리는 다른 입력 칸으로 옮겨 가도 고른 글자가 글 조각에 남아 있다.
  if (document.activeElement instanceof HTMLInputElement) return null;
  const node = document.getSelection()?.anchorNode;
  const element = node instanceof Element ? node : node?.parentElement;
  return element?.closest(".write-text") ? document.queryCommandState("bold") : null;
}

/** 상자에 보이는 글 */
export function readRuns(box: HTMLElement): Run[] {
  const runs = htmlToRuns(box);
  // 글을 모두 지우면 브라우저가 <br> 하나를 남긴다.
  return runsText(runs) === "\n" ? [] : runs;
}

/** 붙여넣거나 떨어뜨린 것에서 글만. 사진이나 파일뿐이면 비어 있다. */
function transferredRuns(data: DataTransfer): Run[] {
  const html = data.getData("text/html");
  const runs = html ? htmlToRuns(new DOMParser().parseFromString(html, "text/html").body, { pasted: true }) : [];
  if (runs.length > 0) return runs;
  const text = data.getData("text/plain").replace(/\r\n?/g, "\n");
  return text === "" ? [] : [{ text }];
}

/** 글을 커서 자리에 넣는다. 넣을 글이 없으면 false */
export function insertTransfer(data: DataTransfer | null): boolean {
  const runs = data ? transferredRuns(data) : [];
  if (runs.length > 0) run("insertHTML", runsToHtml(runs));
  return runs.length > 0;
}

/** 굵게 말고는 꾸밀 수 없다. 단축키, 메뉴, 폰의 글자 도구가 모두 여기를 지난다. */
const REFUSED = /^(format(?!Bold$)|insertOrderedList|insertUnorderedList|insertHorizontalRule|insertLink)/;

export function onBeforeInput(event: InputEvent) {
  if (ours) return;
  if (REFUSED.test(event.inputType)) {
    event.preventDefault();
  } else if (event.inputType === "insertParagraph") {
    // 문단을 나누지 않고 줄만 바꾼다. 못 하는 브라우저가 나눈 문단은 htmlToRuns가 줄로 읽는다.
    if (run("insertLineBreak")) event.preventDefault();
  } else if (event.inputType === "insertFromDrop") {
    event.preventDefault();
    const [range] = event.getTargetRanges();
    if (range) document.getSelection()!.setBaseAndExtent(range.startContainer, range.startOffset, range.endContainer, range.endOffset);
    insertTransfer(event.dataTransfer);
  }
}
