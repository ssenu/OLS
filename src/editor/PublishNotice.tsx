import { useState } from "react";
import { Confirm } from "./Confirm";
import type { Refused } from "./use-publish";

type Props = {
  refused: Refused | null;
  /** 지금은 누를 수 없다. */
  blocked: boolean;
  postId: string;
  /** 새 글이 아니라 고치는 글이다. */
  editing: boolean;
  /** 빠지거나 틀린 칸이 없는지. 있으면 그 칸으로 데려간다. */
  ready: () => boolean;
  onPublishAsNew: () => void;
  onOverwrite: () => void;
};

/** 서버에 다른 내용의 글이 있을 때의 말. 새 글이면, 답을 받지 못했지만 올라가 있던 것이다. 그 뒤에 조금 고쳤을 수도, 아주 다른 글을 썼을 수도 있다. */
const CONFLICT = {
  editing: {
    notice: "그 사이 글이 바뀌었어요. 쓴 것은 그대로 있어요.",
    look: "바뀐 글 보기",
    action: "내 글로 저장하기",
    title: "바뀐 글을 덮어쓸까요?",
    text: "그 사이 바뀐 내용은 사라지고, 되돌릴 수 없어요.",
    // 지워진 글의 고치는 화면은 다시 열 수 없다.
    gone: "없는 글이에요. 이 화면을 닫기 전에 쓴 글을 복사해 두세요.",
  },
  new: {
    notice: "여기서 쓴 글이 이미 올라가 있는데, 지금 내용과 달라요. 쓴 것은 그대로 있어요.",
    look: "올라간 글 보기",
    action: "지금 내용으로 바꾸기",
    title: "올라간 글을 바꿀까요?",
    text: "지금 올라가 있는 내용은 사라지고, 되돌릴 수 없어요.",
    gone: "올라가 있던 글이 그 사이 지워졌어요. 쓴 것은 그대로 있으니 ‘올리기’를 다시 눌러 주세요.",
  },
};

/** 못 올린 까닭과 할 수 있는 일 */
export function PublishNotice({ refused, blocked, postId, editing, ready, onPublishAsNew, onOverwrite }: Props) {
  const [asking, setAsking] = useState(false);
  const conflict = CONFLICT[editing ? "editing" : "new"];
  return (
    <>
      <div role="alert" className="notice">
        {refused?.kind === "failed" && <p>{refused.message}</p>}
        {refused?.kind === "gone" && <p>{conflict.gone}</p>}
        {refused?.kind === "login" && <LoginAgain kept={refused.kept} next={editing ? `/post/${postId}/edit` : "/write"} />}
        {refused?.kind === "conflict" && (
          <>
            <p>{conflict.notice}</p>
            <div>
              <a href={`/post/${postId}`} target="_blank">
                {conflict.look}
              </a>
              {!editing && (
                <button type="button" disabled={blocked} onClick={onPublishAsNew}>
                  새 글로 올리기
                </button>
              )}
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
    </>
  );
}

/** kept: 글이 이 기기에 보관되어 있다. 아니면 이 화면을 떠나지 않고 로그인하게 한다. */
const LoginAgain = ({ kept, next }: { kept: boolean; next: string }) => (
  <>
    <p>로그인이 풀렸어요. 다시 로그인하면 이어서 쓸 수 있어요</p>
    {!kept && <p>이 기기에 글을 보관하지 못했어요. 이 화면은 닫지 말고, 새 탭에서 로그인한 다음 다시 눌러 주세요.</p>}
    <div>
      {kept ? (
        <a href={`/login?next=${encodeURIComponent(next)}`}>로그인</a>
      ) : (
        // 새 탭이 이 화면으로 오면 같은 글을 쓰는 화면이 둘이 된다.
        <a href="/login?next=/" target="_blank">
          새 탭에서 로그인
        </a>
      )}
    </div>
  </>
);
