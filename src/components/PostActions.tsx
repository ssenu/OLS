"use client";

import { useState } from "react";
import { Modal } from "./Modal";
import { usePostShell } from "./PostShell";

const TIMEOUT_MS = 30_000;

/** 지우고 null을, 못 지웠으면 보여줄 이유를 준다. */
async function deletePost(id: string): Promise<string | null> {
  const failed = "지우지 못했어요. 잠시 뒤에 다시 해 주세요.";
  const sending = new AbortController();
  // 그만둔 까닭은 여기에 적어 둔다. 사파리의 오류는 까닭을 알려주지 않는다.
  let tooLong = false;
  const timer = setTimeout(() => {
    tooLong = true;
    sending.abort();
  }, TIMEOUT_MS);
  try {
    const res = await fetch(`/api/posts/${id}`, { method: "DELETE", signal: sending.signal });
    return res.ok ? null : ((await res.json()).error ?? failed);
  } catch {
    return tooLong ? "답이 오지 않아서 글이 지워졌는지 알 수 없어요. 이 화면을 새로고침해서 글이 남아 있는지 확인해 주세요." : failed;
  } finally {
    clearTimeout(timer);
  }
}

/** 로그인한 사람에게만 보이는 수정, 삭제. */
export function PostActions({ id }: { id: string }) {
  const { close } = usePostShell();
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  async function remove() {
    setDeleting(true);
    setError("");
    const problem = await deletePost(id);
    if (problem === null) return close({ deleted: id });
    setError(problem);
    setDeleting(false);
  }

  function ask() {
    setError("");
    setAsking(true);
  }

  return (
    <div className="post-actions">
      {/* Link가 아니라서 글쓰기 화면이 새로 열린다. 보던 글의 노래와 화면이 남지 않고, 떠날 때 브라우저가 물을 수 있다. */}
      <a href={`/post/${id}/edit`}>수정</a>
      <button type="button" onClick={ask}>
        삭제
      </button>
      {asking && (
        <Modal className="post-confirm" aria-labelledby="post-confirm-title" locked={deleting} onClose={() => setAsking(false)}>
          <h2 id="post-confirm-title">이 글을 지울까요?</h2>
          <p>글과 사진이 모두 지워지고, 되돌릴 수 없어요.</p>
          {error && <p role="alert">{error}</p>}
          <div>
            <button type="button" disabled={deleting} onClick={(event) => event.currentTarget.closest("dialog")!.close()}>
              취소
            </button>
            <button type="button" className="danger" disabled={deleting} onClick={remove}>
              {deleting ? "지우는 중…" : "삭제"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
