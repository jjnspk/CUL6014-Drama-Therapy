import { getQuestionSet, type PublicSession } from "@om/shared";
import type { FastifyInstance } from "fastify";
import { bearerTokenHash } from "../auth/participant";
import { findSession, type ServiceContext, submittedCount } from "../services/context";
import * as P from "../services/participants";

type CodeParams = { Params: { code: string } };

export async function publicRoutes(app: FastifyInstance, opts: { ctx: ServiceContext }) {
  const { ctx } = opts;

  app.get<CodeParams>("/sessions/:code", async (req): Promise<PublicSession> => {
    const s = await findSession(ctx.db, req.params.code);
    return {
      code: s.code,
      title: s.title,
      status: s.status,
      version: s.version,
      questionSet: getQuestionSet(s.questionSetId),
      participantCount: await submittedCount(ctx.db, s.id),
    };
  });

  app.post<CodeParams>(
    "/sessions/:code/participants",
    { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const r = await P.join(ctx, req.params.code, req.body);
      return reply.code(201).send(r);
    },
  );

  app.get<CodeParams>("/sessions/:code/me", async (req) =>
    P.getMe(ctx, req.params.code, bearerTokenHash(req)),
  );

  app.put<CodeParams>("/sessions/:code/me/answers", async (req) =>
    P.submitAnswers(ctx, req.params.code, bearerTokenHash(req), req.body),
  );

  app.delete<CodeParams>("/sessions/:code/me/answers", async (req, reply) => {
    await P.clearAnswers(ctx, req.params.code, bearerTokenHash(req));
    return reply.code(204).send();
  });

  app.post<CodeParams>("/sessions/:code/me/found", async (req, reply) => {
    await P.markFound(ctx, req.params.code, bearerTokenHash(req));
    return reply.code(204).send();
  });
}
