import type { Run } from "../lib/types";

// 글 조각의 모양은 굵게와 줄바꿈뿐이다. 편집 상자도 글 화면처럼 white-space: pre-wrap이라서
// <br> 하나와 \n 하나가 똑같이 보인다. 그래서 둘은 언제나 하나씩 짝이 맞는다.

const BLOCKS = new Set(
  "ADDRESS ARTICLE ASIDE BLOCKQUOTE BODY CAPTION DD DETAILS DIV DL DT FIELDSET FIGCAPTION FIGURE FOOTER FORM H1 H2 H3 H4 H5 H6 HEADER HR LI MAIN NAV OL P PRE SECTION SUMMARY TABLE TBODY TFOOT THEAD TR UL".split(" "),
);
const SKIPPED = new Set("BUTTON HEAD IFRAME MATH NOSCRIPT OBJECT SCRIPT SELECT STYLE SVG TEMPLATE TEXTAREA TITLE".split(" "));
const TEXT_NODE = 3;
const ELEMENT_NODE = 1;

/** 태그 사이의 들여쓰기처럼, 화면에서는 한 칸이거나 보이지 않는 공백 */
const COLLAPSIBLE = /([ \t\n\r\f]+)/;

/**
 * DOM에 보이는 글을 굵게와 줄바꿈만 남겨 읽는다.
 * pasted: 다른 곳에서 복사한 HTML. 브라우저가 화면에 그릴 때처럼 태그 사이의 공백을 줄인다.
 */
export function htmlToRuns(root: Node, { pasted = false } = {}): Run[] {
  const runs: Run[] = [];
  /** 마지막에 적은 글자. 아직 없으면 "" */
  let last = "";
  /** 다음 글 앞에 줄을 바꿔야 한다 */
  let lineBreak = false;
  /** 다음 글 앞에 공백이 하나 있어야 한다. 값은 그 공백의 굵기 */
  let space: boolean | null = null;

  function push(text: string, bold: boolean) {
    const previous = runs.at(-1);
    if (previous && (previous.bold ?? false) === bold) previous.text += text;
    else runs.push(bold ? { text, bold } : { text });
    last = text.at(-1)!;
  }

  function write(text: string, bold: boolean) {
    if (text === "") return;
    if (lineBreak) push("\n", bold);
    else if (space !== null) push(" ", space);
    lineBreak = false;
    space = null;
    push(text, bold);
  }

  const atLineStart = () => lineBreak || last === "" || last === "\n";

  function writeCollapsed(text: string, bold: boolean) {
    for (const part of text.split(COLLAPSIBLE)) {
      if (!COLLAPSIBLE.test(part)) write(part.replaceAll("\u00a0", " "), bold);
      else if (!atLineStart()) space ??= bold;
    }
  }

  function blockEdge() {
    if (!atLineStart()) lineBreak = true;
    space = null;
  }

  function walk(parent: Node, parentBold: boolean, parentCollapse: boolean) {
    for (const node of parent.childNodes) {
      if (node.nodeType === TEXT_NODE) {
        const text = node.nodeValue ?? "";
        if (parentCollapse) writeCollapsed(text, parentBold);
        else write(text.replace(/\r\n?/g, "\n"), parentBold);
        continue;
      }
      const name = node.nodeName.toUpperCase();
      if (node.nodeType !== ELEMENT_NODE || SKIPPED.has(name)) continue;
      if (name === "BR") {
        // 복사한 곳이 붙인 표시일 뿐이고, 화면에는 없던 줄이다.
        if ((node as HTMLElement).className === "Apple-interchange-newline") continue;
        space = null;
        write("\n", parentBold);
        continue;
      }
      const isBlock = BLOCKS.has(name);
      if (isBlock) blockEdge();
      const { style } = node as HTMLElement;
      walk(node, isBold(name, style, parentBold), pasted && collapses(name, style, parentCollapse));
      if (isBlock) blockEdge();
      else if ((name === "TD" || name === "TH") && !atLineStart()) space ??= parentBold;
    }
  }

  walk(root, false, pasted);
  return runs;
}

/** 구글 문서는 굵지 않은 글도 <b style="font-weight: normal">로 감싼다. */
function isBold(name: string, style: CSSStyleDeclaration | undefined, inherited: boolean): boolean {
  const weight = style?.fontWeight;
  if (weight) return weight.startsWith("bold") || Number(weight) >= 600;
  return inherited || name === "B" || name === "STRONG";
}

function collapses(name: string, style: CSSStyleDeclaration | undefined, inherited: boolean): boolean {
  // 크롬은 white-space를 둘로 나눠 적기도 한다.
  const whiteSpace = style?.whiteSpace || style?.whiteSpaceCollapse;
  if (whiteSpace) return !/^(pre|break-spaces)/.test(whiteSpace);
  return inherited && name !== "PRE";
}

const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export function runsToHtml(runs: Run[]): string {
  return runs
    .map(({ text, bold }) => {
      const html = escape(text).replaceAll("\n", "<br>");
      return bold ? `<b>${html}</b>` : html;
    })
    .join("");
}

export const runsText = (runs: Run[]) => runs.map(({ text }) => text).join("");
