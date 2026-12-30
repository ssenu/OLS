import { HomeScreen } from "../home/HomeScreen";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function HomePage({ searchParams }: Props) {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams)) if (value !== undefined) query.set(name, [value].flat()[0] ?? "");
  return <HomeScreen query={query} />;
}
