import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Board } from "../lib/types";
import { goToField } from "./fields";
import { infoProblems, shownReasons, type InfoField } from "./post-info";
import { toPostInput, type PostState } from "./post-state";
import { sendPost, type Refusal } from "./publish";
import { today } from "./today";

type Options = {
  post: PostState;
  boards: Board[];
  /** 고치는 글. 새 글이면 null */
  editingId: string | null;
  /** 지금 글을 바로 보관한다. 못 했으면 false */
  keep(): boolean;
  /** 보관본을 지우고, 더 보관하지 않는다. */
  discard(): void;
};

/** kept: 글이 이 기기에 보관되어 있어서, 이 화면을 떠났다 와도 된다. */
export type Refused = Refusal & { kept: boolean };

/** 올리기. 빠지거나 틀린 칸을 찾아 주고, 글을 보내고, 올라가면 그 글로 간다. */
export function usePublish({ post, boards, editingId, keep, discard }: Options) {
  const [tried, setTried] = useState(false);
  const [typing, setTyping] = useState<InfoField | null>(null);
  const [sending, setSending] = useState(false);
  const [refused, setRefused] = useState<Refused | null>(null);
  const [publishedId, setPublishedId] = useState<string | null>(null);
  /** 화면이 다시 그려지기 전에 또 누른 것까지 막는다. */
  const busy = useRef(false);

  const problems = infoProblems(post, boards, today());

  // 떠날 때 묻는 것이 꺼진 뒤에 간다. 뒤로 가도 글쓰기 화면이 나오지 않게 자리를 바꾼다.
  useEffect(() => {
    if (publishedId !== null) location.replace(`/post/${publishedId}`);
  }, [publishedId]);

  /** expectedUpdatedAt: 내가 보고 고친 글의 updatedAt. 새 글이면 쓰이지 않는다. */
  async function send(expectedUpdatedAt: string | null) {
    if (busy.current) return;
    busy.current = true;
    setSending(true);
    setRefused(null);
    const editing = editingId === null ? null : { id: editingId, expectedUpdatedAt: expectedUpdatedAt ?? "" };
    const outcome = await sendPost(toPostInput(post), editing);
    if (outcome.kind === "done") {
      // 누를 수 없는 채로 둔다.
      discard();
      return setPublishedId(outcome.id);
    }
    busy.current = false;
    setSending(false);
    setRefused({ ...outcome, kept: keep() });
  }

  function publish() {
    flushSync(() => setTried(true));
    const [first] = problems;
    if (first) return goToField(first.field);
    void send(post.baseUpdatedAt);
  }

  return {
    /** 칸 옆에 보일 까닭 */
    reasons: shownReasons(problems, tried, typing),
    /** 지금 쓰고 있는 칸을 알린다. */
    setTyping,
    sending,
    published: publishedId !== null,
    refused,
    publish,
    /** 그 사이 바뀐 글을 보았고, 그 위에 저장한다. */
    overwrite: () => void (refused?.kind === "conflict" && send(refused.updatedAt)),
  };
}
