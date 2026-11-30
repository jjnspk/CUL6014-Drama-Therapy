import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import type { DbEnv } from "../env";
import { schema } from "./schema";

export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

export interface Database {
  db: DB;
  driver: "postgres" | "pglite";
  ping(): Promise<void>;
  close(): Promise<void>;
}

export function createDatabase(
  env: Pick<DbEnv, "DB_DRIVER" | "DATABASE_URL" | "PGLITE_DIR">,
): Database {
  if (env.DB_DRIVER === "pglite") {
    const client = env.PGLITE_DIR ? new PGlite(env.PGLITE_DIR) : new PGlite();
    const db = drizzlePglite({ client, schema }) as unknown as DB;
    return {
      db,
      driver: "pglite",
      ping: async () => {
        await db.execute(sql`select 1`);
      },
      close: () => client.close(),
    };
  }
  const client = postgres(env.DATABASE_URL!, {
    max: 10,
    idle_timeout: 20,
    connect_timeout: 15,
    // Neon 풀러(pgbouncer)와 함께 쓸 수 있도록 prepared statement를 끈다
    prepare: false,
    onnotice: () => {},
  });
  const db = drizzlePostgres({ client, schema }) as unknown as DB;
  return {
    db,
    driver: "postgres",
    ping: () => withDbRetry(async () => void (await db.execute(sql`select 1`))),
    close: () => client.end({ timeout: 5 }),
  };
}

const RETRYABLE = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "EPIPE",
  "CONNECTION_CLOSED",
  "CONNECTION_ENDED",
  "CONNECTION_DESTROYED",
  "CONNECT_TIMEOUT",
  "57P01", // admin_shutdown (Neon 컴퓨트 일시 정지)
  "57P03", // cannot_connect_now
  "08000",
  "08001",
  "08003",
  "08006",
]);

export function isRetryableDbError(err: unknown): boolean {
  let e: unknown = err;
  for (let depth = 0; e && depth < 4; depth++) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string" && RETRYABLE.has(code)) return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}

/** 연결 오류만 최대 3회 지수 백오프로 재시도한다(Neon 무료 플랜의 콜드 스타트 대응). */
export async function withDbRetry<T>(fn: () => Promise<T>, retries = 3): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= retries || !isRetryableDbError(err)) throw err;
      await new Promise((r) => setTimeout(r, 200 * 2 ** attempt));
    }
  }
}

export function pgErrorCode(err: unknown): string | undefined {
  let e: unknown = err;
  for (let depth = 0; e && depth < 4; depth++) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string") return code;
    e = (e as { cause?: unknown }).cause;
  }
  return undefined;
}
