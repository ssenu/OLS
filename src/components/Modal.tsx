"use client";

import { useEffect, useRef, type ComponentProps } from "react";
import "./confirm.css";

/**
 * 열린 채로 나타나는 <dialog>. Escape로 닫히거나 스스로 close()하면 onClose를 부르고, 부모가 없앤다.
 * locked인 동안에는 Escape로 닫히지 않는다. focusSelf면 첫 단추 대신 창 자체에 초점을 둔다.
 */
export function Modal({ onClose, locked = false, focusSelf = false, ...props }: ComponentProps<"dialog"> & { onClose: () => void; locked?: boolean; focusSelf?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current!.showModal();
    if (focusSelf) ref.current!.focus();
  }, [focusSelf]);
  return (
    <dialog
      ref={ref}
      tabIndex={focusSelf ? -1 : undefined}
      onClose={onClose}
      // Escape를 거듭 누르면 브라우저는 cancel을 막아도 닫는다. cancel은 closedby를 모르는 브라우저를 위해 함께 막는다.
      closedby={locked ? "none" : undefined}
      onCancel={(event) => locked && event.preventDefault()}
      {...props}
    />
  );
}
