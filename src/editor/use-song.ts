import { useCallback, useEffect, useState } from "react";
import { parseYouTubeUrl } from "../lib/youtube-url";
import { createAsker, songLink, songPath, type FoundSong, type SongStatus } from "./lookups";
import { removeSong, takeLink } from "./post-info";
import type { ChangePost } from "./use-block-actions";

/** looking: 아직 답이 없다. login: 로그인이 풀려서 확인하지 못했다. */
export type SongCheck = SongStatus | "looking" | "login";

export type SongLookup = {
  /** 마지막에 확인한 영상과 그 답 */
  checked: { videoId: string; status: SongCheck } | null;
  /** 링크를 확인하고 노래로 삼는다. 비었으면 노래를 지우고, 영상 링크가 아니면 그대로 둔다. */
  take(text: string): void;
  remove(): void;
};

/** 노래 링크를 확인하고, 제목과 가수를 채운다. */
export function useSong(change: ChangePost): SongLookup {
  const [checked, setChecked] = useState<SongLookup["checked"]>(null);
  const [asker] = useState(createAsker);
  useEffect(() => asker.stop, [asker]);

  const remove = useCallback(() => {
    asker.stop();
    setChecked(null);
    change(removeSong);
  }, [asker, change]);

  const take = useCallback(
    async (text: string) => {
      const url = text.trim();
      if (url === "") return remove();
      const link = parseYouTubeUrl(url);
      if (!link) return;
      const { videoId } = link;
      change((current) => takeLink(current, link));
      setChecked({ videoId, status: "looking" });
      const answer = await asker.ask<FoundSong>(songPath(url));
      if (!answer) return;
      if (answer.login) {
        // 확인하지 못한 링크로 되돌려서, 로그인하러 이 화면을 떠났다 와도 다시 확인하게 한다.
        change((current) => (current.song?.videoId === videoId ? { typed: { link: songLink(current.song), ...current.typed } } : current));
        return setChecked({ videoId, status: "login" });
      }
      const found = answer.found ?? { status: "unavailable" as const };
      setChecked({ videoId, status: found.status });
      if (found.status !== "ok") return;
      // 기다리는 동안 적은 것은 덮지 않는다.
      change((current) => {
        const { song } = current;
        return song?.videoId === videoId ? { song: { ...song, title: song.title || found.title, artist: song.artist || found.artist } } : current;
      });
    },
    [asker, change, remove],
  );

  return { checked, take, remove };
}
