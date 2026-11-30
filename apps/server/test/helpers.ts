import type { LightMyRequestResponse } from "fastify";
import { buildApp } from "../src/app";
import { createDatabase } from "../src/db/client";
import { runMigrations } from "../src/db/migrate";
import { loadEnv } from "../src/env";

export const ADMIN_PASSWORD = "test-password-1234";

export async function setup(overrides: Record<string, string> = {}) {
  const env = loadEnv({
    NODE_ENV: "test",
    DB_DRIVER: "pglite",
    ADMIN_PASSWORD,
    SESSION_SECRET: "x".repeat(40),
    PUBLIC_BASE_URL: "https://example.test",
    ENABLE_FAKE_PARTICIPANTS: "true",
    LOG_LEVEL: "silent",
    WEB_DIST: "/nonexistent",
    ...overrides,
  });
  const database = createDatabase(env);
  await runMigrations(database);
  const { app, io, ctx } = await buildApp({ env, database, logger: false });
  await app.ready();

  let adminCookie = "";
  const api = {
    app,
    io,
    ctx,
    database,
    async close() {
      await app.close();
      await database.close();
    },
    async login() {
      const r = await app.inject({
        method: "POST",
        url: "/api/admin/login",
        payload: { password: ADMIN_PASSWORD },
      });
      if (r.statusCode !== 200) throw new Error("login failed " + r.body);
      const c = r.cookies.find((x) => x.name === "om_admin")!;
      adminCookie = `om_admin=${c.value}`;
      return adminCookie;
    },
    get adminCookie() {
      return adminCookie;
    },
    admin(method: "GET" | "POST" | "DELETE", url: string, payload?: unknown) {
      return app.inject({
        method,
        url: "/api/admin" + url,
        headers: { cookie: adminCookie },
        ...(payload !== undefined ? { payload: payload as object } : {}),
      });
    },
    async createSession(title = "테스트 세션") {
      const r = await api.admin("POST", "/sessions", { title });
      if (r.statusCode !== 201) throw new Error("create failed " + r.body);
      return r.json().code as string;
    },
    async join(code: string, name: string, clue = "") {
      const r = await app.inject({
        method: "POST",
        url: `/api/sessions/${code}/participants`,
        payload: { name, clue },
      });
      if (r.statusCode !== 201) throw new Error("join failed " + r.body);
      return r.json() as { participantId: string; token: string };
    },
    me(code: string, token: string) {
      return app.inject({
        method: "GET",
        url: `/api/sessions/${code}/me`,
        headers: { authorization: `Bearer ${token}` },
      });
    },
    submit(code: string, token: string, answers: string) {
      return app.inject({
        method: "PUT",
        url: `/api/sessions/${code}/me/answers`,
        headers: { authorization: `Bearer ${token}` },
        payload: { answers },
      });
    },
    async joinAndSubmit(code: string, name: string, answers: string) {
      const p = await api.join(code, name);
      const r = await api.submit(code, p.token, answers);
      if (r.statusCode !== 200) throw new Error("submit failed " + r.body);
      return p;
    },
    async previewAndPublish(code: string) {
      const pr = await api.admin("POST", `/sessions/${code}/preview`);
      if (pr.statusCode !== 200) throw new Error("preview failed " + pr.body);
      const pub = await api.admin("POST", `/sessions/${code}/publish`, { runId: pr.json().runId });
      if (pub.statusCode !== 200) throw new Error("publish failed " + pub.body);
      return pr.json() as { runId: string; groups: string[][] };
    },
  };
  return api;
}

export type Api = Awaited<ReturnType<typeof setup>>;

export function errorCode(r: LightMyRequestResponse): string | undefined {
  try {
    return r.json().error?.code;
  } catch {
    return undefined;
  }
}

/** 서로 다른 답 문자열을 만든다 */
export function answersFor(i: number): string {
  const bits = (i * 2654435761) >>> 0;
  return Array.from({ length: 10 }, (_, k) => ((bits >> k) & 1 ? "A" : "B")).join("");
}
