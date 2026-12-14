import { defineConfig, devices } from "@playwright/test";

export const E2E_PORT = 3100;
export const E2E_PASSWORD = "e2e-admin-password";

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${E2E_PORT}`,
    trace: "retain-on-failure",
  },
  // PW_CHANNEL=chrome 이면 설치된 Google Chrome을 쓴다(브라우저 다운로드 없이 로컬 실행)
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}),
      },
    },
  ],
  // 빌드된 서버를 PGlite 메모리 DB로 띄운다 (pnpm build 먼저)
  webServer: {
    command: "node apps/server/dist/index.js",
    url: `http://127.0.0.1:${E2E_PORT}/healthz`,
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      NODE_ENV: "test",
      PORT: String(E2E_PORT),
      HOST: "127.0.0.1",
      DB_DRIVER: "pglite",
      PGLITE_DIR: "",
      ADMIN_PASSWORD: E2E_PASSWORD,
      SESSION_SECRET: "e2e-secret-e2e-secret-e2e-secret-e2e",
      PUBLIC_BASE_URL: `http://127.0.0.1:${E2E_PORT}`,
      ENABLE_FAKE_PARTICIPANTS: "true",
      PURGE_AFTER_DAYS: "0",
      REVEAL_TIMER_SECONDS: "12",
      LOG_LEVEL: "warn",
    },
  },
});
