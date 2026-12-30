import type { CSSProperties } from "react";
import type { Block, Run } from "../lib/types";
import { Photo } from "./Photo";

type Sizes = Map<string, { width: number; height: number }>;

type Shot = {
  /** 대표 사진 */
  cover: string | null;
  /** 대표 사진에 붙일 이름. 화면이 바뀔 때 목록의 사진과 짝이 된다. */
  shot: string;
};

/** 글의 본문. sizes에 없는 사진은 지워진 것이라 조용히 뺀다. */
export function Blocks({ blocks, sizes, cover, shot }: { blocks: Block[]; sizes: Sizes } & Shot) {
  return blocks.map((block) => <BlockView key={block.id} block={block} sizes={sizes} cover={cover} shot={shot} />);
}

function BlockView({ block, sizes, cover, shot }: { block: Block; sizes: Sizes } & Shot) {
  const nameOf = (id: string) => (id === cover ? shot : null);
  switch (block.type) {
    case "text":
      return block.runs.length > 0 && <p className="text">{block.runs.map(runNode)}</p>;
    case "photo":
      return <SinglePhoto id={block.photoId} caption={block.caption} sizes={sizes} shot={nameOf(block.photoId)} />;
    case "pair": {
      const [left, right] = block.photoIds.filter((id) => sizes.has(id));
      if (left === undefined) return null;
      // 한 장만 남았으면 사진 한 장짜리 조각처럼 보인다.
      if (right === undefined) return <SinglePhoto id={left} caption="" sizes={sizes} shot={nameOf(left)} />;
      return (
        <div className="duo">
          <Photo id={left} {...sizes.get(left)!} caption="" shot={nameOf(left)} />
          <Photo id={right} {...sizes.get(right)!} caption="" shot={nameOf(right)} />
        </div>
      );
    }
    case "heading":
      return <h2 className="part">{block.text}</h2>;
    case "divider":
      return <hr />;
  }
}

/** 줄바꿈은 글자 그대로 두고 CSS(white-space)가 살린다. */
const runNode = ({ text, bold }: Run, index: number) => (bold ? <strong key={index}>{text}</strong> : text);

function SinglePhoto({ id, caption, sizes, shot }: { id: string; caption: string; sizes: Sizes; shot: string | null }) {
  const size = sizes.get(id);
  if (!size) return null;
  return (
    // 세로 사진은 한 화면에 다 들어오는 너비로 줄인다. 받기 전에도 그 자리를 잡도록 비율을 적어 둔다.
    <figure className={size.height > size.width ? "tall" : undefined} style={{ "--ratio": size.width / size.height } as CSSProperties}>
      <Photo id={id} {...size} caption={caption} shot={shot} />
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  );
}
