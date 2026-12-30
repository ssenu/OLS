"use client";

import { useState } from "react";
import { photoUrl } from "../lib/photo-url";
import { CloseButton } from "./CloseButton";
import { Modal } from "./Modal";
import { Moving } from "./Moving";

type Props = {
  id: string;
  width: number;
  height: number;
  caption: string;
  /** 대표 사진이면 화면이 바뀔 때 쓰는 이름(Moving) */
  shot: string | null;
};

/** 글 속의 사진. 받기 전에도 저장된 가로세로만큼 자리를 잡는다. 누르면 크게 보이고, 다시 누르면 닫힌다. */
export function Photo({ id, width, height, caption, shot }: Props) {
  const [large, setLarge] = useState(false);
  const src = photoUrl(id, "view");
  const alt = caption || "사진";
  return (
    <>
      <Moving name={shot}>
        <button type="button" className="pic" data-cover={shot !== null || undefined} onClick={() => setLarge(true)}>
          <img loading="lazy" src={src} width={width} height={height} alt={alt} />
        </button>
      </Moving>
      {large && (
        <Modal className="photo-view" aria-label={alt} focusSelf onClick={(event) => event.currentTarget.close()} onClose={() => setLarge(false)}>
          <img src={src} width={width} height={height} alt="" />
          {caption && <p>{caption}</p>}
          <CloseButton />
        </Modal>
      )}
    </>
  );
}
