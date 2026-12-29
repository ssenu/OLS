"use client";

import type { Map } from "maplibre-gl";
import Link from "next/link";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Cover } from "../components/Cover";
import { WeatherIcon } from "../components/WeatherIcon";
import { formatDate } from "../lib/dates";
import { wrapNear, type LngLat } from "../lib/geo";
import { skyOf, WEATHER_LABEL } from "../lib/sky";
import type { PostSummary } from "../lib/types";
import type { PinGroup, PinPost } from "./cluster";
import { useMouseEnter } from "./mouse";

const joined = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(" · ");

/** 핀 하나를 가리키는 말. "가을 소풍, 2026.10.11", "서울숲, 글 3개", "서울숲 외 1곳, 글 3개" */
export function pinLabel({ posts }: PinGroup): string {
  const newest = posts[0]!;
  return posts.length === 1 ? `${newest.title}, ${formatDate(newest.date)}` : `${placeLabel(posts)}, 글 ${posts.length}개`;
}

function placeLabel(posts: PinPost[]): string {
  const names = new Set(posts.map((post) => post.place.name));
  const newest = posts[0]!.place.name;
  return names.size === 1 ? newest : `${newest} 외 ${names.size - 1}곳`;
}

/** 지도 위에 뜨는 요약 카드. 핀에서 Enter로도 열리므로 키보드로는 들르지 않는다. */
export function PostCard({ post }: { post: PinPost }) {
  return (
    <article className="post-card">
      <div className="post-card-cover">
        <Cover photoId={post.cover} sky={skyOf(post)} size="thumb" />
      </div>
      <Link href={`/post/${post.id}`} scroll={false} tabIndex={-1}>
        {post.title}
      </Link>
      <small>{joined(formatDate(post.date), post.weather && WEATHER_LABEL[post.weather])}</small>
      <small>{post.place.name}</small>
    </article>
  );
}

/** 글 한 줄. 최근 기록, 폰의 시트, 목록 카드에 쓴다. */
export function PostLine({ post }: { post: PostSummary }) {
  return (
    <article className="post-line">
      <div className="post-line-cover">
        <Cover photoId={post.cover} sky={skyOf(post)} size="thumb" />
      </div>
      <div className="post-line-text">
        {/* 시트를 끌 때 링크가 대신 끌려오지 않게 한다. */}
        <Link href={`/post/${post.id}`} scroll={false} draggable={false}>
          {post.title}
        </Link>
        <small>{joined(formatDate(post.date), post.place?.name)}</small>
      </div>
      {post.weather && (
        <>
          <WeatherIcon weather={post.weather} time={post.time} />
          <span className="ols-sr">{WEATHER_LABEL[post.weather]}</span>
        </>
      )}
    </article>
  );
}

/** 더 나눌 수 없는 핀의 글 목록. 길면 안에서 스크롤된다. */
export function PostListCard({ posts }: { posts: PinPost[] }) {
  return (
    <div className="post-list">
      <p>
        <b>{placeLabel(posts)}</b> 글 {posts.length}개
      </p>
      <ul>
        {posts.map((post) => (
          <li key={post.id}>
            <PostLine post={post} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 카드와 지도 가장자리 사이 */
const MARGIN = 8;
/** 지도 위쪽 가운데에는 둘러보기 단추(.map-tour)가 있다. */
const TOP_MARGIN = 54;
/** 핀 가운데에서 카드까지. 핀의 반지름과 틈 */
const FROM_PIN = 31;

type MapCardProps = {
  map: Map;
  /** 핀의 자리 */
  at: LngLat;
  /** 마우스를 올리거나 안에 초점이 왔을 때와 떠났을 때 */
  onEnter(): void;
  onLeave(): void;
  children: ReactNode;
};

/** 핀 위에 뜨는 상자. 지도가 움직이면 따라가고, 늘 지도 안에 모두 보인다. 폰에서는 CSS로 숨긴다. */
export function MapCard({ map, at: { lng, lat }, onEnter, onLeave, children }: MapCardProps) {
  const ref = useRef<HTMLDivElement>(null);
  const mouseEnter = useMouseEnter(onEnter);

  useLayoutEffect(() => {
    const card = ref.current!;
    const place = () => {
      const { clientWidth, clientHeight } = map.getContainer();
      const { offsetWidth: width, offsetHeight: height } = card;
      const pin = map.project([wrapNear(lng, map.getCenter().lng), lat]);
      const fit = (value: number, size: number, room: number, margin: number) => Math.max(margin, Math.min(value, room - size - MARGIN));
      const above = pin.y - FROM_PIN - height;
      const below = pin.y + FROM_PIN;
      const flipped = above < TOP_MARGIN && clientHeight - below > pin.y;
      card.toggleAttribute("data-below", flipped);
      card.style.left = `${fit(pin.x - width / 2, width, clientWidth, MARGIN)}px`;
      card.style.top = `${fit(flipped ? below : above, height, clientHeight, TOP_MARGIN)}px`;
    };
    place();
    map.on("move", place);
    // 카드의 글이 바뀌거나 창의 크기가 바뀔 때
    const observer = new ResizeObserver(place);
    observer.observe(card);
    observer.observe(map.getContainer());
    return () => {
      map.off("move", place);
      observer.disconnect();
    };
  }, [map, lng, lat]);

  return (
    <div
      ref={ref}
      className="map-card"
      {...mouseEnter}
      onPointerLeave={(event) => event.pointerType !== "touch" && onLeave()}
      onFocus={onEnter}
      onBlur={onLeave}
    >
      {children}
    </div>
  );
}
