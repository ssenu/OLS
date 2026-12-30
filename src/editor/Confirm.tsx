import { useId } from "react";
import { Modal } from "../components/Modal";

type Props = { title: string; text: string; action: string; onConfirm: () => void; onClose: () => void };

/** 되돌릴 수 없는 일을 한 번 더 묻는다. 모양은 글의 "삭제"와 같다(post.css). */
export function Confirm({ title, text, action, onConfirm, onClose }: Props) {
  const id = useId();
  return (
    <Modal className="post-confirm write-confirm" aria-labelledby={id} onClose={onClose}>
      <h2 id={id}>{title}</h2>
      <p>{text}</p>
      <div>
        <button type="button" onClick={(event) => event.currentTarget.closest("dialog")!.close()}>
          취소
        </button>
        <button type="button" className="danger" onClick={onConfirm}>
          {action}
        </button>
      </div>
    </Modal>
  );
}
