import Link from "next/link";
import { Fragment, memo } from "react";
import { Frame } from "../components/Frame";
import { WeatherNote } from "../components/WeatherMark";
import { dateParts } from "../lib/dates";
import type { ShelfPost } from "../lib/types";
import { byYear } from "./shelf";

/** 처음부터 화면에 보이는 사진의 수. 나머지는 가까이 가면 받는다. */
const FIRST = 6;

/** 글 목록. 달마다 묶고, 두 해가 넘으면 해마다도 나눈다. opening은 지금 여는 글이고, 그 사진이 글로 옮겨 간다. */
export const Rows = memo(function Rows({ posts, picked, opening }: { posts: ShelfPost[]; picked: string | null; opening: string | null }) {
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
            <Item key={post.id} post={post} current={post.id === picked} soon={first.has(post)} moving={post.id === opening} />
          ))}
        </section>
      ))}
    </Fragment>
  ));
});

const Item = memo(function Item({ post, current, soon, moving }: { post: ShelfPost; current: boolean; soon: boolean; moving: boolean }) {
  return (
    <Link href={`/post/${post.id}`} scroll={false} className="item" data-id={post.id} aria-current={current ? "true" : undefined}>
      <Frame post={post} soon={soon} moving={moving} />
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
