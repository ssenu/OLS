export type User = { id: string; password: string };

export type Env = {
  users: [User, User];
  sessionSecret: string;
  siteUrl: URL;
  dataDir: string;
  trustCloudflareIp: boolean;
  /** 노래를 넣고 듣는 기능. 꺼도 저장된 노래는 그대로 있다. */
  music: boolean;
  urls: { nominatim: string; forecast: string; archive: string; oembed: string };
};

const MIN_PASSWORD = 8;
const MIN_SECRET = 32;

/** 설정을 읽고 검사한다. 잘못된 곳이 있으면 이유를 모두 담아 던진다. 값 자체는 메시지에 넣지 않는다. */
export function loadEnv(source: Record<string, string | undefined>): Env {
  const problems: string[] = [];

  const required = (name: string): string => {
    const value = source[name];
    if (value?.trim()) return value;
    problems.push(`${name} 값이 비어 있어요.`);
    return "";
  };

  const atLeast = (name: string, min: number): string => {
    const value = required(name);
    if (value && value.length < min) problems.push(`${name} 값은 ${min}자 이상이어야 해요.`);
    return value;
  };

  const httpUrl = (name: string, value: string): URL | null => {
    const url = URL.parse(value);
    if (url?.protocol === "http:" || url?.protocol === "https:") return url;
    problems.push(`${name} 값은 http:// 나 https:// 로 시작하는 주소여야 해요.`);
    return null;
  };

  const serviceUrl = (name: string, fallback: string): string => {
    const value = source[name] || fallback;
    httpUrl(name, value);
    return value;
  };

  const user = (n: 1 | 2): User => ({
    id: required(`OLS_USER${n}_ID`),
    password: atLeast(`OLS_USER${n}_PASSWORD`, MIN_PASSWORD),
  });

  const users: [User, User] = [user(1), user(2)];
  if (users[0].id && users[0].id === users[1].id) problems.push("OLS_USER1_ID와 OLS_USER2_ID가 같아요. 서로 다르게 적어 주세요.");

  const sessionSecret = atLeast("SESSION_SECRET", MIN_SECRET);

  const site = required("SITE_URL");
  const siteUrl = site ? httpUrl("SITE_URL", site) : null;

  const onOff = (name: string): boolean => {
    const value = source[name] ?? "";
    if (!["", "0", "1", "false", "true"].includes(value)) problems.push(`${name}는 true나 false로 적어 주세요.`);
    return value === "1" || value === "true";
  };

  const trustCloudflareIp = onOff("TRUST_CLOUDFLARE_IP");
  const music = onOff("MUSIC");

  const urls = {
    nominatim: serviceUrl("NOMINATIM_URL", "https://nominatim.openstreetmap.org/search"),
    forecast: serviceUrl("OPEN_METEO_FORECAST_URL", "https://api.open-meteo.com/v1/forecast"),
    archive: serviceUrl("OPEN_METEO_ARCHIVE_URL", "https://archive-api.open-meteo.com/v1/archive"),
    oembed: serviceUrl("YOUTUBE_OEMBED_URL", "https://www.youtube.com/oembed"),
  };

  if (problems.length > 0 || !siteUrl) {
    throw new Error(`설정을 확인해 주세요 (.env.example 참고).\n${problems.map((p) => `- ${p}`).join("\n")}`);
  }

  return {
    users,
    sessionSecret,
    siteUrl,
    dataDir: source.OLS_DATA_DIR || "./data",
    trustCloudflareIp,
    music,
    urls,
  };
}

let cached: Env | undefined;

export function env(): Env {
  cached ??= loadEnv(process.env);
  return cached;
}
