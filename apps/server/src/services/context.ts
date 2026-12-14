import { and, eq, isNotNull, sql } from "drizzle-orm";
import { createHash } from "node:crypto";
import type { SessionStateEvent } from "@om/shared";
import { type DB, type Tx, withDbRetry } from "../db/client";
import { participants, sessions, type SessionRow } from "../db/schema";
import { Errors } from "../errors";
import type { Notifier } from "../realtime";

export interface ServiceContext {
  db: DB;
  notifier: Notifier;
  fakeParticipants: boolean;
  revealTimer: {
    seconds: number;
    /** 예약이 바뀌었으니 다시 확인하라고 스케줄러를 깨운다 */
    wake(): void;
  };
}

/** 자동 공개까지 남은 시간(ms). 타이머가 없으면 null */
export function revealInMs(session: Pick<SessionRow, "revealAt">): number | null {
  return session.revealAt ? Math.max(0, session.revealAt.getTime() - Date.now()) : null;
}

export type Emit = (fn: () => void) => void;

/**
 * 트랜잭션을 실행하고, 커밋이 끝난 뒤에만 실시간 이벤트를 보낸다.
 * 연결 오류(콜드 스타트 등)는 재시도한다. 트랜잭션은 실패 시 롤백되므로 재시도해도 안전하다.
 */
export async function inTx<T>(
  ctx: ServiceContext,
  fn: (tx: Tx, emit: Emit) => Promise<T>,
): Promise<T> {
  return withDbRetry(async () => {
    const queued: (() => void)[] = [];
    const result = await ctx.db.transaction((tx) => fn(tx, (f) => queued.push(f)));
    for (const f of queued) {
      try {
        f();
      } catch {
        /* 실시간 알림 실패는 무시: 클라이언트는 재조회로 복구한다 */
      }
    }
    return result;
  });
}

export function normalizeCode(code: string): string {
  const c = String(code ?? "").toUpperCase();
  if (!/^[A-Z0-9]{4,8}$/.test(c)) throw Errors.sessionNotFound();
  return c;
}

/** 세션 행을 FOR UPDATE로 잠그고 가져온다 */
export async function lockSession(tx: Tx, code: string): Promise<SessionRow> {
  const [row] = await tx
    .select()
    .from(sessions)
    .where(eq(sessions.code, normalizeCode(code)))
    .for("update");
  if (!row) throw Errors.sessionNotFound();
  return row;
}

export async function findSession(db: DB | Tx, code: string): Promise<SessionRow> {
  const [row] = await db
    .select()
    .from(sessions)
    .where(eq(sessions.code, normalizeCode(code)));
  if (!row) throw Errors.sessionNotFound();
  return row;
}

export async function submittedCount(db: DB | Tx, sessionId: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(participants)
    .where(and(eq(participants.sessionId, sessionId), isNotNull(participants.answers)));
  return Number(r?.n ?? 0);
}

/**
 * 세션 version을 1 올리고 상태 변경 이벤트를 예약한다.
 * patch로 status 등 다른 컬럼도 함께 바꿀 수 있다.
 */
export async function bumpSession(
  tx: Tx,
  emit: Emit,
  ctx: ServiceContext,
  session: SessionRow,
  reason: string,
  patch: Partial<Pick<SessionRow, "status" | "revealAt" | "revealedAt" | "closedAt">> = {},
): Promise<SessionStateEvent> {
  const [row] = await tx
    .update(sessions)
    .set({ ...patch, version: sql`${sessions.version} + 1` })
    .where(eq(sessions.id, session.id))
    .returning({
      status: sessions.status,
      version: sessions.version,
      revealAt: sessions.revealAt,
    });
  const payload: SessionStateEvent = {
    status: row!.status,
    version: row!.version,
    participantCount: await submittedCount(tx, session.id),
    revealInMs: revealInMs(row!),
  };
  emit(() => {
    ctx.notifier.sessionState(session.code, payload);
    ctx.notifier.admin(session.code, reason);
  });
  return payload;
}

export function participantSetHash(ids: readonly string[]): string {
  return createHash("sha256").update(ids.slice().sort().join(","), "utf8").digest("hex");
}
