import { createDatabase } from "./db/client";
import { runMigrations } from "./db/migrate";
import { loadDbEnv, loadDotEnv } from "./env";

loadDotEnv();

const env = loadDbEnv();
if (env.DB_DRIVER === "pglite" && !env.PGLITE_DIR) {
  console.log("PGlite 메모리 모드는 서버 시작 시 마이그레이션해요. 건너뜁니다.");
  process.exit(0);
}
const database = createDatabase(env);
try {
  await runMigrations(database);
  console.log("마이그레이션 완료");
} finally {
  await database.close();
}
