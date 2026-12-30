/** 제목이 이보다 길면 폰에서 작게 쓴다. 그래야 아래의 유튜브 화면이 처음부터 다 보인다. */
export const isLongTitle = (title: string) => [...title].length > 40;
