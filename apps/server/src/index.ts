import { buildApp } from "./app";
import { createDatabase } from "./db/client";
import { runMigrations } from "./db/migrate";
import { loadDotEnv, loadEnv } from "./env";
import { purgeSessions } from "./services/sessions";

loadDotEnv();

async function main() {
  const env = loadEnv();
  const database = createDatabase(env);
  // 마이그레이션은 멱등이라 시작할 때마다 돌려도 된다(PGlite 메모리 모드에서는 필수)
  await runMigrations(database);
  const { app } = await buildApp({ env, database });

  let purgeTimer: NodeJS.Timeout | undefined;
  if (env.PURGE_AFTER_DAYS > 0) {
    const purge = async () => {
      try {
        const n = await purgeSessions({ db: database.db }, { olderThanDays: env.PURGE_AFTER_DAYS });
        if (n) app.log.info({ n }, "오래된 세션을 삭제했어요");
      } catch (err) {
        app.log.warn({ err }, "세션 자동 삭제 실패");
      }
    };
    void purge();
    purgeTimer = setInterval(purge, 6 * 60 * 60 * 1000);
    purgeTimer.unref();
  }

  let closing = false;
  const shutdown = async (signal: string) => {
    if (closing) return;
    closing = true;
    app.log.info({ signal }, "shutting down");
    clearInterval(purgeTimer);
    const force = setTimeout(() => process.exit(1), 10_000);
    force.unref();
    try {
      await app.close();
      await database.close();
    } finally {
      process.exit(0);
    }
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));

  await app.listen({ host: env.HOST, port: env.PORT });
  if (env.DB_DRIVER === "pglite" && !env.PGLITE_DIR) {
    app.log.warn("PGlite 메모리 모드예요. 서버를 끄면 데이터가 사라져요.");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
