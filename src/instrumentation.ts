/** 서버가 시작할 때 한 번 불린다. 설정이 잘못됐으면 이유를 알리고 끝낸다. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { env } = await import("./server/env");
    try {
      env();
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
      process.exit(1);
    }
  }
}
