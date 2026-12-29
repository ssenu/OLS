import type { TimeOfDay, Weather } from "./types";

// 하늘과 유리의 색은 여기에만 적는다. sky.css는 skyVars가 만든 변수만 쓴다.

export type SkyKey = { weather: Weather; time: TimeOfDay };

/** 날씨를 안 골랐거나 글이 없으면 맑은 낮. */
export function skyOf(p: { weather: Weather | null; time: TimeOfDay } | null): SkyKey {
  return p?.weather ? { weather: p.weather, time: p.time } : { weather: "clear", time: "day" };
}

export const WEATHER_LABEL: Record<Weather, string> = { clear: "맑음", partly: "구름 조금", cloudy: "흐림", rain: "비", snow: "눈" };
export const TIME_LABEL: Record<TimeOfDay, string> = { day: "낮", sunset: "노을", night: "밤" };

type Sky = {
  /** 하늘 그라데이션의 위, 가운데, 아래 */
  colors: [string, string, string];
  cloud: string;
  /** 유리의 불투명도. 대비 시험을 통과하는 가장 옅은 값(0.02 단위). 유리로 보이게 0.2보다 옅게는 하지 않는다. */
  card: number;
  panel: number;
};

/** 사진 위에 떠 있는 유리의 불투명도. 흰 사진과 검은 사진 위에서도 읽히는 값. */
const FLOAT = 0.64;

const SUNSET_CLOUD = "rgba(255,196,186,.7)";
const NIGHT_CLOUD = "rgba(74,88,124,.55)";
const WHITE_CLOUD = "rgba(255,255,255,.95)";

const SKIES: Record<TimeOfDay, Record<Weather, Sky>> = {
  day: {
    clear: { colors: ["#2f7fdc", "#5aa3ee", "#8fc3f5"], cloud: WHITE_CLOUD, card: 0.64, panel: 0.32 },
    partly: { colors: ["#3f86d6", "#74aeea", "#a9cdf3"], cloud: WHITE_CLOUD, card: 0.62, panel: 0.28 },
    cloudy: { colors: ["#586b82", "#6c7f95", "#8394a8"], cloud: "rgba(226,232,240,.8)", card: 0.68, panel: 0.4 },
    rain: { colors: ["#2c3c52", "#54687f", "#7f91a5"], cloud: "rgba(52,66,86,.85)", card: 0.6, panel: 0.5 },
    snow: { colors: ["#93a7bc", "#bccad8", "#e4ebf2"], cloud: "rgba(255,255,255,.85)", card: 0.46, panel: 0.2 },
  },
  sunset: {
    clear: { colors: ["#3a3f8f", "#c9608a", "#f7a660"], cloud: SUNSET_CLOUD, card: 0.66, panel: 0.58 },
    partly: { colors: ["#454a92", "#c46f93", "#f3ae78"], cloud: SUNSET_CLOUD, card: 0.66, panel: 0.58 },
    cloudy: { colors: ["#4d4a66", "#8a7186", "#c49a92"], cloud: "rgba(120,96,118,.7)", card: 0.58, panel: 0.5 },
    rain: { colors: ["#2f2d45", "#5d5068", "#8d7480"], cloud: "rgba(60,52,76,.8)", card: 0.56, panel: 0.46 },
    snow: { colors: ["#5f5b7c", "#957f98", "#c9a5a8"], cloud: "rgba(240,214,214,.7)", card: 0.68, panel: 0.62 },
  },
  night: {
    clear: { colors: ["#060a1c", "#111a3e", "#27346a"], cloud: NIGHT_CLOUD, card: 0.7, panel: 0.64 },
    partly: { colors: ["#0a0e20", "#161f40", "#2c3763"], cloud: NIGHT_CLOUD, card: 0.6, panel: 0.5 },
    cloudy: { colors: ["#10131c", "#212836", "#384152"], cloud: NIGHT_CLOUD, card: 0.2, panel: 0.2 },
    rain: { colors: ["#090d17", "#182130", "#2c394b"], cloud: NIGHT_CLOUD, card: 0.2, panel: 0.2 },
    snow: { colors: ["#121829", "#273149", "#48556f"], cloud: NIGHT_CLOUD, card: 0.2, panel: 0.2 },
  },
};

type ChipColors = { stops: string[]; text: string };

/** 목록의 날씨 칩. 낮에는 날씨의 색, 노을과 밤에는 때의 색. 글자가 4.5:1이 되게 목업보다 진하게 했다. */
const DAY_CHIPS: Record<Weather, ChipColors> = {
  clear: { stops: ["#1a66c0", "#2676c4"], text: "#fff" },
  partly: { stops: ["#2f6aa8", "#4577a5"], text: "#fff" },
  cloudy: { stops: ["#55677d", "#66788d"], text: "#fff" },
  rain: { stops: ["#40546e", "#5a6e87"], text: "#fff" },
  snow: { stops: ["#9fb4c9", "#d5e0ea"], text: "#1d3552" },
};
const SUNSET_CHIP: ChipColors = { stops: ["#6a4a98", "#b04a3c", "#965416"], text: "#fff" };
const NIGHT_CHIP: ChipColors = { stops: ["#0d1533", "#34427a"], text: "#fff" };

