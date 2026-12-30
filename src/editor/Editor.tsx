"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { WeatherMark } from "../components/WeatherMark";
import { dateParts } from "../lib/dates";
import { needsPlace } from "../lib/place-rule";
import { isLongTitle } from "../lib/title";
import type { Board } from "../lib/types";
import { WEATHER_LABEL, weatherText } from "../lib/weather";
import { useMusic } from "../music/MusicProvider";
import { BlockEditor } from "./BlockEditor";
import { Down } from "./BoardPicker";
import { Confirm } from "./Confirm";
import { DayPanel, type Days } from "./DayPanel";
import { loadDraft } from "./draft";
import { fieldOf, fieldProps, goToField, isEnter, Reason } from "./fields";
import { PlacePanel } from "./PlacePanel";
import { withSongHidden, type InfoField, type Reasons } from "./post-info";
import { attachPhotos, publishProblems, startPost, titleProblem, type EditedPost, type PostState } from "./post-state";
import { SkyPanel } from "./SkyPanel";
import { SongEditor } from "./SongEditor";
import { today } from "./today";
import { createUploader, sendPhoto } from "./upload";
import type { ChangePost } from "./use-block-actions";
import { useDraft } from "./use-draft";
import { usePublish } from "./use-publish";
import { useSong } from "./use-song";
import { useWeather } from "./use-weather";
import { WriteTop } from "./WriteTop";
import "./editor.css";

/** 날짜 아래에 펼쳐지는 칸. 한 번에 하나만 펼친다. */
type Panel = "day" | "place" | "sky";
type Open = Panel | null;

/** 접힌 칸 안에 있는 것들 */
const PANEL_OF: Partial<Record<InfoField, Panel>> = { date: "day", place: "place", placeName: "place", temp: "sky" };
const FOLDED = Object.keys(PANEL_OF) as InfoField[];

type Props = {
  /** 고칠 글. 새 글이면 null */
  initial: EditedPost | null;
  boards: Board[];
  /** 다른 글이 있는 날. 달력에 표시한다. */
  days: Days;
};

