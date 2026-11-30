import { createHash, timingSafeEqual } from "node:crypto";
import type {} from "@fastify/cookie"; // reply.setCookie 등 타입 확장
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { Errors } from "../errors";

export const ADMIN_COOKIE = "om_admin";
const TTL_MS = 12 * 60 * 60 * 1000;

const digest = (s: string) => createHash("sha256").update(s, "utf8").digest();

export function passwordMatches(input: string, expected: string): boolean {
  // 길이가 달라도 시간 차이가 나지 않도록 해시를 비교한다
  return timingSafeEqual(digest(input), digest(expected));
}

export function issueAdminCookie(reply: FastifyReply, secure: boolean): void {
  const expires = Date.now() + TTL_MS;
  reply.setCookie(ADMIN_COOKIE, `admin.${expires}`, {
    path: "/",
    httpOnly: true,
    secure,
    sameSite: "lax",
    signed: true,
    expires: new Date(expires),
  });
}

export function clearAdminCookie(reply: FastifyReply, secure: boolean): void {
  reply.clearCookie(ADMIN_COOKIE, { path: "/", httpOnly: true, secure, sameSite: "lax" });
}

/** 서명된 쿠키 값 → 유효하면 true */
export function verifyAdminCookieValue(app: FastifyInstance, raw: string | undefined): boolean {
  if (!raw) return false;
  const r = app.unsignCookie(raw);
  if (!r.valid || !r.value) return false;
  const m = /^admin\.(\d+)$/.exec(r.value);
  return !!m && Number(m[1]) > Date.now();
}

export function isAdminRequest(app: FastifyInstance, req: FastifyRequest): boolean {
  return verifyAdminCookieValue(app, req.cookies[ADMIN_COOKIE]);
}

export function requireAdmin(app: FastifyInstance) {
  return async (req: FastifyRequest) => {
    if (!isAdminRequest(app, req)) throw Errors.unauthorized();
  };
}

/** Socket.IO 핸드셰이크의 Cookie 헤더 검증 */
export function isAdminCookieHeader(app: FastifyInstance, header: string | undefined): boolean {
  if (!header) return false;
  const cookies = app.parseCookie(header);
  return verifyAdminCookieValue(app, cookies[ADMIN_COOKIE]);
}