export function chipOf({ weather, time }: SkyKey): ChipColors {
  return time === "day" ? DAY_CHIPS[weather] : time === "sunset" ? SUNSET_CHIP : NIGHT_CHIP;
}

/** 겹마다의 세기. 0이면 그 하늘에는 없는 겹이다. */
type Layers = Record<"sun" | "glow" | "moon" | "stars" | "clouds" | "rain" | "snow" | "fog", number>;

function layers({ weather, time }: SkyKey): Layers {
  const fair = weather === "clear" ? 1 : weather === "partly" ? 0.7 : 0;
  return {
    sun: time !== "day" ? 0 : weather === "clear" ? 1 : weather === "partly" ? 0.8 : 0,
    glow: time !== "sunset" ? 0 : weather === "clear" ? 1 : weather === "partly" ? 0.85 : 0,
    moon: time === "night" ? fair : 0,
    stars: time === "night" ? fair : 0,
    clouds: weather === "clear" ? 0 : 1,
    rain: weather === "rain" ? 1 : 0,
    snow: weather === "snow" ? 1 : 0,
    fog: weather === "rain" || weather === "snow" ? 1 : weather === "cloudy" ? 0.6 : 0,
  };
}

/**
 * 낮(비 제외)은 밝은 유리와 남색 글자, 비 / 노을 / 밤은 어두운 유리와 흰 글자.
 * --on-fg는 글자색으로 칠한 단추 위의 글자, --scheme은 브라우저가 그리는 것(달력 그림, 목록)에 줄 color-scheme.
 */
function glass({ weather, time }: SkyKey, { card, panel }: Sky): Record<`--${string}`, string> {
  if (time === "day" && weather !== "rain") {
    return {
      "--scheme": "light",
      "--card-fg": "#10233f",
      "--on-fg": "#fff",
      "--card-sub": "#44597a",
      "--card-bg": `rgba(255,255,255,${card})`,
      "--card-bd": "rgba(255,255,255,.95)",
      "--chip": "rgba(255,255,255,.62)",
      "--pfg": "#10233f",
      "--psub": "#243b5e",
      "--glass": `rgba(255,255,255,${panel})`,
      "--glass-bd": "rgba(255,255,255,.7)",
      "--float": `rgba(255,255,255,${FLOAT})`,
      "--shadow": "rgba(20,50,100,.35)",
    };
  }
  return {
    "--scheme": "dark",
    "--card-fg": "#fff",
    "--on-fg": "#1b2c47",
    "--card-sub": "rgba(255,255,255,.84)",
    "--card-bg": `rgba(15,25,50,${card})`,
    "--card-bd": "rgba(255,255,255,.36)",
    "--chip": "rgba(255,255,255,.16)",
    "--pfg": "#fff",
    "--psub": "rgba(255,255,255,.88)",
    "--glass": `rgba(15,25,50,${panel})`,
    "--glass-bd": "rgba(255,255,255,.3)",
    "--float": `rgba(15,25,50,${FLOAT})`,
    "--shadow": "rgba(0,0,0,.6)",
  };
}

/** 이 하늘의 CSS 변수. 색 값의 유일한 출처다. */
export function skyVars(k: SkyKey): Record<`--${string}`, string> {
  const sky = SKIES[k.time][k.weather];
  const strength = Object.fromEntries(
    Object.entries(layers(k)).flatMap(([name, value]) => [
      [`--${name}`, String(value)],
      // 없는 겹은 그리지도 않는다.
      [`--${name}-show`, value > 0 ? "visible" : "hidden"],
    ]),
  ) as Record<`--${string}`, string>;
  return {
    "--s1": sky.colors[0],
    "--s2": sky.colors[1],
    "--s3": sky.colors[2],
    "--cl": sky.cloud,
    "--sun-core": "rgba(255,246,205,.98)",
    "--sun-halo": "rgba(255,236,170,.5)",
    "--sun-edge": "rgba(255,236,170,0)",
    "--glow-core": "rgba(255,220,150,.95)",
    "--glow-halo": "rgba(255,160,90,.45)",
    "--glow-edge": "rgba(255,160,90,0)",
    "--moon-core": "#fdf6dc",
    "--moon-halo": "rgba(253,246,220,.32)",
    "--moon-edge": "rgba(253,246,220,0)",
    // 비, 눈, 별
    "--drop": "#fff",
    // 밤안개는 어둡게
    "--fog-color": k.time === "night" ? "rgba(128,128,128,.42)" : "rgba(255,255,255,.42)",
    // 하늘 위에 바로 그리는 아이콘
    "--on-sky": k.time === "day" && k.weather === "snow" ? "#2b4666" : "#fff",
    ...strength,
    // 구름 조금은 두 개만. 셋째 구름부터의 display.
    "--clouds-rest": k.weather === "clear" || k.weather === "partly" ? "none" : "block",
    ...glass(k, sky),
  };
}
