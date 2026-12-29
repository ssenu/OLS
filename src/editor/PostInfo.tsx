import { needsPlace } from "../lib/place-rule";
import type { Board } from "../lib/types";
import { CoverPicker } from "./CoverPicker";
import { fieldOf, fieldProps, Reason } from "./fields";
import { PlacePicker } from "./PlacePicker";
import type { InfoField, Reasons, Stored } from "./post-info";
import type { PostState } from "./post-state";
import { SongPicker } from "./SongPicker";
import { today } from "./today";
import type { ChangePost } from "./use-block-actions";
import type { SongLookup } from "./use-song";
import type { WeatherLookup } from "./use-weather";
import { WeatherPicker } from "./WeatherPicker";
import "./info.css";

/** 글 정보의 부분들이 함께 받는 것 */
export type InfoProps = { post: PostState; change: ChangePost; reasons: Reasons };

type Props = InfoProps & {
  boards: Board[];
  stored: Stored;
  /** 서버에서 찾을 수 없던 사진 */
  missing: ReadonlySet<string>;
  weather: WeatherLookup;
  song: SongLookup;
  /** 초점이 있는 칸을 알린다. */
  onTyping: (field: InfoField | null) => void;
  /** 올리는 동안에는 고칠 수 없다. */
  locked: boolean;
};

/** 글 정보: 게시판, 날짜, 장소, 날씨, 노래, 대표 사진. */
export function PostInfo({ boards, stored, missing, weather, song, onTyping, locked, ...info }: Props) {
  const { post, change, reasons } = info;
  const board = boards.find(({ id }) => id === post.boardId);
  return (
    <div className="info" inert={locked} onFocus={(event) => onTyping(fieldOf(event.target))} onBlur={() => onTyping(null)}>
      <div className="info-pair">
        <div>
          <label htmlFor="info-board">게시판</label>
          <select {...fieldProps("board", reasons)} value={board?.id ?? ""} onChange={(event) => change({ boardId: event.target.value })}>
            {!board && (
              <option value="" disabled>
                고르기
              </option>
            )}
            {boards.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <Reason field="board" reasons={reasons} />
        </div>
        <div>
          <label htmlFor="info-date">날짜</label>
          <input {...fieldProps("date", reasons)} type="date" max={today()} value={post.date} onChange={(event) => change({ date: event.target.value })} />
          <Reason field="date" reasons={reasons} />
        </div>
      </div>
      <PlacePicker {...info} required={board !== undefined && needsPlace(board, stored)} />
      <WeatherPicker {...info} lookup={weather} />
      <SongPicker {...info} lookup={song} />
      <CoverPicker {...info} missing={missing} />
    </div>
  );
}
