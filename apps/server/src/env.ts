import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";

const bool = (def: boolean) =>
  z
    .enum(["true", "false", "1", "0", ""])
    .optional()
    .transform((v) => (v === undefined || v === "" ? def : v === "true" || v === "1"));

export const dbEnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    DB_DRIVER: z.enum(["postgres", "pglite"]).default("postgres"),
    DATABASE_URL: z.string().optional(),
    /** pglite 데이터 폴더. 비우면 메모리(재시작 시 사라짐) */
    PGLITE_DIR: z.string().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.DB_DRIVER === "postgres" && !v.DATABASE_URL) {
      ctx.addIssue({
        code: "custom",
        path: ["DATABASE_URL"],
        message: "DB_DRIVER=postgres에는 DATABASE_URL이 필요해요.",
      });
    }
  });

export const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    HOST: z.string().default("0.0.0.0"),
    DB_DRIVER: z.enum(["postgres", "pglite"]).default("postgres"),
    DATABASE_URL: z.string().optional(),
    PGLITE_DIR: z.string().optional(),
    ADMIN_PASSWORD: z.string().min(1, "ADMIN_PASSWORD가 필요해요."),
    SESSION_SECRET: z.string().min(32, "SESSION_SECRET은 32자 이상이어야 해요."),
    PUBLIC_BASE_URL: z
      .url()
      .optional()
      .or(z.literal("").transform(() => undefined))
      .transform((v) => v?.replace(/\/+$/, "")),
    ENABLE_FAKE_PARTICIPANTS: bool(false),
    /** '타이머 시작'을 누른 뒤 자동 공개까지 걸리는 시간(초) */
    REVEAL_TIMER_SECONDS: z.coerce.number().int().min(1).max(3600).default(180),
    TRUST_PROXY: bool(true),
    /** 이 일수보다 오래된 세션을 자동 삭제. 0이면 끈다 */
    PURGE_AFTER_DAYS: z.coerce.number().int().min(0).default(7),
    WEB_DIST: z.string().optional(),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),
  })
  .superRefine((v, ctx) => {
    if (v.DB_DRIVER === "postgres" && !v.DATABASE_URL) {
      ctx.addIssue({
        code: "custom",
        path: ["DATABASE_URL"],
        message: "DB_DRIVER=postgres에는 DATABASE_URL이 필요해요.",
      });
    }
    if (v.NODE_ENV === "production") {
      if (!v.PUBLIC_BASE_URL) {
        ctx.addIssue({
          code: "custom",
          path: ["PUBLIC_BASE_URL"],
          message:
            "운영 환경에는 PUBLIC_BASE_URL(또는 Render의 RENDER_EXTERNAL_URL)이 필요해요(참여 주소).",
        });
      }
      if (v.ADMIN_PASSWORD.length < 8 || v.ADMIN_PASSWORD === "change-me") {
        ctx.addIssue({
          code: "custom",
          path: ["ADMIN_PASSWORD"],
          message: "운영 환경의 ADMIN_PASSWORD는 8자 이상, 기본값이 아니어야 해요.",
        });
      }
    }
  });

export type Env = z.infer<typeof envSchema>;
export type DbEnv = z.infer<typeof dbEnvSchema>;

function format(err: z.ZodError): string {
  return err.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  // Render는 웹 서비스 주소를 RENDER_EXTERNAL_URL로 넣어 준다. PUBLIC_BASE_URL을 비워 두면 이 값을 쓴다.
  const r = envSchema.safeParse({
    ...source,
    PUBLIC_BASE_URL: source.PUBLIC_BASE_URL || source.RENDER_EXTERNAL_URL || undefined,
  });
  if (!r.success) throw new Error("환경 변수가 올바르지 않아요:\n" + format(r.error));
  return r.data;
}

export function loadDbEnv(source: NodeJS.ProcessEnv = process.env): DbEnv {
  const r = dbEnvSchema.safeParse(source);
  if (!r.success) throw new Error("환경 변수가 올바르지 않아요:\n" + format(r.error));
  return r.data;
}

/** 개발 중에는 저장소 루트의 .env를 읽는다(운영에서는 플랫폼 환경 변수를 쓴다). */
export function loadDotEnv(): void {
  if (process.env.NODE_ENV === "production") return;
  for (const p of [resolve(process.cwd(), ".env"), resolve(process.cwd(), "../../.env")]) {
    if (existsSync(p)) {
      process.loadEnvFile(p);
      return;
    }
  }
}
