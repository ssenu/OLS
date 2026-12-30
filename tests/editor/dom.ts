/** htmlToRuns가 읽는 만큼만 흉내 낸 DOM. 진짜 브라우저의 해석은 e2e/write.spec.ts가 본다. */

type FakeNode = { nodeType: number; nodeName: string; nodeValue: string | null; childNodes: FakeNode[]; style?: Record<string, string>; className?: string };

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', nbsp: "\u00a0" };
const decode = (text: string) => text.replace(/&(\w+);/g, (whole, name: string) => ENTITIES[name] ?? whole);

/** "font-weight: normal; white-space: pre" → { fontWeight: "normal", whiteSpace: "pre" } */
function styleOf(attributes: string): Record<string, string> {
  const rules = /style="([^"]*)"/.exec(attributes)?.[1]?.split(";") ?? [];
  const pairs = rules.map((rule) => rule.split(":").map((part) => part.trim())).filter(([name]) => name);
  return Object.fromEntries(pairs.map(([name, value]) => [name!.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase()), value!]));
}

/** 닫는 태그까지 바르게 적은 HTML을 읽는다. */
export function dom(html: string): Node {
  const root: FakeNode = { nodeType: 1, nodeName: "DIV", nodeValue: null, childNodes: [], style: {} };
  const open = [root];
  for (const [token, comment, closing, name, attributes] of html.matchAll(/<!--(.*?)-->|<(\/?)([\w:]+)([^>]*)>|[^<]+/gs)) {
    const parent = open.at(-1)!;
    if (comment !== undefined) parent.childNodes.push({ nodeType: 8, nodeName: "#comment", nodeValue: comment, childNodes: [] });
    else if (name === undefined) parent.childNodes.push({ nodeType: 3, nodeName: "#text", nodeValue: decode(token), childNodes: [] });
    else if (closing) open.pop();
    else {
      const node: FakeNode = { nodeType: 1, nodeName: name.toUpperCase(), nodeValue: null, childNodes: [], style: styleOf(attributes!), className: /class="([^"]*)"/.exec(attributes!)?.[1] ?? "" };
      parent.childNodes.push(node);
      if (!["BR", "HR", "IMG", "META"].includes(node.nodeName)) open.push(node);
    }
  }
  return root as unknown as Node;
}
