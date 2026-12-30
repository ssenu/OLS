import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { newId } from "../lib/id";
import type { Board } from "../lib/types";
import { infoProblems, shownReasons, type InfoField, type Stored } from "./post-info";
import { toPostInput, type PostState } from "./post-state";
import { sendPost, type Refusal } from "./publish";
import { today } from "./today";
import type { ChangePost } from "./use-block-actions";

type Options = {
  post: PostState;
  change: ChangePost;
  boards: Board[];
  stored: Stored;
  /** 사진, 날씨, 노래를 기다리느라 지금 올릴 수 없는 까닭 */
  waiting: string[];
  /** 그 칸으로 데려간다. 접혀 있으면 펼친다. */
  goTo(field: InfoField): void;
  /** 지금 글을 바로 보관한다. 못 했으면 false */
  keep(): boolean;
  /** 글이 올라갔으니 보관을 끝낸다. */
  finish(): void;
};

/** kept: 글이 이 기기에 보관되어 있어서, 이 화면을 떠났다 와도 된다. */
export type Refused = Refusal & { kept: boolean };

/** 올리기. 빠지거나 틀린 칸을 찾아 주고, 글을 보내고, 올라가면 그 글로 간다. */
export function usePublish({ post, change, boards, stored, waiting, goTo, keep, finish }: Options) {
  const [tried, setTried] = useState(false);
  const [typing, setTyping] = useState<InfoField | null>(null);
  const [sending, setSending] = useState(false);
  const [refused, setRefused] = useState<Refused | null>(null);
  const [publishedId, setPublishedId] = useState<string | null>(null);
  /** 화면이 다시 그려지기 전에 또 누른 것까지 막는다. */
  const busy = useRef(false);

  const problems = infoProblems(post, boards, today(), stored);

  // 떠날 때 묻는 것이 꺼진 뒤에 간다. 뒤로 가도 글쓰기 화면이 나오지 않게 자리를 바꾼다.
  useEffect(() => {
    if (publishedId !== null) location.replace(`/post/${publishedId}`);
  }, [publishedId]);

  /** 빠지거나 틀린 칸이 없는지. 있으면 까닭을 보이고 그 칸으로 데려간다. */
  function ready(): boolean {
    flushSync(() => setTried(true));
    const [first] = problems;
    if (first) goTo(first.field);
    return !first;
  }

  /** expectedUpdatedAt: 내가 보고 고친 글의 updatedAt. 새 글이면 null */
  async function send(expectedUpdatedAt: string | null, id = post.postId) {
    if (busy.current || waiting.length > 0 || !ready()) return;
    busy.current = true;
    setSending(true);
    setRefused(null);
    if (id !== post.postId) {
      // 새 id를 보내기 전에 보관해 두면, 이 답을 잃고 다시 보내도 글이 또 생기지 않는다.
      flushSync(() => change({ postId: id }));
      keep();
    }
    const outcome = await sendPost(toPostInput(post), { id, expectedUpdatedAt });
    if (outcome.kind === "done") {
      // 누를 수 없는 채로 둔다.
      finish();
      return setPublishedId(outcome.id);
    }
    busy.current = false;
    setSending(false);
    setRefused({ ...outcome, kept: keep() });
  }

  return {
    /** 칸 옆에 보일 까닭 */
    reasons: shownReasons(problems, tried, typing),
    /** 지금 쓰고 있는 칸을 알린다. */
    setTyping,
    sending,
    published: publishedId !== null,
    refused,
    ready,
    publish: () => void send(post.baseUpdatedAt),
    /** 이미 올라간 글은 그대로 두고, 지금 글을 따로 올린다. */
    publishAsNew: () => void send(null, newId()),
    /** 서버에 있는 다른 내용의 글을 알고도, 그 위에 저장한다. */
    overwrite: () => void (refused?.kind === "conflict" && send(refused.updatedAt)),
  };
}
