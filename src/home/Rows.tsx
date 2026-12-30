import Link from "next/link";
import { Fragment, memo } from "react";
import { WeatherMark, WeatherNote } from "../components/WeatherMark";
import { dateParts } from "../lib/dates";
import { photoUrl } from "../lib/photo-url";
import type { ShelfPost } from "../lib/types";
import { byYear } from "./shelf";

/** 처음부터 화면에 보이는 사진의 수. 나머지는 가까이 가면 받는다. */
const FIRST = 6;

/** 글 목록. 달마다 묶고, 두 해가 넘으면 해마다도 나눈다. */
export const Rows = memo(function Rows({ posts, picked }: { posts: ShelfPost[]; picked: string | null }) {
  const years = byYear(posts);
  const first = new Set(posts.slice(0, FIRST));
  return years.map(({ year, months }) => (
    <Fragment key={year}>
      {years.length > 1 && <h2 className="yr">{year}</h2>}
      {months.map(({ month, posts }) => (
        <section key={month}>
          <h2>
            {month}
            <small>월</small>
          </h2>
          {posts.map((post) => (
            <Item key={post.id} post={post} current={post.id === picked} soon={first.has(post)} />
          ))}
        </section>
      ))}
    </Fragment>
  ));
});

const Item = memo(function Item({ post, current, soon }: { post: ShelfPost; current: boolean; soon: boolean }) {
  return (
    <Link href={`/post/${post.id}`} scroll={false} className="item" data-id={post.id} aria-current={current ? "true" : undefined}>
      <Frame post={post} soon={soon} />
      <div>
        <b>{post.title}</b>
        <span className="meta">
          <span>{dateParts(post.date).day}일</span>
          {post.place && <span>{post.place}</span>}
          <WeatherNote {...post} />
        </span>
      </div>
    </Link>
  );
});

/** 글의 대표 사진. 없으면 그날의 날씨 표시가 그림을 대신한다. */
export function Frame({ post, soon = false }: { post: ShelfPost; soon?: boolean }) {
  return (
    <div className="frame">
      {post.cover === null ? (
        <div className="none">
          <WeatherMark weather={post.weather} size="big" />
        </div>
      ) : (
        <img src={photoUrl(post.cover, "thumb")} alt="" loading={soon ? "eager" : "lazy"} />
      )}
    </div>
  );
}
