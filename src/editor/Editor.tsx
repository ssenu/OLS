"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Sky, SkyScope } from "../components/Sky";
import { skyOf, type SkyKey } from "../lib/sky";
import type { Board } from "../lib/types";
import { BlockEditor } from "./BlockEditor";
import { Confirm } from "./Confirm";
import { loadDraft } from "./draft";
import { fieldProps, Reason } from "./fields";
import { attachPhotos, publishProblems, startPost, titleProblem, type EditedPost, type PostState } from "./post-state";
import { PostInfo } from "./PostInfo";
import { PublishBar } from "./PublishBar";
import { today } from "./today";
import { createUploader, sendPhoto } from "./upload";
import type { ChangePost } from "./use-block-actions";
import { useDraft } from "./use-draft";
import { usePublish } from "./use-publish";
import { useSong } from "./use-song";
import { useWeather } from "./use-weather";
import "./editor.css";

type Props = {
  /** 고칠 글. 새 글이면 null */
  initial: EditedPost | null;
  boards: Board[];
};

/** 글쓰기 화면. 새 글과 고치는 글에 함께 쓴다. */
export function Editor({ initial, boards }: Props) {
  const draftKey = initial?.id ?? "new";
  const [start, setStart] = useState<{ post: PostState; savedAt: string | null; round: number; revived: boolean } | null>(null);

  const begin = (round: number, revived = false) => {
    const draft = loadDraft(draftKey);
    setStart({ post: startPost({ initial, draft, boards, today: today() }), savedAt: draft?.savedAt ?? null, round, revived });
  };
  // 보관본은 브라우저에만 있다. 서버는 빈 종이만 그리고, 입력 칸은 이어 쓸 글을 읽은 뒤에 나온다.
  useEffect(() => begin(0), []);

  if (!start) {
    return (
      <Frame sky={skyOf(initial)}>
        <div className="write-body ols-card" aria-busy="true" />
      </Frame>
    );
  }
  return (
    <Desk
      // 비우거나 보관본을 다시 읽으면 올리던 사진과 되돌리기 기록까지 모두 새로 시작한다.
      key={start.round}
      start={start.post}
      savedAt={start.savedAt}
      revived={start.revived}
      restarted={start.round > 0}
      draftKey={draftKey}
      stored={initial}
      boards={boards}
      onRestart={() => begin(start.round + 1)}
      onOutdated={() => begin(start.round + 1, true)}
    />
  );
}

function Frame({ sky, children }: { sky: SkyKey; children: ReactNode }) {
  return (
    <SkyScope sky={sky} className="write">
      <div className="write-sky">
        <Sky />
      </div>
      <main className="write-grid">{children}</main>
    </SkyScope>
  );
}

/** savedAt: 이어 쓰는 보관본의 것. 새로 시작했으면 null. revived, onOutdated: useDraft에 있다. */
type DeskProps = {
  start: PostState;
  savedAt: string | null;
  revived: boolean;
  restarted: boolean;
  draftKey: string;
  /** 고칠 글의 저장된 모습. 새 글이면 null */
  stored: EditedPost | null;
  boards: Board[];
  onRestart: () => void;
  onOutdated: () => void;
};

