import { LoginLink } from "../components/LoginLink";
import { currentUser } from "../server/session";

export default async function HomePage() {
  const user = await currentUser();
  return (
    <main>
      <h1>OLS</h1>
      <LoginLink loggedIn={user !== null} />
    </main>
  );
}
