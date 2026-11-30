import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { migrate as migratePostgres } from "drizzle-orm/postgres-js/migrator";
import { type Database, withDbRetry } from "./client";

/** src/db/ 와 번들된 dist/ 양쪽에서 drizzle/ 폴더를 찾는다. */
export function findMigrationsDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    process.env.MIGRATIONS_DIR,
    resolve(here, "../drizzle"),
    resolve(here, "../../drizzle"),
    resolve(process.cwd(), "drizzle"),
    resolve(process.cwd(), "apps/server/drizzle"),
  ].filter((p): p is string => !!p);
  const found = candidates.find((p) => existsSync(resolve(p, "meta/_journal.json")));
  if (!found) throw new Error("마이그레이션 폴더(drizzle/)를 찾을 수 없어요.");
  return found;
}

/** 멱등. 이미 적용된 마이그레이션은 건너뛴다. */
export async function runMigrations(database: Database): Promise<void> {
  const migrationsFolder = findMigrationsDir();
  if (database.driver === "pglite") {
    await migratePglite(database.db as unknown as PgliteDatabase, { migrationsFolder });
  } else {
    await withDbRetry(() =>
      migratePostgres(database.db as unknown as PostgresJsDatabase, { migrationsFolder }),
    );
  }
}
