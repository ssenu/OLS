"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useId, useMemo, useRef, useState, type MouseEvent } from "react";
import { skyOf, WEATHER_LABEL } from "../lib/sky";
import type { PostSummary } from "../lib/types";
import { BottomSheet } from "../map/BottomSheet";
import { refreshGroup, type PinGroup, type PinPost } from "../map/cluster";
import { MapView, type MapHandle } from "../map/MapView";
import { PostLine, PostListCard } from "../map/PostCard";
import { useTour } from "../map/useTour";
import { Credits } from "./Credits";
import { LoginLink } from "./LoginLink";
import { usePostShell } from "./PostShell";
import { SkyScope } from "./Sky";
import { WeatherIcon } from "./WeatherIcon";
import "./landing.css";

type Props = {
  pins: PinPost[];
  /** 모든 게시판의 최신 글 */
  recent: PostSummary[];
  intro: string;
  loggedIn: boolean;
};

/**
 * 첫 화면. PC는 왼쪽 패널과 지도, 폰은 지도 위의 제목 바와 시트다.
 * 서버는 한 가지로 그리고 모양은 CSS로만 나뉜다. 글이 열려도 뒤에 그대로 남아 있다.
 */
export function Landing({ pins, recent, intro, loggedIn }: Props) {
  const router = useRouter();
  // 공유 링크로 글부터 열었으면, 글을 닫을 때 지도를 부른다.
  const visible = usePathname() === "/";
  const [mapWanted, setMapWanted] = useState(visible);
  if (visible && !mapWanted) setMapWanted(true);

  const mapRef = useRef<MapHandle>(null);
  const tour = useTour({ pins, mapRef, visible, afterPost: usePostShell().afterPost });
  const { chosen, stop, stopAtShown, resume } = tour;

  // 고른 핀. 글을 지우거나 고친 뒤에 서버 화면을 다시 받으면 카드도 새 내용이 된다.
  const active = useMemo(() => chosen && refreshGroup(chosen, pins), [chosen, pins]);
  const post = active?.posts[0] ?? recent[0] ?? null;

  const [sheetOpen, setSheetOpen] = useState(false);
  const sheetId = useId();
  const changeSheet = useCallback(
    (open: boolean) => {
      if (open) stop();
      setSheetOpen(open);
    },
    [stop],
  );
  /** 폰에서 누른 핀과 둘러보는 곳의 카드는 닫힌 시트에 보인다. */
  const closeSheet = useCallback(() => setSheetOpen(false), []);
  const openPost = useCallback((id: string) => router.push(`/post/${id}`, { scroll: false }), [router]);

  /** 시트의 요약을 누르거나 고른 것이면 거기 보이는 글을 남긴다. */
  const stopAt = (target: Element) => (target.closest(".sheet-summary") ? stopAtShown() : stop());

  // 글은 서버의 답이 와야 열린다. 그사이에 지도가 떠나지 않게 누르자마자 멈춘다.
  function stopForPost(event: MouseEvent) {
    const link = (event.target as Element).closest('a[href^="/post/"]');
    if (link) stopAt(link);
  }

  function toggleTour() {
    if (tour.running) return stop();
    closeSheet();
    resume();
  }

  return (
    <main className="landing" onClickCapture={stopForPost}>
      <SkyScope sky={skyOf(post)} className="landing-panel">
        <div className="landing-scroll">
          <header className="landing-title">
            <h1>OLS</h1>
            <p>Our Love Story</p>
            <button
              type="button"
              className="landing-bar"
              aria-label="OLS 소개와 최근 기록"
              aria-expanded={sheetOpen}
              aria-controls={sheetId}
              onClick={() => changeSheet(!sheetOpen)}
            />
          </header>
          <div className="landing-top">
            {post?.weather && (
              <p className="landing-now ols-panel">
                <WeatherIcon weather={post.weather} time={post.time} />
                {`${WEATHER_LABEL[post.weather]} · ${active ? "지금 보는 글의 날씨" : "최근 글의 날씨"}`}
              </p>
            )}
          </div>
          <BottomSheet
            id={sheetId}
            open={sheetOpen}
            onOpenChange={changeSheet}
            onTouch={stopAt}
            summary={<Summary active={active} newest={recent[0]} />}
            // 둘러보기가 넘어갈 때마다 읽어 주지는 않는다.
            announce={tour.controlled}
          >
            <div className="landing-about">
              <p className="landing-intro">{intro}</p>
              <Link href="/blog" className="landing-blog ols-panel">
                블로그 보기
              </Link>
            </div>
            <div className="landing-records">
              <h2>최근 기록</h2>
              {recent.length === 0 && <p>아직 글이 없어요</p>}
              <ul>
                {recent.map((item) => (
                  <li key={item.id}>
                    <PostLine post={item} />
                  </li>
                ))}
              </ul>
              <footer>
                <LoginLink loggedIn={loggedIn} />
                <Credits />
              </footer>
            </div>
          </BottomSheet>
        </div>
      </SkyScope>
      {/* 지도는 바뀌는 하늘(SkyScope) 밖에 둔다. 안에 있으면 하늘이 바뀌는 동안 지도까지 다시 그린다. */}
      <div className="landing-map">
        {tour.offered && (
          <button type="button" className="map-tour" aria-label={tour.running ? "자동으로 둘러보는 중, 멈추기" : "다시 둘러보기"} onClick={toggleTour}>
            {tour.running ? "자동으로 둘러보는 중" : "▶ 다시 둘러보기"}
          </button>
        )}
        {mapWanted && (
          <MapView
            ref={mapRef}
            pins={pins}
            active={tour.flying ? null : active}
            onActive={tour.choose}
            onOpen={openPost}
            onPinPress={closeSheet}
            onControl={stop}
            onReady={tour.onReady}
          />
        )}
      </div>
    </main>
  );
}

/** 폰의 닫힌 시트: 고른 핀의 글, 고르지 않았으면 최근 글 */
function Summary({ active, newest }: { active: PinGroup | null; newest: PostSummary | undefined }) {
  if (active && active.posts.length > 1) return <PostListCard posts={active.posts} />;
  const post = active?.posts[0] ?? newest;
  return post ? <PostLine post={post} /> : <p>아직 글이 없어요</p>;
}
