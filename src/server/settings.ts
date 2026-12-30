import { db } from "./db";

const DEFAULT_INTRO = "함께 걸은 날들을\n지도 위에 하나씩 남겨요.";

export function getIntro(): string {
  const row = db().prepare("SELECT value FROM settings WHERE key = 'intro'").get() as { value: string } | undefined;
  return row?.value ?? DEFAULT_INTRO;
}

export function setIntro(text: string): void {
  db().prepare("INSERT INTO settings (key, value) VALUES ('intro', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(text);
}
