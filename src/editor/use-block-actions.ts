import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { LIMITS } from "../lib/post-schema";
import { EMPTY_SLOT, insertBlocks, isEmptyBlock, moveBlock, newBlock, slotsOf, type BlockType, type EditorBlock, type PhotoSlot, type PostState } from "./post-state";
import { photoAccept, type Uploader } from "./upload";

/** 글의 일부를 바꾼다. 지금 글을 보고 정할 때는 함수를 준다. 받은 글을 그대로 돌려주면 바뀌지 않는다. */
export type ChangePost = (next: Partial<PostState> | ((current: PostState) => Partial<PostState>)) => void;

export const BLOCK_NAMES: Record<BlockType, string> = { text: "글", photo: "사진", pair: "사진 두 장", heading: "소제목", divider: "구분선" };

/** 조각을 다루는 일들. 처음 만든 것이 계속 쓰여서, 바뀌지 않은 조각은 다시 그려지지 않는다. */
export type BlockActions = {
  /** 이 조각을 쓰는 중이다. 위의 단추로 넣는 조각은 이 뒤에 들어간다. */
  use(id: string): void;
  edit(id: string, edit: (block: EditorBlock) => EditorBlock): void;
  /** 화면에 짧게 알린다. */
  say(notice: string): void;
  /** 끼워 넣을 곳을 연다. null이면 닫는다. */
  openPoint(name: string | null): void;
  /** before 조각 앞에 넣는다. null이면 맨 끝 */
  insert(type: BlockType, before: string | null): void;
  /** 고르기 창에서 고른 사진을 받는다. */
  takePhotos(files: File[]): void;
  /** 이 자리의 사진을 고르거나 바꾼다. */
  choosePhoto(id: string, index: number): void;
  clearPhoto(id: string, index: number): void;
  retryPhoto(id: string, upload: string): void;
  /** 서버의 사진이 화면에 보인다. 미리보기는 이제 필요 없다. */
  photoShown(id: string, upload: string): void;
  /** 목록에 나올 대표 사진으로 삼는다. */
  setCover(photoId: string): void;
  /** 단추나 화살표 키로 한 자리 옮긴다. pressed: 초점을 되돌려 놓을 곳 */
  moveBy(id: string, by: 1 | -1, pressed: HTMLElement): void;
  /** 끌어서 to번째 자리에 놓았다. */
  drop(id: string, to: number): void;
  /** 지운다. 쓴 것이 있으면 먼저 묻는다. pressed: 지우지 않으면 초점이 돌아올 단추 */
  askRemove(id: string, pressed: HTMLElement): void;
  remove(id: string): void;
  /** 지우지 않기로 했다. */
  stopRemoving(): void;
};

/** 고른 사진이 갈 곳: 새 사진 조각으로 before 앞에, 또는 있는 조각의 index번째 자리에 */
type PhotoTarget = { before: string | null } | { id: string; index: number };

