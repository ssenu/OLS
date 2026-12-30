import { DndContext, DragOverlay, useSensor, useSensors, type Active, type Announcements } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BlockRow, DraggedBlock } from "./BlockRow";
import { BoldButton } from "./BoldButton";
import { Confirm } from "./Confirm";
import { GripSensor, rowAt, rowsIn, rowUnderPointer } from "./drag";
import { InsertButtons, InsertPoint } from "./InsertPoint";
import { slotsOf, type EditorBlock } from "./post-state";
import type { Uploader } from "./upload";
import { BLOCK_NAMES, useBlockActions, type ChangePost } from "./use-block-actions";

type Props = {
  blocks: EditorBlock[];
  change: ChangePost;
  uploader: Uploader;
  /** 서버에서 찾을 수 없던 사진 */
  missing: ReadonlySet<string>;
  onMissing: (photoId: string) => void;
  /** 글을 이 기기에 보관하지 못하고 있다 */
  notKept: boolean;
};

const NOTHING_MISSING: ReadonlySet<string> = new Set();

/** 본문: 조각을 넣는 단추들과, 옮기고 지울 수 있는 조각들 */
export function BlockEditor({ blocks, change, uploader, missing, onMissing, notKept }: Props) {
  const { actions, used, openPoint, removing, stopRemoving, notice, spoken, rootRef, fileRef } = useBlockActions(blocks, change, uploader);
  const [dragging, setDragging] = useState<string | null>(null);
  // 손잡이의 touch-action이 none이라서, 거기서 시작한 손가락만 조각을 끌고 나머지는 화면을 스크롤한다.
  const sensors = useSensors(useSensor(GripSensor, { activationConstraint: { distance: 5 } }));

  const listRef = useRef<HTMLUListElement>(null);
  /** 끄는 손끝의 높이 */
  const pointerY = useRef(0);
  useEffect(() => {
    // dnd-kit보다 먼저 적어 둔다. 조각은 첫 손가락(isPrimary)으로만 집을 수 있지만, 놓는 것은 다른 손가락을 떼도 일어난다.
    const note = (event: PointerEvent) => {
      if (event.isPrimary) pointerY.current = event.clientY;
    };
    window.addEventListener("pointermove", note, true);
    window.addEventListener("pointerup", note, true);
    return () => {
      window.removeEventListener("pointermove", note, true);
      window.removeEventListener("pointerup", note, true);
    };
  }, []);

  const indexOf = (id: unknown) => blocks.findIndex((block) => block.id === id);
  const dragged = blocks[indexOf(dragging)];

  function insertAfterUsed(type: EditorBlock["type"]) {
    const at = indexOf(used);
    actions.insert(type, at === -1 ? null : (blocks[at + 1]?.id ?? null));
  }

  const nameOf = (active: Active) => BLOCK_NAMES[blocks[indexOf(active.id)]!.type];
  // 놓은 뒤에는 단추로 옮겼을 때처럼 spoken이 알린다.
  const announcements: Announcements = {
    onDragStart: ({ active }) => `${nameOf(active)} 조각을 집었어요.`,
    onDragOver: ({ over }) => (over ? `${indexOf(over.id) + 1}번째 자리예요.` : undefined),
    onDragEnd: () => undefined,
    onDragCancel: ({ active }) => `${nameOf(active)} 조각을 옮기지 않았어요.`,
  };

  return (
    <div ref={rootRef}>
      <div className="write-tools">
        <div role="group" aria-label="조각 넣기">
          <InsertButtons onPick={insertAfterUsed} />
          <BoldButton />
        </div>
        {/* 위에 붙어 있는 여기라야 긴 글의 어디를 쓰고 있어도 보인다. */}
        <p className="write-problem" role="status">
          {notKept && "이 기기에 글을 보관하지 못하고 있어요. 다 올릴 때까지 이 화면을 닫지 마세요."}
        </p>
        <p role="status">{notice}</p>
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={rowUnderPointer}
        accessibility={{ announcements, screenReaderInstructions: { draggable: "" } }}
        onDragStart={({ active }) => setDragging(String(active.id))}
        onDragCancel={() => setDragging(null)}
        onDragEnd={({ active }) => {
          setDragging(null);
          // over는 화면을 마지막으로 그린 때의 것이라서, 빨리 끌다 놓으면 손보다 늦다. 지금 손끝이 있는 자리로 정한다.
          actions.drop(String(active.id), rowAt(pointerY.current, rowsIn(listRef.current!)));
        }}
      >
        <SortableContext items={blocks} strategy={verticalListSortingStrategy}>
          <ul ref={listRef} className="write-blocks">
            {blocks.map((block, index) => (
              <BlockRow
                key={block.id}
                block={block}
                index={index}
                count={blocks.length}
                used={block.id === used}
                pointOpen={openPoint === block.id}
                uploader={uploader}
                missing={slotsOf(block).some(({ id }) => id !== null && missing.has(id)) ? missing : NOTHING_MISSING}
                onMissing={onMissing}
                actions={actions}
              />
            ))}
          </ul>
        </SortableContext>
        {/* 유리(backdrop-filter) 안에서는 position: fixed가 화면이 아니라 유리를 기준으로 놓여서 밖에 그린다. */}
        {dragged &&
          createPortal(
            <DragOverlay dropAnimation={null}>
              <DraggedBlock block={dragged} />
            </DragOverlay>,
            rootRef.current!.closest(".write")!,
          )}
      </DndContext>
      <InsertPoint name="end" before={null} open={openPoint === "end"} actions={actions} />

      <p id="write-grip-help" hidden>
        위, 아래 화살표 키로도 옮길 수 있어요.
      </p>
      <p className="ols-sr" role="status">
        {spoken}
      </p>
      <input ref={fileRef} type="file" hidden onChange={(event) => actions.takePhotos([...(event.target.files ?? [])])} />

      {removing !== null && (
        <Confirm title="이 조각을 지울까요?" text="여기에 넣은 것이 사라지고, 되돌릴 수 없어요." action="지우기" onClose={stopRemoving} onConfirm={() => actions.remove(removing)} />
      )}
    </div>
  );
}
