import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { memo, type KeyboardEvent, type MouseEvent } from "react";
import { photoUrl } from "../lib/photo-url";
import { HeadingBlock } from "./blocks/HeadingBlock";
import { PairBlock } from "./blocks/PairBlock";
import { PhotoBlock } from "./blocks/PhotoBlock";
import type { SlotActions } from "./blocks/PhotoSlotView";
import { TextBlock } from "./blocks/TextBlock";
import { InsertPoint } from "./InsertPoint";
import { blockProblem, slotsOf, type EditorBlock } from "./post-state";
import { runsText } from "./runs";
import type { Uploader } from "./upload";
import { BLOCK_NAMES, type BlockActions } from "./use-block-actions";

type Props = {
  block: EditorBlock;
  index: number;
  count: number;
  /** 마지막으로 쓰던 조각이라서 옮기고 지우는 단추가 보인다 */
  used: boolean;
  /** 이 조각 앞의 끼워 넣기가 열려 있다 */
  pointOpen: boolean;
  uploader: Uploader;
  missing: ReadonlySet<string>;
  onMissing: (photoId: string) => void;
  actions: BlockActions;
};

/** 조각 하나: 앞에 끼워 넣는 자리, 손잡이, ↑ ↓ ✕, 내용 */
export const BlockRow = memo(function BlockRow({ block, index, count, used, pointOpen, uploader, missing, onMissing, actions }: Props) {
  const { id } = block;
  const { setNodeRef, setActivatorNodeRef, listeners, transform, transition, isDragging } = useSortable({ id });
  const problem = blockProblem(block);

  const moveBy = (by: 1 | -1) => (event: MouseEvent<HTMLElement>) => actions.moveBy(id, by, event.currentTarget);
  function onGripKey(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    actions.moveBy(id, event.key === "ArrowUp" ? -1 : 1, event.currentTarget);
  }

  return (
    <li ref={setNodeRef} data-block={id} data-dragging={isDragging || undefined} style={{ transform: CSS.Translate.toString(transform), transition }}>
      <InsertPoint name={id} before={id} open={pointOpen} actions={actions} />
      <div
        role="group"
        aria-label={`${BLOCK_NAMES[block.type]} 조각, ${count}개 중 ${index + 1}번째`}
        className="write-block"
        data-used={used || undefined}
        onFocus={() => actions.use(id)}
        onClick={() => actions.use(id)}
      >
        <button ref={setActivatorNodeRef} type="button" className="write-grip" aria-label="끌어서 옮기기" aria-describedby="write-grip-help" {...listeners} onKeyDown={onGripKey}>
          <GripIcon />
        </button>
        <div className="write-ops">
          {/* 맨 위와 맨 아래에서도 초점을 잃지 않게 disabled로 막지 않는다. */}
          <button type="button" aria-label="위로 옮기기" aria-disabled={index === 0} onClick={moveBy(-1)}>
            ↑
          </button>
          <button type="button" aria-label="아래로 옮기기" aria-disabled={index === count - 1} onClick={moveBy(1)}>
            ↓
          </button>
          <button type="button" aria-label="지우기" onClick={(event) => actions.askRemove(id, event.currentTarget)}>
            ✕
          </button>
        </div>
        <Content block={block} uploader={uploader} missing={missing} onMissing={onMissing} actions={actions} />
        {problem && <p className="write-problem">{problem}</p>}
      </div>
    </li>
  );
});

type ContentProps = Pick<Props, "block" | "uploader" | "missing" | "onMissing" | "actions">;

/** 끄는 동안에는 줄(BlockRow)이 계속 다시 그려지므로 내용은 따로 기억해 둔다. */
const Content = memo(function Content({ block, uploader, missing, onMissing, actions }: ContentProps) {
  const { id } = block;
  const slotActions: SlotActions = {
    uploader,
    missing,
    onMissing,
    onChoose: (index) => actions.choosePhoto(id, index),
    onRetry: (upload) => actions.retryPhoto(id, upload),
    onShown: (upload) => actions.photoShown(id, upload),
  };
  switch (block.type) {
    case "text":
      return <TextBlock runs={block.runs} onChange={(runs) => actions.edit(id, () => ({ ...block, runs }))} onPhotoPaste={() => actions.say("사진은 ‘+ 사진’으로 넣어 주세요")} />;
    case "photo":
      return <PhotoBlock photo={block.photos[0]} caption={block.caption} onCaption={(caption) => actions.edit(id, (current) => ({ ...current, caption }) as EditorBlock)} {...slotActions} />;
    case "pair":
      return <PairBlock photos={block.photos} onRemove={(index) => actions.clearPhoto(id, index)} {...slotActions} />;
    case "heading":
      return <HeadingBlock text={block.text} onChange={(text) => actions.edit(id, () => ({ ...block, text }))} />;
    case "divider":
      return <hr />;
  }
});

const GripIcon = () => (
  <svg viewBox="0 0 10 16" fill="currentColor" aria-hidden="true">
    {[2, 8].flatMap((x) => [2, 8, 14].map((y) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.5" />))}
  </svg>
);

/** 끄는 동안 손끝을 따라오는 작은 이름표. 긴 글이나 큰 사진을 통째로 끌면 놓을 곳이 가려진다. */
export function DraggedBlock({ block }: { block: EditorBlock }) {
  const photo = slotsOf(block).find((slot) => slot.id !== null);
  const text = block.type === "text" ? runsText(block.runs) : block.type === "heading" ? block.text : block.type === "photo" ? block.caption : "";
  return (
    <div className="write-dragged">
      <GripIcon />
      {photo && <img src={photoUrl(photo.id!, "thumb")} alt="" />}
      <b>{BLOCK_NAMES[block.type]}</b>
      <span>{text}</span>
    </div>
  );
}
