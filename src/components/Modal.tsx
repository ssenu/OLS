"use client";

import { useEffect, useRef, type ComponentProps } from "react";

/** 열린 채로 나타나는 <dialog>. Escape로 닫히거나 스스로 close()하면 onClose를 부르고, 부모가 없앤다. */
export function Modal({ onClose, ...props }: ComponentProps<"dialog"> & { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current!.showModal(), []);
  return <dialog ref={ref} onClose={onClose} {...props} />;
}
