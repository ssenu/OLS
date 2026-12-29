import Link from "next/link";
import { Cover } from "../components/Cover";
import { LoginLink } from "../components/LoginLink";
import { Sky, SkyScope } from "../components/Sky";
import { WeatherChip } from "../components/WeatherChip";
import { skyOf } from "../lib/sky";
import { listPosts } from "../server/posts";
import { currentUser } from "../server/session";
import { getIntro } from "../server/settings";

export default async function HomePage() {
  const user = await currentUser();
  const { items } = listPosts({});
  const post = items[0];
  return (
    <SkyScope sky={skyOf(post ?? null)} className="home">
      <div className="home-sky">
        <Sky />
      </div>
      <main>
        <header className="ols-panel">
          <h1>OLS</h1>
          <p className="home-intro">{getIntro()}</p>
        </header>
        {post && (
          <article className="ols-card">
            <div className="home-cover">
              <Cover photoId={post.cover} sky={skyOf(post)} size="view" />
            </div>
            <h2>{post.title}</h2>
            <WeatherChip weather={post.weather} temp={post.temp} time={post.time} />
          </article>
        )}
        {post && (
          <ul className="ols-card">
            {items.map(({ id, title }) => (
              <li key={id}>
                <Link href={`/post/${id}`} scroll={false}>
                  {title}
                </Link>
              </li>
            ))}
          </ul>
        )}
        <footer className="ols-panel">
          <LoginLink loggedIn={user !== null} />
        </footer>
      </main>
    </SkyScope>
  );
}
