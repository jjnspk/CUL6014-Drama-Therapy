import { createHash, randomBytes } from "node:crypto";
import type { FastifyRequest } from "fastify";
import { Errors } from "../errors";

export function newToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

const TOKEN_RE = /^[A-Za-z0-9_-]{20,100}$/;

export function isTokenShaped(token: unknown): token is string {
  return typeof token === "string" && TOKEN_RE.test(token);
}

/** Authorization: Bearer <token> → 토큰 해시 */
export function bearerTokenHash(req: FastifyRequest): string {
  const h = req.headers.authorization;
  const m = h ? /^Bearer\s+(.+)$/i.exec(h) : null;
  const token = m?.[1]?.trim();
  if (!isTokenShaped(token)) throw Errors.participantNotFound();
  return hashToken(token);
}
