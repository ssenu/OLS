import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { memo, useEffect, useRef, type KeyboardEvent, type MouseEvent } from "react";
import { photoUrl } from "../lib/photo-url";
import { HeadingBlock } from "./blocks/HeadingBlock";
import { PairBlock } from "./blocks/PairBlock";
import { PhotoBlock } from "./blocks/PhotoBlock";
import type { SlotActions } from "./blocks/PhotoSlotView";
import { TextBlock } from "./blocks/TextBlock";
import { BoldButton } from "./BoldButton";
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
  /** 이 조각을 지울지 묻고 있다 */
  asking: boolean;
  /** 대표 사진이 이 조각에 있으면 그 id */
  cover: string | null;
  uploader: Uploader;
  missing: ReadonlySet<string>;
  onMissing: (photoId: string) => void;
  actions: BlockActions;
};

/** 조각 하나: 앞에 끼워 넣는 자리, 옮기고 지우는 단추들, 내용 */
export const BlockRow = memo(function BlockRow({ block, index, count, used, pointOpen, asking, cover, uploader, missing, onMissing, actions }: Props) {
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
      <InsertPoint before={id} open={pointOpen} actions={actions} />
      <div
        role="group"
        aria-label={`${BLOCK_NAMES[block.type]} 조각, ${count}개 중 ${index + 1}번째`}
        className="write-block"
        data-used={used || undefined}
        onFocus={() => actions.use(id)}
        onClick={() => actions.use(id)}
      >
        <div className="hold">
          <button ref={setActivatorNodeRef} type="button" className="write-grip" aria-label="끌어서 옮기기" aria-describedby="write-grip-help" {...listeners} onKeyDown={onGripKey}>
            <GripIcon />
          </button>
          {/* 맨 위와 맨 아래에서도 초점을 잃지 않게 disabled로 막지 않는다. */}
          <button type="button" aria-label="위로 옮기기" aria-disabled={index === 0} onClick={moveBy(-1)}>
            <Line d="M3 19L14 8l11 11" />
          </button>
          <button type="button" aria-label="아래로 옮기기" aria-disabled={index === count - 1} onClick={moveBy(1)}>
            <Line d="M3 9l11 11L25 9" />
          </button>
          <button type="button" aria-label="지우기" onClick={(event) => actions.askRemove(id, event.currentTarget)}>
            <Line d="M5 5l18 18M23 5L5 23" />
          </button>
          {block.type === "text" && <BoldButton />}
        </div>
        <Content block={block} cover={cover} uploader={uploader} missing={missing} onMissing={onMissing} actions={actions} />
        {problem && <p className="miss">{problem}</p>}
        {asking && <Sure onNo={actions.stopRemoving} onYes={() => actions.remove(id)} />}
      </div>
    </li>
  );
});

/** 되돌릴 수 없어서 한 번 더 묻는다. 지우기 단추가 있는 조각의 위쪽에 나온다. */
function Sure({ onYes, onNo }: { onYes: () => void; onNo: () => void }) {
  const no = useRef<HTMLButtonElement>(null);
  useEffect(() => no.current!.focus(), []);
  return (
    <div
      className="sure"
      role="alertdialog"
      aria-label="이 조각을 지울까요?"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        onNo();
      }}
    >
      <p>이 조각을 지울까요? 되돌릴 수 없어요</p>
      <button type="button" onClick={onYes}>
        지우기
      </button>
      <button ref={no} type="button" onClick={onNo}>
        취소
      </button>
    </div>
  );
}

type ContentProps = Pick<Props, "block" | "cover" | "uploader" | "missing" | "onMissing" | "actions">;

/** 끄는 동안에는 줄(BlockRow)이 계속 다시 그려지므로 내용은 따로 기억해 둔다. */
const Content = memo(function Content({ block, cover, uploader, missing, onMissing, actions }: ContentProps) {
  const { id } = block;
  const slotActions: SlotActions = {
    cover,
    onCover: actions.setCover,
    uploader,
    missing,
    onMissing,
    onChoose: (index) => actions.choosePhoto(id, index),
    onRetry: (upload) => actions.retryPhoto(id, upload),
    onShown: (upload) => actions.photoShown(id, upload),
  };
  switch (block.type) {
    case "text":
      return <TextBlock runs={block.runs} onChange={(runs) => actions.edit(id, () => ({ ...block, runs }))} onPhotoPaste={() => actions.say("사진은 ‘사진’ 단추로 넣어 주세요")} />;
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
  <svg className="dots" viewBox="0 0 28 28" aria-hidden="true">
    {[9, 19].flatMap((x) => [5, 14, 23].map((y) => <circle key={`${x}-${y}`} cx={x} cy={y} r="3" />))}
  </svg>
);

const Line = ({ d }: { d: string }) => (
  <svg viewBox="0 0 28 28" aria-hidden="true">
    <path d={d} />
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
