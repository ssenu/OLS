import { useEffect, useRef, useState } from "react";
import { Confirm } from "./Confirm";
import type { Refused } from "./use-publish";

type Props = {
  /** 지금 누를 수 없는 까닭 */
  waiting: string[];
  sending: boolean;
  refused: Refused | null;
  /** 글을 이 기기에 보관하지 못하고 있다. */
  notKept: boolean;
  postId: string;
  /** 새 글이 아니라 고치는 글이다. */
  editing: boolean;
  /** 빠지거나 틀린 칸이 없는지. 있으면 그 칸으로 데려간다. */
  ready: () => boolean;
  onPublish: () => void;
  onOverwrite: () => void;
};

/** 서버에 다른 내용의 글이 있을 때의 말. 새 글이면, 답을 받지 못했지만 올라가 있던 것이다. */
const CONFLICT = {
  editing: {
    notice: "그 사이 글이 바뀌었어요. 쓴 것은 그대로 있어요.",
    look: "바뀐 글 보기",
    action: "내 글로 저장하기",
    title: "바뀐 글을 덮어쓸까요?",
    text: "그 사이 바뀐 내용은 사라지고, 되돌릴 수 없어요.",
  },
  new: {
    notice: "이 글은 이미 올라가 있어요. 쓴 것은 그대로 있어요.",
    look: "올라간 글 보기",
    action: "지금 내용으로 바꾸기",
    title: "올라간 글을 바꿀까요?",
    text: "지금 올라가 있는 내용은 사라지고, 되돌릴 수 없어요.",
  },
};

/** "올리기" 단추와, 못 올린 까닭. */
export function PublishBar({ waiting, sending, refused, notKept, postId, editing, ready, onPublish, onOverwrite }: Props) {
  const button = useRef<HTMLButtonElement>(null);
  const [asking, setAsking] = useState(false);
  const conflict = CONFLICT[editing ? "editing" : "new"];
  const blocked = waiting.length > 0 || sending;

  // 보내는 동안 누를 수 없던 단추는 초점을 잃는다.
  useEffect(() => {
    if (refused && document.activeElement === document.body) button.current!.focus({ preventScroll: true });
  }, [refused]);

  return (
    <div className="write-publish">
      {/* 읽어 주는 것은 본문의 알림이다. 폰에서는 여기까지 내려오면 그것이 보이지 않아서 한 번 더 적는다. */}
      {notKept && <p className="write-problem info-not-kept">글이 이 기기에 보관되지 않고 있어요. 다 올릴 때까지 이 화면을 닫지 마세요.</p>}
      <div role="status">
        {waiting.map((reason) => (
          <p key={reason}>{reason}</p>
        ))}
      </div>
      <div role="alert" className="info-refused">
        {refused?.kind === "failed" && <p>{refused.message}</p>}
        {refused?.kind === "login" && <LoginAgain kept={refused.kept} next={editing ? `/post/${postId}/edit` : "/write"} />}
        {refused?.kind === "conflict" && (
          <>
            <p>{conflict.notice}</p>
            <div className="info-line">
              <a href={`/post/${postId}`} target="_blank">
                {conflict.look}
              </a>
              <button
                type="button"
                disabled={blocked}
                onClick={(event) => {
                  // 사파리에서도 묻는 창이 닫히면 초점이 여기로 돌아온다.
                  event.currentTarget.focus();
                  if (ready()) setAsking(true);
                }}
              >
                {conflict.action}
              </button>
            </div>
          </>
        )}
      </div>
      <button ref={button} type="button" disabled={blocked} onClick={onPublish}>
        {sending ? "올리는 중…" : "올리기"}
      </button>
      {asking && (
        <Confirm
          title={conflict.title}
          text={conflict.text}
          action={conflict.action}
          onClose={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false);
            onOverwrite();
          }}
        />
      )}
    </div>
  );
}

/** kept: 글이 이 기기에 보관되어 있다. 아니면 이 화면을 떠나지 않고 로그인하게 한다. */
const LoginAgain = ({ kept, next }: { kept: boolean; next: string }) => {
  return (
    <>
      <p>로그인이 풀렸어요. 다시 로그인하면 이어서 쓸 수 있어요</p>
      {!kept && <p>이 기기에 글을 보관하지 못했어요. 이 화면은 닫지 말고, 새 탭에서 로그인한 다음 다시 눌러 주세요.</p>}
      <div className="info-line">
        {kept ? (
          <a href={`/login?next=${encodeURIComponent(next)}`}>로그인</a>
        ) : (
          // 새 탭이 이 화면으로 오면 같은 글을 쓰는 화면이 둘이 된다.
          <a href="/login?next=/blog" target="_blank">
            새 탭에서 로그인
          </a>
        )}
      </div>
    </>
  );
};
