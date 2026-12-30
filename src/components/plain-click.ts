import type { MouseEvent } from "react";

/** 새 탭으로 여는 것 같은 누름이 아닌지. 그런 누름은 브라우저에 맡긴다. */
export const isPlainClick = (event: MouseEvent) => !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);
