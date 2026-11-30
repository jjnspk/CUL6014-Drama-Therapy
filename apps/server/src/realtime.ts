import type { MeChangedReason, SessionStateEvent } from "@om/shared";
import type { FastifyInstance } from "fastify";
import { Server } from "socket.io";
import { isAdminCookieHeader } from "./auth/admin";
import { isTokenShaped } from "./auth/participant";

export interface Notifier {
  sessionState(code: string, payload: SessionStateEvent): void;
  me(participantId: string, reason: MeChangedReason): void;
  admin(code: string, reason: string): void;
}

export interface RealtimeDeps {
  /** 토큰이 해당 세션의 참여자면 participantId, 아니면 null */
  resolveParticipant(code: string, token: string): Promise<string | null>;
  sessionExists(code: string): Promise<boolean>;
}

const ADMIN_DEBOUNCE_MS = 300;

export function createRealtime(
  app: FastifyInstance,
  deps: RealtimeDeps,
): { io: Server; notifier: Notifier } {
  const io = new Server(app.server, {
    path: "/socket.io",
    serveClient: false,
    pingInterval: 20_000,
    pingTimeout: 20_000,
  });

  io.use(async (socket, next) => {
    try {
      const auth = (socket.handshake.auth ?? {}) as {
        role?: unknown;
        code?: unknown;
        token?: unknown;
      };
      const code = typeof auth.code === "string" ? auth.code.toUpperCase() : "";
      if (!/^[A-Z0-9]{4,8}$/.test(code)) return next(new Error("UNAUTHORIZED"));
      if (auth.role === "participant") {
        if (!isTokenShaped(auth.token)) return next(new Error("UNAUTHORIZED"));
        const pid = await deps.resolveParticipant(code, auth.token);
        if (!pid) return next(new Error("UNAUTHORIZED"));
        socket.data = { role: "participant", code, participantId: pid };
        await socket.join([`s:${code}`, `p:${pid}`]);
        return next();
      }
      if (auth.role === "admin") {
        if (!isAdminCookieHeader(app, socket.handshake.headers.cookie))
          return next(new Error("UNAUTHORIZED"));
        if (!(await deps.sessionExists(code))) return next(new Error("UNAUTHORIZED"));
        socket.data = { role: "admin", code };
        await socket.join([`s:${code}`, `a:${code}`]);
        return next();
      }
      return next(new Error("UNAUTHORIZED"));
    } catch (err) {
      app.log.error({ err }, "socket auth failed");
      return next(new Error("UNAUTHORIZED"));
    }
  });

  const adminTimers = new Map<string, NodeJS.Timeout>();
  const adminReasons = new Map<string, string>();
  const notifier: Notifier = {
    sessionState(code, payload) {
      io.to(`s:${code}`).emit("session:state", payload);
    },
    me(participantId, reason) {
      io.to(`p:${participantId}`).emit("me:changed", { reason });
    },
    admin(code, reason) {
      // 관리자 화면 갱신이 몰리지 않도록 300ms 단위로 묶고, 마지막 이유를 보낸다
      adminReasons.set(code, reason);
      if (adminTimers.has(code)) return;
      adminTimers.set(
        code,
        setTimeout(() => {
          adminTimers.delete(code);
          const last = adminReasons.get(code) ?? reason;
          adminReasons.delete(code);
          io.to(`a:${code}`).emit("admin:changed", { reason: last });
        }, ADMIN_DEBOUNCE_MS),
      );
    },
  };

  app.addHook("preClose", async () => {
    for (const t of adminTimers.values()) clearTimeout(t);
    adminTimers.clear();
    io.disconnectSockets(true);
    io.engine.close();
  });

  return { io, notifier };
}
