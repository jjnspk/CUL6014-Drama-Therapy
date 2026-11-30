/**
 * 세션 데이터 삭제.
 *   pnpm purge --session K7QM        특정 세션 삭제
 *   pnpm purge --older-than-days 7   만든 지 7일 지난 세션 삭제(기본)
 */
import { parseArgs } from "node:util";
import { createDatabase } from "./db/client";
import { loadDbEnv, loadDotEnv } from "./env";
import { purgeSessions } from "./services/sessions";

loadDotEnv();

const { values } = parseArgs({
  options: {
    session: { type: "string" },
    "older-than-days": { type: "string" },
  },
});
const env = loadDbEnv();
const database = createDatabase(env);
try {
  const n = await purgeSessions(
    { db: database.db },
    values.session
      ? { code: values.session }
      : { olderThanDays: Number(values["older-than-days"] ?? 7) },
  );
  console.log(`세션 ${n}개를 삭제했어요.`);
} finally {
  await database.close();
}
