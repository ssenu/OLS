import { useEffect, useRef, useState } from "react";
import { fieldProps, isEnter, Reason } from "./fields";
import { LoginExpired } from "./LoginExpired";
import { songLink } from "./lookups";
import { canPlayPart, clockText, leaveClock, setClock, typeClock } from "./post-info";
import type { InfoProps } from "./PostInfo";
import { SongPreview, type PreviewHandle } from "./SongPreview";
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
  { which: "start", label: "시작", here: "여기부터", placeholder: "처음" },
  { which: "end", label: "끝", here: "여기까지", placeholder: "끝까지" },
] as const;

/** 오늘의 노래. 유튜브 링크를 확인하고, 들어 보면서 구간을 정한다. */
export function SongPicker({ post, change, reasons, lookup: { checked, take, remove } }: InfoProps & { lookup: SongLookup }) {
  const { song, typed } = post;
  /** 미리듣기가 안 된 영상. 플레이어를 만들지도 못했으면 code가 없다. */
  const [failed, setFailed] = useState<{ videoId: string; code?: number } | null>(null);
  const preview = useRef<PreviewHandle>(null);

  function check(text: string) {
    setFailed(null);
    take(text);
  }

  // 확인하기 전에 떠났던 링크. 칸에 보이는데 노래가 없는 채로 올라가면 안 된다.
  useEffect(() => {
    if (typed.link) take(typed.link);
  }, []);

  const status = song && checked?.videoId === song.videoId ? checked.status : null;
  const failure = song && failed?.videoId === song.videoId ? failed : null;
  const unplayable = failure?.code !== undefined ? playerReason(failure.code) : status && UNPLAYABLE[status];
  const listenable = song !== null && !unplayable && !failure;

  return (
    <section tabIndex={-1} aria-labelledby="info-song-heading">
      <h3 id="info-song-heading">노래 · 선택</h3>
      <input
        {...fieldProps("link", reasons)}
        type="text"
        inputMode="url"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        aria-label="유튜브 링크"
        placeholder="유튜브 링크 붙여넣기"
        value={typed.link ?? (song ? songLink(song) : "")}
        onChange={(event) => {
          const { value } = event.target;
          change((current) => ({ typed: { ...current.typed, link: value } }));
          if ((event.nativeEvent as InputEvent).inputType === "insertFromPaste") check(value);
        }}
        onBlur={() => typed.link !== undefined && check(typed.link)}
        onKeyDown={(event) => isEnter(event) && typed.link !== undefined && check(typed.link)}
      />
      <Reason field="link" reasons={reasons} />
      <div role="status">
        {unplayable ? (
          <>
            <p className="write-problem">{unplayable}</p>
            <p className="info-note">이대로 올리면 읽는 사람에게는 곡 제목과 유튜브 링크만 보여요.</p>
          </>
        ) : (
          <>
            {status && NOTES[status] && <p className="info-note">{NOTES[status]}</p>}
            {failure && <p className="info-note">지금은 들어볼 수 없어요. 시간은 직접 적을 수 있어요</p>}
          </>
        )}
      </div>
      {song && status === "login" && <LoginExpired onRetry={() => check(songLink(song))} />}

      {song && (
        <>
          {listenable && <SongPreview key={song.videoId} ref={preview} song={song} partReady={canPlayPart(post)} onFail={(code) => setFailed({ videoId: song.videoId, code })} />}
          {CLOCKS.map(({ which, label, here, placeholder }) => (
            <div key={which}>
              <div className="info-clock">
                <label htmlFor={`info-${which}`}>{label}</label>
                <input
                  {...fieldProps(which, reasons)}
                  type="text"
                  autoComplete="off"
                  placeholder={placeholder}
                  value={clockText(post, which)}
                  onChange={(event) => change((current) => typeClock(current, which, event.target.value))}
                  onBlur={() => change((current) => leaveClock(current, which))}
                />
                {listenable && (
                  <button type="button" onClick={() => change((current) => setClock(current, which, preview.current!.now()))}>
                    {here}
                  </button>
                )}
              </div>
              <Reason field={which} reasons={reasons} />
            </div>
          ))}
          <div className="info-pair">
            <div>
              <label htmlFor="info-songTitle">곡 제목</label>
              <input
                {...fieldProps("songTitle", reasons)}
                type="text"
                autoComplete="off"
                value={song.title}
                onChange={(event) => change((current) => ({ song: current.song && { ...current.song, title: event.target.value } }))}
              />
              <Reason field="songTitle" reasons={reasons} />
            </div>
            <div>
              <label htmlFor="info-artist">가수</label>
              <input
                {...fieldProps("artist", reasons)}
                type="text"
                autoComplete="off"
                value={song.artist}
                onChange={(event) => change((current) => ({ song: current.song && { ...current.song, artist: event.target.value } }))}
              />
              <Reason field="artist" reasons={reasons} />
            </div>
          </div>
        </>
      )}
      {(song || typed.link) && (
        <button
          type="button"
          className="info-remove"
          onClick={() => {
            // 이 단추는 사라진다.
            document.getElementById("info-link")!.focus();
            setFailed(null);
            remove();
          }}
        >
          노래 지우기
        </button>
      )}
    </section>
  );
}
