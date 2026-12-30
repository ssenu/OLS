import { describe, expect, test } from "vitest";
import { htmlToRuns, runsToHtml } from "../../src/editor/runs";
import type { Run } from "../../src/lib/types";
import { dom } from "./dom";

/** 브라우저가 쓰는 동안 만드는 DOM */
const typed = (html: string) => htmlToRuns(dom(html));
/** 다른 곳에서 복사해 온 HTML */
const pasted = (html: string) => htmlToRuns(dom(html), { pasted: true });

test("붙여넣은 서식은 굵게와 줄바꿈만 남는다", () => {
  const html = '<p>안<b>녕</b></p><p><a href="x">하세요</a><script>x</script></p>';
  const runs = [{ text: "안" }, { text: "녕", bold: true }, { text: "\n하세요" }];
  expect(typed(html)).toEqual(runs);
  expect(pasted(html)).toEqual(runs);
});

test("글자 속 <는 그대로 글자", () => {
  expect(runsToHtml([{ text: "<b>" }])).toBe("&lt;b&gt;");
  expect(runsToHtml([{ text: '&lt; "인용"\n끝' }, { text: "<i>", bold: true }])).toBe('&amp;lt; "인용"<br>끝<b>&lt;i&gt;</b>');
});

describe("htmlToRuns(runsToHtml(runs))는 처음 그대로", () => {
  const cases: Record<string, Run[]> = {
    "빈 글": [],
    "줄바꿈 여러 개와 끝의 줄바꿈": [{ text: "가\n\n\n나\n" }],
    "줄바꿈으로 시작": [{ text: "\n가" }],
    "줄바꿈뿐": [{ text: "\n\n" }],
    "공백": [{ text: "  앞  가운데  뒤  " }],
    "줄바꿈하지 않는 공백": [{ text: "가\u00a0\u00a0나" }],
    "굵은 글 사이의 줄바꿈": [{ text: "가\n", bold: true }, { text: "\n나" }, { text: "\n", bold: true }, { text: "다" }],
    "HTML처럼 생긴 글": [{ text: "<script>alert(1)</script> &amp; &nbsp; <br>" }, { text: "</b><i>", bold: true }],
    "이모지": [{ text: "👩‍❤️‍👨 첫눈 ☃️" }],
  };
  for (const [name, runs] of Object.entries(cases)) test(name, () => expect(typed(runsToHtml(runs))).toEqual(runs));
});

describe("쓰는 동안의 DOM", () => {
  test("글자 속의 줄바꿈과 이어진 공백을 그대로 읽는다", () => {
    expect(typed("가\n\n나  다")).toEqual([{ text: "가\n\n나  다" }]);
  });

  test("브라우저가 줄을 div로 나눠도 보이는 줄 그대로", () => {
    expect(typed("가<div>나</div><div><br></div><div>다<br></div><div>라</div>")).toEqual([{ text: "가\n나\n\n다\n라" }]);
    // 마지막 빈 줄은 글 화면에서도 빈 줄로 보이는 모양(줄바꿈 둘)이다.
    expect(typed("가<div><br></div>")).toEqual([{ text: "가\n\n" }]);
    expect(typed("가<br><div>나</div>")).toEqual([{ text: "가\n나" }]);
  });

  test("나뉜 글자와 굵기가 같은 이웃은 하나로 합친다", () => {
    expect(typed("가<span>나</span><b>다</b><b></b><strong>라</strong>")).toEqual([{ text: "가나" }, { text: "다라", bold: true }]);
  });
});

describe("붙여넣은 HTML", () => {
  test("태그 사이의 들여쓰기는 글이 아니다", () => {
    expect(pasted("\n<div>\n  <p>첫 줄\n   이어짐 </p>\n\n  <p>둘째  줄</p>\n</div>\n")).toEqual([{ text: "첫 줄 이어짐\n둘째 줄" }]);
    expect(pasted("하루 <b>종일</b> 걸었다")).toEqual([{ text: "하루 " }, { text: "종일", bold: true }, { text: " 걸었다" }]);
    expect(pasted("가 <br> 나")).toEqual([{ text: "가\n나" }]);
  });

  test("공백을 지키라고 적힌 글은 줄바꿈과 공백까지 가져온다", () => {
    expect(pasted("<pre>가\n  나</pre>다")).toEqual([{ text: "가\n  나\n다" }]);
    expect(pasted('<span style="white-space: pre-wrap">가\n\n나  다</span>')).toEqual([{ text: "가\n\n나  다" }]);
    expect(pasted('<span style="white-space-collapse: preserve">가\n나</span>')).toEqual([{ text: "가\n나" }]);
  });

  test("클립보드의 표시로 붙은 <br>은 줄바꿈이 아니다", () => {
    const mark = '<br class="Apple-interchange-newline">';
    expect(pasted(`<p>첫 줄</p><br><p>셋째 줄</p>${mark}`)).toEqual([{ text: "첫 줄\n\n셋째 줄" }]);
    expect(pasted(`${mark}<span>가</span>${mark}`)).toEqual([{ text: "가" }]);
  });

  test("&nbsp;는 보통 공백으로", () => {
    expect(pasted("가&nbsp;&nbsp;나")).toEqual([{ text: "가  나" }]);
  });

  test("굵기는 태그보다 스타일을 따른다", () => {
    // 구글 문서는 전체를 굵지 않은 <b>로 감싼다.
    expect(pasted('<b style="font-weight:normal"><span style="font-weight:700">가</span><span style="font-weight:400">나</span></b>')).toEqual([
      { text: "가", bold: true },
      { text: "나" },
    ]);
    expect(pasted('<strong>가<span style="font-weight: normal">나</span></strong>')).toEqual([{ text: "가", bold: true }, { text: "나" }]);
  });

  test("목록과 표도 줄과 띄어쓰기가 남는다", () => {
    expect(pasted("<ul><li>하나</li><li>둘</li></ul><table><tbody><tr><td>가</td><td>나</td></tr><tr><td>다</td></tr></tbody></table>")).toEqual([
      { text: "하나\n둘\n가 나\n다" },
    ]);
  });

  test("글이 아닌 것은 버린다", () => {
    expect(pasted("<style>p{color:red}</style><!--주석-->가<img><svg><title>그림</title></svg><i>나</i><meta><hr>다")).toEqual([{ text: "가나\n다" }]);
    expect(pasted("<img>")).toEqual([]);
  });
});
