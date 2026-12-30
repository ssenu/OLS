"use client";

import { useState } from "react";
import { photoUrl } from "../lib/photo-url";
import { CloseButton } from "./CloseButton";
import { Modal } from "./Modal";

/** 글 속의 사진. 받기 전에도 저장된 가로세로만큼 자리를 잡는다. 누르면 크게 보이고, 다시 누르면 닫힌다. */
export function Photo({ id, width, height, caption }: { id: string; width: number; height: number; caption: string }) {
  const [large, setLarge] = useState(false);
  const src = photoUrl(id, "view");
  const alt = caption || "사진";
  return (
    <>
      <button type="button" className="pic" onClick={() => setLarge(true)}>
        <img loading="lazy" src={src} width={width} height={height} alt={alt} />
      </button>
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
