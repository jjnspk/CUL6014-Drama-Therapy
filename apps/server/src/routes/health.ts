import type { FastifyInstance } from "fastify";
import type { Database } from "../db/client";

export async function healthRoutes(app: FastifyInstance, opts: { database: Database }) {
  app.get("/healthz", { config: { rateLimit: false } }, async (_req, reply) => {
    try {
      await opts.database.ping();
      return { ok: true };
    } catch (err) {
      app.log.error({ err }, "health check failed");
      return reply.code(503).send({ ok: false });
    }
  });
}
