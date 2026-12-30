import { cookies } from "next/headers";
import { koreanYear } from "../lib/dates";
import { listBoards } from "../server/boards";
import { listShelf, listSpots } from "../server/posts";
import { currentUser } from "../server/session";
import { getIntro } from "../server/settings";
import { MODE_COOKIE, readAddress } from "./address";
import { Home } from "./Home";

/** 첫 화면에 필요한 자료를 모두 모아서 그린다. query는 주소에 적힌 것이다. */
export async function HomeScreen({ query }: { query: URLSearchParams }) {
  // 쿠키를 먼저 읽어서, 빌드할 때 미리 그려지지 않게 한다.
  const loggedIn = (await currentUser()) !== null;
  const view = readAddress(query, (await cookies()).get(MODE_COOKIE)?.value);
  return <Home posts={listShelf()} spots={listSpots()} boards={listBoards()} thisYear={koreanYear(new Date())} view={view} intro={getIntro()} loggedIn={loggedIn} />;
}
