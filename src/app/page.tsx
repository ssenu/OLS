import { Landing } from "../components/Landing";
import { listPins, listPosts } from "../server/posts";
import { currentUser } from "../server/session";
import { getIntro } from "../server/settings";

const RECENT = 3;

export default async function HomePage() {
  // 쿠키를 먼저 읽어서, 빌드할 때 미리 그려지지 않게 한다.
  const loggedIn = (await currentUser()) !== null;
  return <Landing pins={listPins()} recent={listPosts({ limit: RECENT }).items} intro={getIntro()} loggedIn={loggedIn} />;
}