export function useBlockActions(blocks: EditorBlock[], change: ChangePost, uploader: Uploader) {
  /** 마지막으로 쓰던 조각 */
  const [used, setUsed] = useState<string | null>(null);
  /** 열린 끼워 넣기. 그 뒤에 오는 조각의 id */
  const [openPoint, setOpenPoint] = useState<string | null>(null);
  /** 지울지 묻고 있는 조각 */
  const [removing, setRemoving] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  /** 읽어 주기만 하는 알림 */
  const [spoken, setSpoken] = useState("");

  const rootRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  /** 마지막으로 그린 조각들 */
  const latest = useRef(blocks);
  useLayoutEffect(() => {
    latest.current = blocks;
  }, [blocks]);

  const actions = useMemo<BlockActions>(() => {
    let photoTarget: PhotoTarget = { before: null };
    /** 지울지 묻게 한 단추 */
    let asker: HTMLElement | null = null;

    const indexOf = (id: string) => latest.current.findIndex((block) => block.id === id);
    const setBlocks = (edit: (current: EditorBlock[]) => EditorBlock[]) =>
      change((post) => {
        const next = edit(post.blocks);
        return next === post.blocks ? post : { blocks: next };
      });
    const edit: BlockActions["edit"] = (id, editBlock) => setBlocks((current) => current.map((block) => (block.id === id ? editBlock(block) : block)));
    const editSlots = (id: string, editSlot: (slot: PhotoSlot, index: number) => PhotoSlot) =>
      edit(id, (block) => ("photos" in block ? ({ ...block, photos: block.photos.map(editSlot) } as EditorBlock) : block));

    /** part: 쓰기 시작할 곳(main)이나 손잡이(grip). 손잡이에 초점이 가면 폰의 키보드가 올라오지 않는다. */
    function focusBlock(id: string, part: "main" | "grip") {
      const row = rootRef.current!.querySelector(`[data-block="${id}"]`)!;
      const main = part === "main" ? row.querySelector<HTMLElement>("[data-main]") : null;
      (main ?? row.querySelector<HTMLElement>(".write-grip")!).focus();
      row.scrollIntoView({ block: "nearest" });
    }

    function add(added: EditorBlock[], before: string | null) {
      flushSync(() => {
        setBlocks((current) => insertBlocks(current, added, before));
        setOpenPoint(null);
      });
      focusBlock(added.at(-1)!.id, "main");
    }

    function openChooser(target: PhotoTarget, multiple: boolean) {
      const input = fileRef.current!;
      photoTarget = target;
      input.accept = photoAccept();
      input.multiple = multiple;
      // 같은 파일을 다시 골라도 change가 오게
      input.value = "";
      input.click();
    }

    function forgetUpload({ upload }: PhotoSlot) {
      if (upload !== null) uploader.remove(upload);
    }

    function addPhotoBlocks(files: File[], before: string | null) {
      const taken = files.slice(0, Math.max(0, LIMITS.blocks - latest.current.length));
      if (taken.length < files.length) setNotice(`조각은 ${LIMITS.blocks}개까지라서 사진 ${taken.length}장만 넣었어요`);
      if (taken.length === 0) return;
      const added = uploader.add(taken).map((upload): EditorBlock => ({ id: newBlock("photo").id, type: "photo", photos: [{ id: null, upload }], caption: "" }));
      add(added, before);
    }

    /** 있는 조각의 자리에 넣는다. 빈 두 장짜리에 여러 장을 고르면 두 자리를 모두 채운다. */
    function fillSlots(files: File[], { id, index }: { id: string; index: number }) {
      const block = latest.current[indexOf(id)];
      if (!block) return;
      const slots = slotsOf(block);
      const places = files.length > 1 ? slots.map((_, place) => place) : [index];
      for (const place of places) forgetUpload(slots[place]!);
      const uploads = uploader.add(files.slice(0, places.length));
      flushSync(() => editSlots(id, (slot, place) => (places.includes(place) ? { id: null, upload: uploads[places.indexOf(place)]! } : slot)));
      if (files.length > places.length) setNotice("여기에는 두 장까지라서 앞의 두 장만 넣었어요");
      focusBlock(id, "grip");
    }

    function move(id: string, to: number) {
      const { type } = latest.current[indexOf(id)]!;
      flushSync(() => setBlocks((current) => moveBlock(current, id, to)));
      setSpoken(`${BLOCK_NAMES[type]} 조각을 ${to + 1}번째로 옮겼어요. 모두 ${latest.current.length}개예요.`);
    }

    function remove(id: string) {
      const at = indexOf(id);
      const neighbor = latest.current[at + 1] ?? latest.current[at - 1];
      slotsOf(latest.current[at]!).forEach(forgetUpload);
      flushSync(() => {
        setBlocks((current) => current.filter((block) => block.id !== id));
        setRemoving(null);
        setUsed(neighbor?.id ?? null);
      });
      if (neighbor) focusBlock(neighbor.id, "grip");
      // 끝의 단추들과 폰의 단추 줄 가운데 지금 보이는 것
      else [...rootRef.current!.querySelectorAll<HTMLElement>(":is(.adds, .bar) button")].find((button) => button.checkVisibility())!.focus();
    }

    return {
      use: setUsed,
      edit,
      say: setNotice,
      openPoint: setOpenPoint,
      insert(type, before) {
        if (latest.current.length >= LIMITS.blocks) return setNotice(`조각은 ${LIMITS.blocks}개까지 넣을 수 있어요`);
        setNotice("");
        if (type === "photo") openChooser({ before }, true);
        else add([newBlock(type)], before);
      },
      takePhotos(files) {
        if (files.length === 0) return;
        setNotice("");
        if ("id" in photoTarget) fillSlots(files, photoTarget);
        else addPhotoBlocks(files, photoTarget.before);
      },
      choosePhoto(id, index) {
        const slots = slotsOf(latest.current[indexOf(id)]!);
        const allEmpty = slots.every((slot) => slot.id === null && slot.upload === null);
        openChooser({ id, index }, slots.length > 1 && allEmpty);
      },
      clearPhoto(id, index) {
        forgetUpload(slotsOf(latest.current[indexOf(id)]!)[index]!);
        flushSync(() => editSlots(id, (slot, place) => (place === index ? EMPTY_SLOT : slot)));
        focusBlock(id, "grip");
      },
      retryPhoto(id, upload) {
        uploader.retry(upload);
        focusBlock(id, "grip");
      },
      photoShown(id, upload) {
        editSlots(id, (slot) => (slot.upload === upload ? { ...slot, upload: null } : slot));
        uploader.remove(upload);
      },
      setCover: (photoId) => change({ coverPhotoId: photoId }),
      moveBy(id, by, pressed) {
        const to = indexOf(id) + by;
        if (to >= 0 && to < latest.current.length) move(id, to);
        // 옮기는 동안 요소가 문서에서 빠져 초점을 잃을 수 있고, 사파리는 누른 단추에 초점을 주지 않는다.
        pressed.focus({ preventScroll: true });
        pressed.closest("[data-block]")!.scrollIntoView({ block: "nearest" });
      },
      drop(id, to) {
        if (to !== indexOf(id)) move(id, to);
        focusBlock(id, "grip");
      },
      askRemove(id, pressed) {
        if (isEmptyBlock(latest.current[indexOf(id)]!)) return remove(id);
        asker = pressed;
        setRemoving(id);
      },
      remove,
      stopRemoving() {
        flushSync(() => setRemoving(null));
        asker?.focus();
      },
    };
  }, [change, uploader]);

  return { actions, used, openPoint, removing, notice, hush: () => setNotice(""), spoken, rootRef, fileRef };
}
