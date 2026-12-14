import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import fastifyCookie from "@fastify/cookie";
import fastifyHelmet from "@fastify/helmet";
import fastifyRateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyError, type FastifyServerOptions } from "fastify";
import type { Server } from "socket.io";
import { hashToken } from "./auth/participant";
import type { Database } from "./db/client";
import type { Env } from "./env";
import { AppError } from "./errors";
import { createRealtime, type Notifier } from "./realtime";
import { adminRoutes } from "./routes/admin";
import { healthRoutes } from "./routes/health";
import { publicRoutes } from "./routes/public";
import { findSession, normalizeCode, type ServiceContext } from "./services/context";
import { resolveParticipantId } from "./services/participants";
import { createRevealScheduler } from "./services/revealTimer";

export interface BuildAppOptions {
  env: Env;
  database: Database;
  logger?: FastifyServerOptions["logger"];
}

function findWebDist(env: Env): string | null {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    env.WEB_DIST,
    resolve(here, "../../web/dist"), // apps/server/dist → apps/web/dist, apps/server/src → apps/web/dist
    resolve(process.cwd(), "apps/web/dist"),
    resolve(process.cwd(), "../web/dist"),
  ].filter((p): p is string => !!p);
  return candidates.find((p) => existsSync(resolve(p, "index.html"))) ?? null;
}

export async function buildApp({ env, database, logger }: BuildAppOptions) {
  const app = Fastify({
    logger: logger ?? { level: env.LOG_LEVEL },
    trustProxy: env.TRUST_PROXY,
    bodyLimit: 16 * 1024,
  });

  const https = !!env.PUBLIC_BASE_URL?.startsWith("https://");
  const secureCookies = env.NODE_ENV === "production" && https;

  await app.register(fastifyCookie, { secret: env.SESSION_SECRET });
  await app.register(fastifyHelmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:"],
        fontSrc: ["'self'", "data:"],
        connectSrc: ["'self'", "ws:", "wss:"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        upgradeInsecureRequests: https ? [] : null,
      },
    },
    hsts: https ? { maxAge: 15552000 } : false,
    crossOriginEmbedderPolicy: false,
  });
  // 강의실은 같은 공인 IP를 공유할 수 있어 넉넉하게 둔다.
  // 화면·글꼴 파일은 한 명이 수십 개씩 받으므로 세지 않는다(안 그러면 다 같이 들어올 때 막힌다)
  await app.register(fastifyRateLimit, {
    global: true,
    allowList: (req) => !req.url.startsWith("/api/"),
    max: 3000,
    timeWindow: "1 minute",
    errorResponseBuilder: () =>
      new AppError(429, "RATE_LIMITED", "요청이 너무 많아요. 잠시 뒤에 다시 해 주세요."),
  });

  app.setErrorHandler((err: FastifyError | AppError, req, reply) => {
    if (err instanceof AppError) {
      return reply.code(err.statusCode).send({ error: { code: err.code, message: err.message } });
    }
    if (
      err.validation ||
      err.code === "FST_ERR_CTP_INVALID_MEDIA_TYPE" ||
      err.code === "FST_ERR_CTP_EMPTY_JSON_BODY"
    ) {
      return reply
        .code(400)
        .send({ error: { code: "VALIDATION", message: "요청 형식이 올바르지 않아요." } });
    }
    if (err.statusCode && err.statusCode >= 400 && err.statusCode < 500) {
      return reply.code(err.statusCode).send({
        error: {
          code: err.statusCode === 429 ? "RATE_LIMITED" : "VALIDATION",
          message: err.message,
        },
      });
    }
    req.log.error({ err }, "unhandled error");
    return reply.code(500).send({
      error: { code: "INTERNAL", message: "서버에서 문제가 생겼어요. 잠시 뒤에 다시 해 주세요." },
    });
  });

  // 실시간 알림은 라우트보다 먼저 만든다(서비스가 notifier를 쓴다)
  const deferred: { notifier: Notifier | null; wake: (() => void) | null } = {
    notifier: null,
    wake: null,
  };
  const ctx: ServiceContext = {
    db: database.db,
    fakeParticipants: env.ENABLE_FAKE_PARTICIPANTS,
    notifier: {
      sessionState: (c, p) => deferred.notifier?.sessionState(c, p),
      me: (id, r) => deferred.notifier?.me(id, r),
      admin: (c, r) => deferred.notifier?.admin(c, r),
    },
    revealTimer: { seconds: env.REVEAL_TIMER_SECONDS, wake: () => deferred.wake?.() },
  };
  const { io, notifier } = createRealtime(app, {
    resolveParticipant: (code, token) => resolveParticipantId(database.db, code, hashToken(token)),
    sessionExists: async (code) => {
      try {
        await findSession(database.db, normalizeCode(code));
        return true;
      } catch {
        return false;
      }
    },
  });
  deferred.notifier = notifier;

  const scheduler = createRevealScheduler(ctx, app.log);
  deferred.wake = scheduler.wake;
  app.addHook("onReady", async () => scheduler.wake());
  app.addHook("onClose", () => scheduler.stop());

  await app.register(healthRoutes, { database });
  await app.register(publicRoutes, { prefix: "/api", ctx });
  await app.register(adminRoutes, { prefix: "/api/admin", ctx, env, secureCookies });

  const webDist = findWebDist(env);
  if (webDist) {
    await app.register(fastifyStatic, {
      root: webDist,
      wildcard: false,
      index: false,
      setHeaders: (reply, path) => {
        // 해시가 붙은 빌드 산출물은 오래 캐시하고, index.html 등은 매번 확인한다
        if (path.includes("/assets/"))
          reply.header("Cache-Control", "public, max-age=31536000, immutable");
        else reply.header("Cache-Control", "no-cache");
      },
    });
  } else {
    app.log.warn("웹 빌드(apps/web/dist)를 찾지 못했어요. API만 제공해요.");
  }

  app.setNotFoundHandler((req, reply) => {
    const url = req.url.split("?")[0] ?? "";
    if (
      (req.method === "GET" || req.method === "HEAD") &&
      webDist &&
      !url.startsWith("/api/") &&
      !url.startsWith("/socket.io")
    ) {
      // SPA 라우트
      reply.header("Cache-Control", "no-cache");
      return reply.sendFile("index.html");
    }
    return reply.code(404).send({ error: { code: "NOT_FOUND", message: "찾을 수 없어요." } });
  });

  return { app, io: io as Server, ctx };
}
