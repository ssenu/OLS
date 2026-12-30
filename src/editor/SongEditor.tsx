import { useEffect, useRef, useState } from "react";
import type { Song } from "../lib/types";
import { parseYouTubeUrl } from "../lib/youtube-url";
import { fieldProps, isEnter, Reason, type InfoProps } from "./fields";
import { LoginExpired } from "./LoginExpired";
import { songLink } from "./lookups";
import { canPlayPart, clockText, leaveClock, setClock, typeClock } from "./post-info";
import { SongCut } from "./SongCut";
import { usePreview } from "./use-preview";
import type { SongCheck, SongLookup } from "./use-song";

const BLOCKED = "퍼가기가 막힌 영상이에요";
const GONE = "지워졌거나 비공개인 영상이에요";
/** 영상에 문제가 있어서 글에서도 재생되지 않는 까닭 */
const UNPLAYABLE: Partial<Record<SongCheck, string>> = { blocked: BLOCKED, "not-found": GONE };
const NOTES: Partial<Record<SongCheck, string>> = {
  looking: "노래를 확인하는 중이에요",
  ok: "재생할 수 있어요",
  unavailable: "노래 정보를 가져오지 못했어요. 곡 제목과 가수를 직접 적어 주세요",
};

/** 유튜브 플레이어의 오류 번호 */
const playerReason = (code: number) => (code === 101 || code === 150 ? BLOCKED : code === 100 ? GONE : "재생할 수 없는 영상이에요");

const CLOCKS = [
  { which: "start", label: "시작 시간", here: "여기부터", placeholder: "처음" },
  { which: "end", label: "끝 시간", here: "여기까지", placeholder: "끝까지" },
] as const;

type Props = InfoProps & { lookup: SongLookup };

/** 오늘의 노래. 글 화면의 노래와 영상 자리에서, 유튜브 링크를 넣고 들으면서 구간을 정한다. */
export function SongEditor(props: Props) {
  const { post, change, lookup } = props;
  const { song, typed } = post;
  const had = song !== null;
  /** 누르거나 적던 칸이 이 일로 사라진다. 초점을 새로 나온 것으로 옮긴다. */
  const moving = useRef(false);

  // 확인하기 전에 떠났던 링크. 칸에 보이는데 노래가 없는 채로 올라가면 안 된다.
  useEffect(() => {
    if (!typed.link) return;
    if (parseYouTubeUrl(typed.link.trim())) lookup.take(typed.link);
    // 노래가 있으면 링크 칸이 없다. 예전 화면에서 적다 만 것이다.
    else if (song) change(({ typed: { link: _, ...rest } }) => ({ typed: rest }));
  }, []);

  useEffect(() => {
    if (!moving.current) return;
    moving.current = false;
    document.querySelector<HTMLElement>(had ? ".write .song" : "#info-link")?.focus({ preventScroll: true });
  }, [had]);

  function take(text: string, leaving = false) {
    moving.current = leaving && parseYouTubeUrl(text.trim()) !== null;
    lookup.take(text);
  }

  if (song) {
    return (
      <Tune
        key={song.videoId}
        {...props}
        song={song}
        onRemove={() => {
          moving.current = true;
          lookup.remove();
        }}
      />
    );
  }
  return (
    <>
      <section className="song" aria-label="오늘의 노래" tabIndex={-1}>
        <input
          {...fieldProps("link", props.reasons)}
          className="link"
          type="text"
          inputMode="url"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-label="유튜브 링크"
          placeholder="유튜브 링크로 노래 넣기"
          value={typed.link ?? ""}
          onChange={(event) => {
            const { value } = event.target;
            change((current) => ({ typed: { ...current.typed, link: value } }));
            if ((event.nativeEvent as InputEvent).inputType === "insertFromPaste") take(value, true);
          }}
          onBlur={() => typed.link !== undefined && take(typed.link)}
          onKeyDown={(event) => isEnter(event) && typed.link !== undefined && take(typed.link, true)}
        />
        <Reason field="link" reasons={props.reasons} />
        <p className="sub">안 넣어도 돼요</p>
      </section>
      <div className="vid empty">
        노래를 넣으면
        <br />
        영상이 여기에 나와요
      </div>
    </>
  );
}

