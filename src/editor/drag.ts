import { PointerSensor, type CollisionDetection, type PointerSensorProps } from "@dnd-kit/core";
import { flushSync } from "react-dom";

type Row = { top: number; bottom: number };

/** 높이 y에 있는 줄이 몇 번째인지. 줄들을 위아래로 벗어났으면 맨 위나 맨 아래의 줄 */
export function rowAt(y: number, rows: readonly Row[]): number {
  const at = rows.findIndex(({ bottom }) => y < bottom);
  return at === -1 ? rows.length - 1 : at;
}

/** 목록의 줄들이 지금 화면의 어디에 있는지. 끄는 동안 자리를 비켜 준 것(transform)은 빼고 잰다. */
export function rowsIn(list: HTMLElement): Row[] {
  const origin = list.getBoundingClientRect().top - list.offsetTop;
  return ([...list.children] as HTMLElement[]).map((row) => ({ top: origin + row.offsetTop, bottom: origin + row.offsetTop + row.offsetHeight }));
}

/** 끄는 동안 놓일 자리: 손끝이 있는 줄. closestCenter는 작은 이름표로 재서, 키 큰 조각을 집자마자 옆 자리로 본다. */
export const rowUnderPointer: CollisionDetection = ({ pointerCoordinates, droppableContainers, droppableRects }) => {
  const rows = droppableContainers
    .flatMap(({ id }) => {
      const rect = droppableRects.get(id);
      return rect ? [{ id, top: rect.top, bottom: rect.bottom }] : [];
    })
    .sort((a, b) => a.top - b.top);
  const row = pointerCoordinates && rows[rowAt(pointerCoordinates.y, rows)];
  return row ? [{ id: row.id }] : [];
};

/** 집은 것을 바로 그린다. 그리기 전에 손을 떼면 dnd-kit이 놓았다고 알려주지 않는다. */
export class GripSensor extends PointerSensor {
  constructor(props: PointerSensorProps) {
    super({ ...props, onStart: (at) => flushSync(() => props.onStart(at)) });
  }
}
