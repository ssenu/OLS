import { PhotoSlotView, type SlotActions } from "./PhotoSlotView";
import type { PhotoSlot } from "../post-state";

type Props = SlotActions & { photos: [PhotoSlot, PhotoSlot]; onRemove: (index: number) => void };

/** 나란히 놓이는 사진 두 장. 한 장씩 채우고 뺄 수 있다. */
export function PairBlock({ photos, onRemove, ...actions }: Props) {
  return (
    <div className="duo write-pair">
      <PhotoSlotView slot={photos[0]} index={0} size="thumb" name="첫째 사진" onRemove={onRemove} {...actions} />
      <PhotoSlotView slot={photos[1]} index={1} size="thumb" name="둘째 사진" onRemove={onRemove} {...actions} />
    </div>
  );
}