/** 넣은 노래 하나. 영상이 바뀌면 새로 만든다. */
function Tune({ post, change, reasons, lookup: { checked, take }, song, onRemove }: Props & { song: Song; onRemove(): void }) {
  /** 들어 볼 수 없었던 영상. 플레이어를 만들지도 못했으면 code가 없다. */
  const [failed, setFailed] = useState<{ code?: number } | null>(null);
  const status = checked?.videoId === song.videoId ? checked.status : null;
  const unplayable = failed?.code !== undefined ? playerReason(failed.code) : status && UNPLAYABLE[status];
  const listenable = !unplayable && !failed;
  const preview = usePreview(song, listenable, (code) => setFailed({ code }));
  const { length } = preview;
  const playing = preview.status === "playing" || preview.status === "loading";
  const cut = (which: "start" | "end", seconds: number) => change((current) => setClock(current, which, seconds, length));

  return (
    <>
      <section className="song" aria-label="오늘의 노래" tabIndex={-1}>
        <div className="tune">
          <input
            {...fieldProps("songTitle", reasons)}
            type="text"
            autoComplete="off"
            aria-label="곡 제목"
            placeholder="곡 제목"
            value={song.title}
            onChange={(event) => change((current) => ({ song: current.song && { ...current.song, title: event.target.value } }))}
          />
          <input
            {...fieldProps("artist", reasons)}
            type="text"
            autoComplete="off"
            aria-label="가수"
            placeholder="가수"
            value={song.artist}
            onChange={(event) => change((current) => ({ song: current.song && { ...current.song, artist: event.target.value } }))}
          />
        </div>
        <Reason field="songTitle" reasons={reasons} />
        <Reason field="artist" reasons={reasons} />
        {listenable && (
          <div className="run">
            <button type="button" className="key" aria-label={playing ? "일시정지" : "구간 들어보기"} disabled={!playing && !canPlayPart(post)} onClick={preview.listen}>
              <svg viewBox="0 0 20 20" aria-hidden="true">
                {playing ? <path d="M5 1v18M15 1v18" /> : <path d="M3 1l16 9-16 9z" fill="currentColor" stroke="none" />}
              </svg>
            </button>
            <SongCut song={song} length={length} at={preview.at} onCut={cut} />
          </div>
        )}
        <div className="cut-times">
          {CLOCKS.map(({ which, label, here, placeholder }) => (
            <span key={which}>
              <input
                {...fieldProps(which, reasons)}
                type="text"
                autoComplete="off"
                aria-label={label}
                placeholder={placeholder}
                value={clockText(post, which)}
                onChange={(event) => change((current) => typeClock(current, which, event.target.value))}
                onBlur={() => change((current) => leaveClock(current, which))}
              />
              {listenable && (
                <button type="button" disabled={!preview.heard || length === 0} onClick={() => cut(which, Math.floor(preview.now()))}>
                  {here}
                </button>
              )}
            </span>
          ))}
        </div>
        <Reason field="start" reasons={reasons} />
        <Reason field="end" reasons={reasons} />
        <div className="song-foot">
          <button type="button" onClick={onRemove}>
            노래 빼기
          </button>
          <div role="status">
            {unplayable ? (
              <>
                <p className="miss">{unplayable}</p>
                <p className="sub">이대로 올리면 읽는 사람에게는 곡 제목과 유튜브 링크만 보여요.</p>
              </>
            ) : (
              <>
                {status && NOTES[status] && <p className="sub">{NOTES[status]}</p>}
                {failed && <p className="sub">지금은 들어볼 수 없어요. 시간은 직접 적을 수 있어요</p>}
                {preview.status === "blocked" && <p className="sub">소리가 안 나면 유튜브 화면에서 재생을 눌러 주세요</p>}
              </>
            )}
          </div>
        </div>
        {status === "login" && (
          <LoginExpired
            onRetry={() => {
              setFailed(null);
              take(songLink(song));
            }}
          />
        )}
      </section>
      {listenable ? <div ref={preview.host} className="vid write-player" /> : <div className="vid empty">이 영상은 여기서 볼 수 없어요</div>}
    </>
  );
}