/** 글쓰기 화면. 새 글과 고치는 글에 함께 쓴다. */
export function Editor({ initial, boards, days }: Props) {
  const draftKey = initial?.id ?? "new";
  const { on: withSong } = useMusic();
  const [start, setStart] = useState<{ post: PostState; savedAt: string | null; round: number; revived: boolean } | null>(null);

  const begin = (round: number, revived = false) => {
    const draft = loadDraft(draftKey);
    const post = startPost({ initial, draft, boards, today: today() });
    setStart({ post: withSong ? post : withSongHidden(post), savedAt: draft?.savedAt ?? null, round, revived });
  };
  // 보관본은 브라우저에만 있다. 서버는 빈 화면만 그리고, 입력 칸은 이어 쓸 글을 읽은 뒤에 나온다.
  useEffect(() => begin(0), []);

  if (!start) {
    return (
      <Frame>
        <main className="col" aria-busy="true" />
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
      withSong={withSong}
      draftKey={draftKey}
      stored={initial}
      boards={boards}
      days={days}
      onRestart={() => begin(start.round + 1)}
      onOutdated={() => begin(start.round + 1, true)}
    />
  );
}

/** 글 화면(PostView)과 같은 자리에 쓰게, 같은 모양(post.css)을 쓴다. */
const Frame = ({ children }: { children: ReactNode }) => <div className="post write">{children}</div>;

/** savedAt: 이어 쓰는 보관본의 것. 새로 시작했으면 null. revived, onOutdated: useDraft에 있다. */
type DeskProps = {
  start: PostState;
  savedAt: string | null;
  revived: boolean;
  restarted: boolean;
  /** 노래 칸을 보인다. */
  withSong: boolean;
  draftKey: string;
  /** 고칠 글의 저장된 모습. 새 글이면 null */
  stored: EditedPost | null;
  boards: Board[];
  days: Days;
  onRestart: () => void;
  onOutdated: () => void;
};

function Desk({ start, savedAt, revived, restarted, withSong, draftKey, stored, boards, days, onRestart, onOutdated }: DeskProps) {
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

  const [open, setOpen] = useState<Open>(null);
  /** 펼칠 때 누른 단추. 날짜와 날씨는 누를 곳이 여럿이다. */
  const opener = useRef<HTMLElement>(null);

  function shut() {
    const back = opener.current ?? document.querySelector<HTMLElement>(`.where [data-open="${open}"]`);
    opener.current = null;
    setOpen(null);
    back?.focus({ preventScroll: true });
  }

  const toggle = (which: Panel) => (event: MouseEvent<HTMLElement>) => {
    if (open === which) return shut();
    opener.current = event.currentTarget;
    setOpen(which);
  };

  /** 그 칸으로 데려간다. 접혀 있으면 펼친다. */
  function goTo(field: InfoField) {
    const panel = PANEL_OF[field];
    if (panel && panel !== open) {
      opener.current = null;
      flushSync(() => setOpen(panel));
    }
    goToField(field);
  }

  const { kept, failed: notKept, keep, discard, finish } = useDraft(draftKey, post, { savedAt, revived, onOutdated });
  const { reasons, setTyping, sending, published, refused, ready, publish, publishAsNew, overwrite } = usePublish({ post, change, boards, stored, waiting, goTo, keep, finish });
  // 떠나면 잃는 사진. 사파리는 "뒤로"에서 묻기도 전에 보내던 것을 멈추므로, 다시 보낼 수 있는 사진까지 센다.
  const unsent = [...uploads.values()].some(({ status, error }) => status !== "done" && error?.kind !== "refused");
  useLeaveGuard((unsent || sending) && !published);
  useFreshPost(editingId, keep);
  useDropGuard();

  const [asking, setAsking] = useState(false);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    // 되살아난 화면이 이어 쓸 글을 다시 읽었을 때는 초점을 옮기지 않는다.
    if (restarted && !resumed) titleRef.current!.focus();
  }, [restarted, resumed]);

  const shown: Reasons = { ...reasons, title: titleProblem(post.title) ?? reasons.title };
  const { year, month, day, weekday } = dateParts(post.date);
  const board = boards.find(({ id }) => id === post.boardId);
  const opens = (which: Panel) => ({ type: "button" as const, "data-open": which, "aria-expanded": open === which, onClick: toggle(which) });

  return (
    <Frame>
      <WriteTop
        weather={post.weather}
        boards={boards}
        boardId={post.boardId}
        onBoard={(boardId) => change({ boardId })}
        reasons={shown}
        kept={kept}
        notKept={notKept}
        waiting={waiting}
        sending={sending}
        refused={refused}
        postId={post.postId}
        editing={editing}
        ready={ready}
        onPublish={publish}
        onPublishAsNew={publishAsNew}
        onOverwrite={overwrite}
      />
      {resumed && (
        <p className="back">
          쓰던 글을 이어서 쓰고 있어요
          <button
            type="button"
            disabled={sending}
            onClick={(event) => {
              // 사파리에서도 묻는 창이 닫히면 초점이 여기로 돌아온다.
              event.currentTarget.focus();
              setAsking(true);
            }}
          >
            {editing ? "원래 글로" : "비우고 새로 쓰기"}
          </button>
        </p>
      )}
      <main
        className="col"
        aria-label={editing ? "글 고치기" : "글쓰기"}
        inert={sending}
        onFocus={(event) => setTyping(fieldOf(event.target))}
        onBlur={() => setTyping(null)}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || !open || !(event.target as Element).closest(".panel, .date, .where")) return;
          event.preventDefault();
          shut();
        }}
      >
        <div className="date" role="group" aria-label="날짜와 날씨">
          <button {...opens("day")} aria-label={`날짜 고르기, ${month}월`}>
            {month}
          </button>
          <button {...opens("sky")} className="date-sky" aria-label={`날씨 고르기, ${post.weather ? WEATHER_LABEL[post.weather] : "아직 없음"}`}>
            <WeatherMark weather={post.weather} />
          </button>
          <button {...opens("day")} aria-label={`날짜 고르기, ${day}일`}>
            {day}
          </button>
        </div>
        <div className="where">
          <button {...opens("day")}>
            {year}년 {weekday}요일
            <Down />
          </button>
          <button {...opens("place")} className={post.place ? undefined : "empty"}>
            {post.place ? <b>{post.place.name.trim() || "이름 없는 곳"}</b> : "장소 넣기"}
            <Down />
          </button>
          <button {...opens("sky")} className={post.weather ? undefined : "empty"}>
            {weatherText(post) || "날씨 고르기"}
            <Down />
          </button>
        </div>
        {/* 펼친 칸의 까닭은 그 안에 나온다. */}
        {FOLDED.map((field) => PANEL_OF[field] !== open && <Reason key={field} field={field} reasons={shown} />)}
        {open === "day" && (
          <DayPanel
            date={post.date}
            today={today()}
            days={days}
            reasons={shown}
            onPick={(date) => {
              change({ date });
              shut();
            }}
            onClose={shut}
          />
        )}
        {open === "place" && <PlacePanel post={post} change={change} reasons={shown} required={board !== undefined && needsPlace(board, stored)} onClose={shut} />}
        {open === "sky" && <SkyPanel post={post} change={change} reasons={shown} lookup={weather} onClose={shut} />}

        {withSong && <SongEditor post={post} change={change} reasons={shown} lookup={song} />}

        <h1 className="name" data-title={post.title} data-long={isLongTitle(post.title) || undefined}>
          <textarea
            {...fieldProps("title", shown)}
            ref={titleRef}
            rows={1}
            aria-label="제목"
            placeholder="제목"
            autoComplete="off"
            value={post.title}
            // 제목은 한 줄이다. 길어서 저절로 넘어가는 것은 괜찮다.
            onKeyDown={(event) => isEnter(event) && event.preventDefault()}
            onChange={(event) => change({ title: event.target.value.replace(/\s*\n\s*/g, (event.nativeEvent as InputEvent).inputType === "insertLineBreak" ? "" : " ") })}
          />
        </h1>
        <div className="title-reasons">
          <Reason field="title" reasons={shown} />
          <Reason field="board" reasons={shown} />
        </div>
        <div className="body">
          <BlockEditor blocks={post.blocks} coverPhotoId={post.coverPhotoId} change={change} uploader={uploader} missing={missing} onMissing={reportMissing} />
        </div>
      </main>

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
      const intoField = event.target instanceof Element && event.target.closest("input, textarea, [contenteditable]") !== null;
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
