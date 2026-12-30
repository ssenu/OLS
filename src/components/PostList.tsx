"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { formatDate } from "../lib/dates";
import { skyOf } from "../lib/sky";
import type { PostSummary } from "../lib/types";
import { Cover } from "./Cover";
import { WeatherChip } from "./WeatherChip";

type Page = { items: PostSummary[]; next: string | null };

/** 끝이 화면 아래로 이만큼 남았을 때 미리 불러온다. */
const AHEAD = "0px 0px 400px";
const TIMEOUT_MS = 15_000;

/** signal이 그만두라고 하거나 너무 오래 걸리면 던진다. */
async function fetchPage(slug: string | undefined, cursor: string, signal: AbortSignal): Promise<Page> {
  const query = new URLSearchParams(slug ? { board: slug, cursor } : { cursor });
  const asking = new AbortController();
  const stop = () => asking.abort();
  signal.addEventListener("abort", stop);
  const timer = setTimeout(stop, TIMEOUT_MS);
  try {
    const res = await fetch(`/api/posts?${query}`, { signal: asking.signal });
    if (!res.ok) throw new Error(`글 목록을 받지 못했어요: ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
}

/** 그 사이에 글의 날짜가 바뀌면 이미 있는 글이 다시 올 수 있다. */
function append(items: PostSummary[], more: PostSummary[]): PostSummary[] {
  const shown = new Set(items.map((item) => item.id));
  return [...items, ...more.filter((item) => !shown.has(item.id))];
}

/**
 * 글 목록. initial은 서버가 그린 첫 쪽이고, 그 뒤는 끝에 다가가면 이어서 받는다.
 * 서버 화면을 다시 받으면(router.refresh) initial이 새로 오고, 보이던 만큼을 다시 받아서 한 번에 바꾼다.
 */
export function PostList({ initial, slug }: { initial: Page; slug?: string }) {
  const [list, setList] = useState({ ...initial, source: initial });
  const [loading, setLoading] = useState(false);
  /** 어느 initial에서 실패했는지. 새로 받으면 실패도 지난 일이 된다. */
  const [failedSource, setFailedSource] = useState<Page | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const stale = list.source !== initial;
  const failed = failedSource === initial;
  const busy = (loading || stale) && !failed;
  const waiting = !busy && !failed && list.next !== null;

  // 불러온 뒤에도 끝이 가까우면, 새로 지켜보기 시작할 때 다시 알려 준다.
  useEffect(() => {
    if (!waiting) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setLoading(true);
      },
      { rootMargin: AHEAD },
    );
    observer.observe(endRef.current!);
    return () => observer.disconnect();
  }, [waiting]);

  // 요청은 여기서만 하고 한 번에 하나다. 다시 실행되면 앞의 요청은 버린다.
  useEffect(() => {
    if (!busy) return;
    const controller = new AbortController();
    async function load() {
      let { items, next } = stale ? initial : list;
      const wanted = stale ? list.items.length : items.length + 1;
      while (items.length < wanted && next !== null) {
        const page = await fetchPage(slug, next, controller.signal);
        items = append(items, page.items);
        next = page.next;
      }
      if (controller.signal.aborted) return;
      setList({ items, next, source: initial });
      setLoading(false);
    }
    load().catch(() => {
      if (controller.signal.aborted) return;
      setFailedSource(initial);
      setLoading(false);
    });
    return () => controller.abort();
  }, [busy, stale, initial, list, slug]);

  function retry() {
    setFailedSource(null);
    setLoading(true);
  }

  if (list.items.length === 0 && !stale) return <p className="blog-empty">아직 글이 없어요</p>;

  return (
    <>
      <ul className="blog-posts">
        {list.items.map((post) => (
          <li key={post.id}>
            <PostRow post={post} />
          </li>
        ))}
      </ul>
      <div ref={endRef} />
      <p className="blog-loading" role="status">
        {busy ? "불러오는 중" : ""}
      </p>
      {failed && (
        <div className="blog-more">
          <p role="alert">글을 더 불러오지 못했어요.</p>
          <button type="button" onClick={retry}>
            더 보기
          </button>
        </div>
      )}
    </>
  );
}

/** 줄 어디를 눌러도 열리도록 제목 링크를 줄 전체로 늘린다(blog.css). */
function PostRow({ post }: { post: PostSummary }) {
  return (
    <article className="blog-row">
      <div className="blog-cover">
        <Cover photoId={post.cover} sky={skyOf(post)} size="thumb" />
      </div>
      <div className="blog-text">
        <h2>
          <Link href={`/post/${post.id}`} scroll={false}>
            {post.title}
          </Link>
        </h2>
        {post.excerpt && <p>{post.excerpt}</p>}
        <small>{[formatDate(post.date), post.place?.name, post.boardName].filter(Boolean).join(" · ")}</small>
      </div>
      <WeatherChip weather={post.weather} temp={post.temp} time={post.time} compact />
    </article>
  );
}
