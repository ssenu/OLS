import Link from "next/link";
import { dateParts } from "../lib/dates";
import { isLongTitle } from "../lib/title";
import type { Board, Post, ShelfPost } from "../lib/types";
import { WEATHER_LABEL, weatherText } from "../lib/weather";
import { SongBox } from "../music/SongBox";
import { env } from "../server/env";
import { Blocks } from "./Blocks";
import { Frame } from "./Frame";
import { Moving } from "./Moving";
import { PostActions } from "./PostActions";
import { PostTop } from "./PostTop";
import { WeatherMark, WeatherNote } from "./WeatherMark";

type Props = {
  post: Post;
  boards: Board[];
  /** 대표 사진. 목록의 사진이 본문의 이 사진으로 옮겨 온다. */
  cover: string | null;
  /** 본문 사진의 크기. 없는 사진은 들어 있지 않다. */
  sizes: Map<string, { width: number; height: number }>;
  neighbors: { prev: ShelfPost | null; next: ShelfPost | null };
  canEdit: boolean;
};

/** 글 하나. 서버에서만 그려서, 쓴 사람의 계정 같은 값이 브라우저로 넘어가지 않는다. 읽는 순서대로 두고, 자리는 post.css가 정한다. */
export function PostView({ post, boards, cover, sizes, neighbors: { prev, next }, canEdit }: Props) {
  const { year, month, day, weekday } = dateParts(post.date);
  const when = `${month}월 ${day}일`;
  return (
    <article className="post">
      <PostTop weather={post.weather} boards={boards} current={boards.find((board) => board.id === post.boardId)!.slug} />
      <div className="col">
        <p className="date" role="img" aria-label={post.weather ? `${when}, ${WEATHER_LABEL[post.weather]}` : when}>
          <span>{month}</span>
          <Moving name="sky">
            <WeatherMark weather={post.weather} />
          </Moving>
          <span>{day}</span>
        </p>
        <p className="where">
          <span>
            {year}년 {weekday}요일
          </span>
          {post.place && <b>{post.place.name}</b>}
          {post.weather && <span>{weatherText(post)}</span>}
        </p>
        {env().music && post.song && <SongBox song={post.song} />}
        <h1 className="name" data-long={isLongTitle(post.title) || undefined} tabIndex={-1}>
          {post.title}
        </h1>
        <div className="body">
          <Blocks blocks={post.blocks} sizes={sizes} cover={cover} shot={`shot-${post.id}`} />
        </div>
        {canEdit && <PostActions id={post.id} />}
        {(prev || next) && (
          <nav className="next" aria-label="이전 글, 다음 글">
            {prev && <NeighborLink post={prev} rel="prev" />}
            {next && <NeighborLink post={next} rel="next" />}
          </nav>
        )}
        <footer className="foot">
          날씨 <a href="https://open-meteo.com/">Open-Meteo</a>
        </footer>
      </div>
    </article>
  );
}

/** replace라서, 몇 번을 넘겨도 닫으면 처음 열었던 화면으로 간다. */
function NeighborLink({ post, rel }: { post: ShelfPost; rel: "prev" | "next" }) {
  const { month, day } = dateParts(post.date);
  return (
    <Link href={`/post/${post.id}`} replace scroll={false} rel={rel}>
      <span>{rel === "prev" ? "이전 글" : "다음 글"}</span>
      <Frame post={post} />
      <b>{post.title}</b>
      <span className="meta">
        <span>
          {month}월 {day}일
        </span>
        <WeatherNote {...post} />
      </span>
    </Link>
  );
}
