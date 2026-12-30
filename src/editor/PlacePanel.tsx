import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { LIMITS } from "../lib/post-schema";
import { fieldProps, goToField, isEnter, Reason, type InfoProps } from "./fields";
import { LoginExpired } from "./LoginExpired";
import { createAsker, placesPath, type FoundPlace } from "./lookups";
import { Panel } from "./Panel";
import { PlaceMap } from "./PlaceMap";
import { removePlace } from "./post-info";

const NOTHING = "찾은 곳이 없어요. 지도를 눌러 직접 찍을 수 있어요";
const FAILED = "장소 검색이 잠시 안 돼요. 지도를 눌러 직접 찍어 주세요.";

type Props = InfoProps & {
  /** 고른 게시판에는 장소가 꼭 있어야 한다. */
  required: boolean;
  onClose: () => void;
};

/** 장소. 검색해서 고르거나 지도를 눌러 찍는다. 검색 서비스의 규칙 때문에 입력하는 동안에는 찾지 않는다. */
export function PlacePanel({ post: { place }, change, reasons, required, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<FoundPlace[]>([]);
  const [note, setNote] = useState("");
  const [expired, setExpired] = useState(false);
  /** 장소 없이 지도를 열었다. */
  const [picking, setPicking] = useState(false);
  const [asker] = useState(createAsker);
  useEffect(() => asker.stop, [asker]);
  const panel = useRef<HTMLElement>(null);
  // 장소가 이미 있으면 이름이나 핀을 고치러 왔을 수 있어서, 폰의 자판을 올리지 않는다.
  useEffect(() => (place ? panel.current! : document.getElementById("info-place")!).focus({ preventScroll: true }), []);

  async function search() {
    const text = query.trim();
    setPlaces([]);
    setExpired(false);
    if (text === "") {
      asker.stop();
      setNote("찾을 곳을 적어 주세요");
      return goToField("place");
    }
    setNote("찾는 중…");
    const answer = await asker.ask<{ places: FoundPlace[] }>(placesPath(text));
    if (!answer) return;
    setExpired(answer.login === true);
    if (!answer.found) return setNote(answer.login ? "" : answer.problem || FAILED);
    setPlaces(answer.found.places);
    setNote(answer.found.places.length > 0 ? "" : NOTHING);
  }

  /** 누른 단추가 사라지는 일. 초점을 이 칸에 남긴다. */
  function settle(act: () => void) {
    act();
    panel.current!.focus({ preventScroll: true });
  }

  const choose = ({ name, lat, lng }: FoundPlace) =>
    settle(() => {
      change({ place: { name: name.slice(0, LIMITS.placeName), lat, lng } });
      setPlaces([]);
    });

  const remove = () =>
    settle(() => {
      change(removePlace);
      setPicking(false);
    });

  function pin(at: { lat: number; lng: number }) {
    flushSync(() => change((current) => ({ place: { name: current.place?.name ?? "", ...at } })));
    // 손으로 찍은 곳에는 이름이 없다. 누른 그 순간에 옮겨야 아이폰에서 자판이 올라온다.
    if (!place) goToField("placeName");
  }

  return (
    <Panel ref={panel} name="장소" onClose={onClose}>
      <div className="ask">
        <input
          {...fieldProps("place", reasons)}
          type="text"
          enterKeyHint="search"
          autoComplete="off"
          aria-label="장소 검색"
          placeholder="이름이나 주소로 찾기"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (!isEnter(event)) return;
            event.preventDefault();
            void search();
          }}
        />
        <button type="button" onClick={search}>
          검색
        </button>
      </div>
      <Reason field="place" reasons={reasons} />
      <p className="panel-note" role="status">
        {note || (!place && !reasons.place && places.length === 0 && (required ? "이 게시판의 글에는 장소가 꼭 필요해요" : "장소는 안 넣어도 돼요"))}
      </p>
      {expired && <LoginExpired onRetry={search} />}
      {places.length > 0 && (
        <>
          <ul className="found" aria-label="찾은 곳">
            {places.map((found) => (
              <li key={`${found.lat},${found.lng},${found.name}`}>
                <button type="button" onClick={() => choose(found)}>
                  <b>{found.name}</b> <span>{found.address}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="info-credits">
            <a href="https://www.openstreetmap.org/copyright" target="_blank">
              © OpenStreetMap
            </a>
          </p>
        </>
      )}

      {place && (
        <>
          <div className="named">
            <label htmlFor="info-placeName">글에 보일 이름</label>
            <input
              {...fieldProps("placeName", reasons)}
              type="text"
              autoComplete="off"
              value={place.name}
              onChange={(event) => change((current) => (current.place ? { place: { ...current.place, name: event.target.value } } : current))}
            />
          </div>
          <Reason field="placeName" reasons={reasons} />
        </>
      )}
      {(place || picking) && <PlaceMap place={place} onPin={pin} />}
      <p className="panel-note">
        {!place && !picking && (
          <button type="button" onClick={() => settle(() => setPicking(true))}>
            지도에서 찍기
          </button>
        )}
        {place && (
          <button type="button" onClick={remove}>
            장소 빼기
          </button>
        )}
      </p>
    </Panel>
  );
}