function Desk({ start, savedAt, revived, restarted, draftKey, stored, boards, onRestart, onOutdated }: DeskProps) {
  const resumed = savedAt !== null;
  const editingId = stored?.id ?? null;
  const editing = editingId !== null;
  // 쓰는 중인 글은 여기 한 곳에만 있다.
  const [post, setPost] = useState(start);
  const change = useCallback<ChangePost>((next) => {
    setPost((current) => {
      const patch = typeof next === "function" ? next(current) : next;
      return patch === current ? current : { ...current, ...patch };
    });
  }, []);

  const [uploader] = useState(() => createUploader({ concurrency: 2, send: sendPhoto }));
  const uploads = useSyncExternalStore(uploader.subscribe, uploader.uploads);
  // 넣을 사진이 있을 때만 change를 부른다. 보내는 동안 uploads가 바뀔 때마다 부르면, 바꿀 것이 없어도 React에는 할 일이 남는다.
  // 그것을 할 틈도 없이 다음 소식이 50번 넘게 이어지면 React는 끝나지 않는 고리로 보고 오류(185)를 낸다.
  useEffect(() => {
    if (attachPhotos(post.blocks, uploads) === post.blocks) return;
    change((current) => ({ blocks: attachPhotos(current.blocks, uploads) }));
  }, [post.blocks, uploads, change]);
  useEffect(() => () => [...uploader.uploads().keys()].forEach(uploader.remove), [uploader]);

  /** 서버에서 찾을 수 없던 사진 */
  const [missing, setMissing] = useState<ReadonlySet<string>>(new Set());
  const reportMissing = useCallback((photoId: string) => setMissing((known) => new Set(known).add(photoId)), []);

  const weather = useWeather(post, change);
  const song = useSong(change);
  const waiting = publishProblems(post, uploads, missing);
  if (weather.state === "looking") waiting.push("날씨를 찾는 중이에요");
  if (song.checked?.status === "looking") waiting.push("노래를 확인하는 중이에요");

  const { failed: notKept, keep, discard, finish } = useDraft(draftKey, post, { savedAt, revived, onOutdated });
  const { reasons, setTyping, sending, published, refused, ready, publish, publishAsNew, overwrite } = usePublish({ post, change, boards, stored, waiting, keep, finish });
  // 떠나면 잃는 사진. 사파리는 "뒤로"에서 묻기도 전에 보내던 것을 멈추므로, 다시 보낼 수 있는 사진까지 센다.
  const unsent = [...uploads.values()].some(({ status, error }) => status !== "done" && error?.kind !== "refused");
  useLeaveGuard((unsent || sending) && !published);
  useFreshPost(editingId, keep);
  useDropGuard();

  const [asking, setAsking] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // 되살아난 화면이 이어 쓸 글을 다시 읽었을 때는 초점을 옮기지 않는다.
    if (restarted && !resumed) titleRef.current!.focus();
  }, [restarted, resumed]);

  const titleTrouble = titleProblem(post.title) ?? reasons.title;

  return (
    <Frame sky={skyOf(post)}>
      <section className="write-body ols-card" aria-labelledby="write-heading" inert={sending}>
        <h1 id="write-heading" className="ols-sr">
          {editing ? "글 고치기" : "글쓰기"}
        </h1>
        <header className="write-head">
          {/* Link가 아니라서, 사진을 올리는 중이면 떠나기 전에 브라우저가 묻는다. */}
          <a href={editing ? `/post/${editingId}` : "/blog"}>나가기</a>
          {resumed && (
            <p>
              쓰던 글을 이어서 쓰고 있어요
              <button
                type="button"
                onClick={(event) => {
                  // 사파리에서도 묻는 창이 닫히면 초점이 여기로 돌아온다.
                  event.currentTarget.focus();
                  setAsking(true);
                }}
              >
                {editing ? "원래 글로" : "비우기"}
              </button>
            </p>
          )}
        </header>
        <input
          {...fieldProps("title", { title: titleTrouble })}
          ref={titleRef}
          className="write-title"
          aria-label="제목"
          placeholder="제목"
          autoComplete="off"
          value={post.title}
          onChange={(event) => change({ title: event.target.value })}
        />
        <Reason field="title" reasons={{ title: titleTrouble }} />
        <BlockEditor blocks={post.blocks} change={change} uploader={uploader} missing={missing} onMissing={reportMissing} notKept={notKept} />
      </section>

      <aside className="write-info ols-card" aria-labelledby="write-info-heading">
        <h2 id="write-info-heading">글 정보</h2>
        <PostInfo post={post} change={change} boards={boards} stored={stored} missing={missing} weather={weather} song={song} reasons={reasons} onTyping={setTyping} locked={sending} />
        <PublishBar waiting={waiting} sending={sending} refused={refused} notKept={notKept} postId={post.postId} editing={editing} ready={ready} onPublish={publish} onPublishAsNew={publishAsNew} onOverwrite={overwrite} />
      </aside>

      {asking && (
        <Confirm
          title={editing ? "고치던 것을 버릴까요?" : "쓰던 글을 비울까요?"}
          text={editing ? "원래 글로 돌아가고, 고치던 것은 되돌릴 수 없어요." : "쓴 글과 고른 사진이 모두 사라지고, 되돌릴 수 없어요."}
          action={editing ? "버리기" : "비우기"}
          onClose={() => setAsking(false)}
          onConfirm={() => {
            discard();
            onRestart();
          }}
        />
      )}
    </Frame>
  );
}

/**
 * 고치는 화면이 뒤로 가기로 되살아났는데 보관본이 없으면 새로 받는다. 처음에 받은 글은 그 사이 옛 글이 되었을 수 있다.
 * 보관본이 있으면 거기에서 이어 쓴다(useDraft). 보관하지 못한 글이 화면에 있으면 그것이 하나뿐이라서 그대로 둔다.
 * editingId: 고치는 글. 새 글이면 null. keep: 지금 글을 보관한다. 못 했으면 false
 */
function useFreshPost(editingId: string | null, keep: () => boolean) {
  useEffect(() => {
    if (editingId === null) return;
    const onPageShow = (event: PageTransitionEvent) => event.persisted && keep() && loadDraft(editingId) === null && location.reload();
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, [editingId, keep]);
}

/** active인 동안 화면을 떠나려 하면 브라우저가 묻는다. */
function useLeaveGuard(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [active]);
}

/** 파일이나 링크를 떨어뜨리면 브라우저가 그것을 열면서 이 화면을 떠난다. 글자를 입력 칸에 떨어뜨리는 것만 둔다. */
function useDropGuard() {
  useEffect(() => {
    const guard = (event: DragEvent) => {
      const intoField = event.target instanceof Element && event.target.closest("input, [contenteditable]") !== null;
      if (intoField && !event.dataTransfer?.types.includes("Files")) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
    };
    window.addEventListener("dragover", guard);
    window.addEventListener("drop", guard);
    return () => {
      window.removeEventListener("dragover", guard);
      window.removeEventListener("drop", guard);
    };
  }, []);
}
