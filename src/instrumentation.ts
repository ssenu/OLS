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
    // import를 이 조건 안에 적어야 Edge용 묶음에 서버 코드가 들어가지 않는다.
    scheduleDaily(async () => {
      const { cleanupOrphans } = await import("./server/photos");
      await cleanupOrphans(new Date());
    });
  }
}

/** 안 쓰는 사진을 시작하고 조금 뒤에 한 번, 그 뒤로 하루마다 치운다. 실패해도 서버는 계속 돈다. */
function scheduleDaily(cleanup: () => Promise<void>) {
  const run = () => cleanup().catch((error) => console.error("남은 사진을 정리하지 못했어요", error));
  setTimeout(run, 10_000).unref();
  setInterval(run, 24 * 60 * 60 * 1000).unref();
}
