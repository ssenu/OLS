import { expect, type Page } from "@playwright/test";

// 글쓰기 화면에서 여러 시험이 함께 쓰는 손놀림: 게시판, 그리고 날짜, 장소, 날씨를 펼쳐서 고르기.

export const desk = (page: Page) => page.locator(".write");

type Panel = "day" | "place" | "sky";
/** 날짜 아래의 단추. "2026년 화요일", "서울숲", "비 12°" */
export const opener = (page: Page, which: Panel) => desk(page).locator(`.where [data-open="${which}"]`);
export const panel = (page: Page) => desk(page).locator(".panel");

/** 접혀 있으면 펼친다. */
export async function unfold(page: Page, which: Panel) {
  if ((await opener(page, which).getAttribute("aria-expanded")) !== "true") await opener(page, which).click();
  await expect(opener(page, which)).toHaveAttribute("aria-expanded", "true");
}

export async function fold(page: Page) {
  if (await panel(page).count()) await panel(page).getByRole("button", { name: "닫기", exact: true }).click();
  await expect(panel(page)).toHaveCount(0);
}

/** 날짜 칸을 펼쳐서 그 달로 넘기고 누른다. YYYY-MM-DD */
export async function pickDate(page: Page, date: string) {
  await unfold(page, "day");
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  const shown = panel(page).getByRole("status");
  const read = async () => (await shown.innerText()).match(/\d+/g)!.map(Number) as [number, number];
  for (let n = 0; n < 400; n++) {
    const [y, m] = await read();
    const away = (year - y) * 12 + month - m;
    if (away === 0) break;
    await panel(page).getByRole("button", { name: away < 0 ? "지난달" : "다음 달" }).click();
  }
  await panel(page).getByRole("button", { name: new RegExp(`^${month}월 ${day}일`) }).click();
  await expectDate(page, date);
}

export async function expectDate(page: Page, date: string) {
  const [year, month, day] = date.split("-").map(Number);
  await expect(opener(page, "day")).toHaveText(new RegExp(`^${year}년 .요일$`));
  await expect(desk(page).locator(".date button")).toHaveText([String(month), "", String(day)]);
}

export const boardButton = (page: Page) => desk(page).getByRole("button", { name: /^게시판/ });

export async function pickBoard(page: Page, name: string) {
  await boardButton(page).click();
  await desk(page).getByRole("menuitemradio", { name, exact: true }).click();
  await expect(boardButton(page)).toHaveText(name);
}

export async function pickWeather(page: Page, name: string) {
  await unfold(page, "sky");
  await panel(page).getByRole("radio", { name, exact: true }).check();
}

/** 날짜 옆과 맨 위의 O. 없으면 none */
export async function expectMark(page: Page, weather: string) {
  for (const mark of [desk(page).locator(".date .mark"), desk(page).locator(".top .mark")]) await expect(mark).toHaveAttribute("data-weather", weather);
}
