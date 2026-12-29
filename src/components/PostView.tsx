import Link from "next/link";
import { formatDate } from "../lib/dates";
import { skyOf, skyVars, type SkyKey } from "../lib/sky";
import type { Post, PostLink, Song } from "../lib/types";
import { Blocks } from "./Blocks";
import { Credits } from "./Credits";
import { PostActions } from "./PostActions";
import { SongSlot } from "./PostShell";
import { WeatherChip } from "./WeatherChip";

type Props = {
  post: Post;
  boardName: string;
  /** 본문 사진의 크기. 없는 사진은 들어 있지 않다. */
  sizes: Map<string, { width: number; height: number }>;
  neighbors: { prev: PostLink | null; next: PostLink | null };
  canEdit: boolean;
};

/** 글 하나. 서버에서만 그려서, 쓴 사람의 계정 같은 값이 브라우저로 넘어가지 않는다. */
export function PostView({ post, boardName, sizes, neighbors: { prev, next }, canEdit }: Props) {
  return (
    <article>
      <PostSky sky={skyOf(post)} />
      <div className="post-chips">
        <time className="ols-chip" dateTime={post.date}>
          {formatDate(post.date)}
        </time>
        {post.place && (
          <span className="ols-chip">
            <PinIcon />
            {post.place.name}
          </span>
        )}
        <WeatherChip weather={post.weather} temp={post.temp} time={post.time} />
      </div>
      <h1 tabIndex={-1}>{post.title}</h1>
      <p className="post-board">{boardName} 게시판</p>
      {post.song && <SongPlace song={post.song} />}
      <Blocks blocks={post.blocks} sizes={sizes} />
      {(prev || next) && (
        <nav className="post-neighbors" aria-label="이전 글, 다음 글">
          {prev && <NeighborLink post={prev} label="이전 글" />}
          {next && <NeighborLink post={next} label="다음 글" />}
        </nav>
      )}
      {canEdit && <PostActions id={post.id} />}
      <Credits />
    </article>
  );
}

/**
 * PostShell의 하늘과 유리를 이 글의 색으로 정한다. 스타일이라서 서버가 보낸 HTML부터 그 색이고,
 * 글이 바뀌면 남아 있는 하늘 요소의 변수만 바뀌어 서서히 넘어간다.
 */
export function PostSky({ sky }: { sky: SkyKey }) {
  const vars = Object.entries(skyVars(sky)).map(([name, value]) => `${name}:${value}`);
  return <style>{`.post-shell{${vars.join(";")}}`}</style>;
}

/** replace라서, 몇 번을 넘겨도 닫으면 처음 열었던 화면으로 간다. */
function NeighborLink({ post, label }: { post: PostLink; label: "이전 글" | "다음 글" }) {
  const next = label === "다음 글";
  return (
    <Link href={`/post/${post.id}`} replace scroll={false} className={next ? "next" : undefined}>
      {!next && <span aria-hidden="true">← </span>}
      {label} · {post.title}
      {next && <span aria-hidden="true"> →</span>}
    </Link>
  );
}

function SongPlace({ song }: { song: Song }) {
  return (
    <section className="post-song" aria-label="오늘의 노래">
      <SongSlot />
      <div>
        <small>
          <NoteIcon /> 오늘의 노래
        </small>
        <b>{song.title}</b>
        <span>{song.artist}</span>
      </div>
    </section>
  );
}

const PinIcon = () => (
  <svg className="ols-wx" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10Z" />
    <circle cx="12" cy="11" r="2.1" />
  </svg>
);

const NoteIcon = () => (
  <svg className="ols-wx" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M9 18V6l10-2v12" />
    <circle cx="6.5" cy="18" r="2.5" />
    <circle cx="16.5" cy="16" r="2.5" />
  </svg>
);
