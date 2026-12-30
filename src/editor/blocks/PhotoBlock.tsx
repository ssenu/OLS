import { PhotoSlotView, type SlotActions } from "./PhotoSlotView";
import type { PhotoSlot } from "../post-state";

type Props = SlotActions & { photo: PhotoSlot; caption: string; onCaption: (caption: string) => void };

/** 사진 한 장과 설명 */
export function PhotoBlock({ photo, caption, onCaption, ...actions }: Props) {
  return (
    <>
      <PhotoSlotView slot={photo} index={0} size="view" name="사진" {...actions} />
      <input
        className="write-caption"
        aria-label="사진 설명"
        placeholder="사진 설명 (선택)"
        autoComplete="off"
        value={caption}
        onChange={(event) => onCaption(event.target.value)}
      />
    </>
  );
}
