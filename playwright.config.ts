import { defineConfig, devices } from "@playwright/test";

/** 앱의 포트. 다음 두 번호는 가짜 서비스와 노래를 끈 앱이 쓴다. 작업 폴더를 나눠 동시에 시험할 때는 OLS_E2E_PORT로 겹치지 않게 한다. */
const PORT = Number(process.env.OLS_E2E_PORT ?? 3310);
const APP_URL = `http://127.0.0.1:${PORT}`;
const FAKE_URL = `http://127.0.0.1:${PORT + 1}`;
/** 노래를 끈 앱. 빌드와 데이터는 함께 쓴다. music-off.spec.ts만 본다. */
const QUIET_URL = `http://127.0.0.1:${PORT + 2}`;

/** 앱의 설정. 선택 값까지 모두 적는다. 개발용 .env가 있어도 시험에 섞이지 않게. */
const SETTINGS = {
  OLS_USER1_ID: "e2e-one",
  OLS_USER1_PASSWORD: "e2e-password-one",
  OLS_USER2_ID: "e2e-two",
  OLS_USER2_PASSWORD: "e2e-password-two",
  SESSION_SECRET: "e2e-session-secret-made-up-0123456789",
  SITE_URL: APP_URL,
  OLS_DATA_DIR: ".e2e-data",
  TRUST_CLOUDFLARE_IP: "false",
  MUSIC: "true",
  NOMINATIM_URL: `${FAKE_URL}/nominatim`,
  OPEN_METEO_FORECAST_URL: `${FAKE_URL}/forecast`,
  OPEN_METEO_ARCHIVE_URL: `${FAKE_URL}/archive`,
  YOUTUBE_OEMBED_URL: `${FAKE_URL}/oembed`,
};

/** 배포할 때처럼 설정 없이 빌드한다. 지우지 않고 비워야 개발용 .env의 값도 들어오지 않는다. */
const BUILD = `node -e "for (const name of '${Object.keys(SETTINGS)}'.split(',')) process.env[name] = ''; child_process.execSync('npm run build', { stdio: 'inherit' })"`;

export default defineConfig({
  testDir: "e2e",
  // 두 프로젝트가 서버와 데이터 폴더를 함께 쓰므로 한 번에 하나씩 돈다.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  reporter: "list",
  // 드물게 실패한 까닭도 볼 수 있게, 실패한 시험의 기록을 test-results/에 남긴다.
  use: { baseURL: APP_URL, locale: "ko-KR", timezoneId: "Asia/Seoul", trace: "retain-on-failure" },
  projects: [
    { name: "pc", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    { name: "phone", use: { ...devices["iPhone 13"], viewport: { width: 360, height: 664 } } },
  ],
  webServer: [
    {
      command: "node e2e/fake-services.ts",
      url: `${FAKE_URL}/health`,
      env: { FAKE_PORT: new URL(FAKE_URL).port },
      reuseExistingServer: false,
    },
    {
      // 지난 실행의 데이터를 지우고, 프로덕션 빌드를 next start로 띄운다 (배포의 standalone server.js와는 다르다).
      command: `node -e "fs.rmSync('.e2e-data',{recursive:true,force:true})" && ${BUILD} && npm start -- -p ${new URL(APP_URL).port} -H 127.0.0.1`,
      url: `${APP_URL}/api/health`,
      timeout: 180_000,
      reuseExistingServer: false,
      env: SETTINGS,
    },
    {
      // 서버는 차례로 켜지므로 위의 빌드가 끝난 뒤다.
      command: `npm start -- -p ${new URL(QUIET_URL).port} -H 127.0.0.1`,
      url: `${QUIET_URL}/api/health`,
      reuseExistingServer: false,
      env: { ...SETTINGS, SITE_URL: QUIET_URL, MUSIC: "false" },
    },
  ],
});
