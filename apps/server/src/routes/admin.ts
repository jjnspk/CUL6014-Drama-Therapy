import { loginBodySchema, publishBodySchema } from "@om/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  clearAdminCookie,
  isAdminRequest,
  issueAdminCookie,
  passwordMatches,
  requireAdmin,
} from "../auth/admin";
import type { Env } from "../env";
import { Errors } from "../errors";
import type { ServiceContext } from "../services/context";
import * as M from "../services/matching";
import * as S from "../services/sessions";

type CodeParams = { Params: { code: string } };

export async function adminRoutes(
  app: FastifyInstance,
  opts: { ctx: ServiceContext; env: Env; secureCookies: boolean },
) {
  const { ctx, env, secureCookies } = opts;

  const baseUrl = (req: FastifyRequest) => env.PUBLIC_BASE_URL ?? `${req.protocol}://${req.host}`;

  app.post(
    "/login",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const body = loginBodySchema.safeParse(req.body);
      if (!body.success || !passwordMatches(body.data.password, env.ADMIN_PASSWORD))
        throw Errors.invalidPassword();
      issueAdminCookie(reply, secureCookies);
      return { ok: true };
    },
  );

  app.post("/logout", async (_req, reply) => {
    clearAdminCookie(reply, secureCookies);
    return { ok: true };
  });

  app.get("/me", async (req) => ({ authenticated: isAdminRequest(app, req) }));

  // 여기부터는 로그인 필요
  await app.register(async (secured) => {
    secured.addHook("onRequest", requireAdmin(app));

    secured.get("/sessions", async () => S.listSessions(ctx));
    secured.post("/sessions", async (req, reply) =>
      reply.code(201).send(await S.createSession(ctx, req.body)),
    );
    secured.get<CodeParams>("/sessions/:code", async (req) =>
      S.dashboard(ctx, req.params.code, baseUrl(req)),
    );
    secured.post<CodeParams>("/sessions/:code/preview", async (req) =>
      M.preview(ctx, req.params.code),
    );
    secured.post<CodeParams>("/sessions/:code/publish", async (req) => {
      const body = publishBodySchema.safeParse(req.body);
      if (!body.success) throw Errors.validation("runId가 필요해요.");
      return M.publish(ctx, req.params.code, body.data.runId);
    });
    secured.post<CodeParams>("/sessions/:code/timer", async (req) => {
      await S.startRevealTimer(ctx, req.params.code);
      return { ok: true };
    });
    secured.delete<CodeParams>("/sessions/:code/timer", async (req, reply) => {
      await S.cancelRevealTimer(ctx, req.params.code);
      return reply.code(204).send();
    });
    secured.post<CodeParams>("/sessions/:code/unpublish", async (req) => {
      await M.unpublish(ctx, req.params.code);
      return { ok: true };
    });
    secured.post<CodeParams>("/sessions/:code/late-match", async (req) =>
      M.lateMatch(ctx, req.params.code),
    );
    secured.post<CodeParams>("/sessions/:code/reset", async (req) => {
      await S.resetSession(ctx, req.params.code);
      return { ok: true };
    });
    secured.post<CodeParams>("/sessions/:code/close", async (req) => {
      await S.closeSession(ctx, req.params.code);
      return { ok: true };
    });
    secured.delete<{ Params: { code: string; id: string } }>(
      "/sessions/:code/participants/:id",
      async (req, reply) => {
        await S.deleteParticipant(ctx, req.params.code, req.params.id);
        return reply.code(204).send();
      },
    );
    secured.post<CodeParams>("/sessions/:code/fake", async (req) =>
      S.addFakeParticipants(ctx, req.params.code, req.body),
    );
  });
}
