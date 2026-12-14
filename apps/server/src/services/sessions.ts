import { randomBytes, randomInt } from "node:crypto";
import {
  type AdminDashboard,
  type AdminSessionSummary,
  DEFAULT_QUESTION_SET_ID,
  createSessionBodySchema,
  fakeBodySchema,
  getQuestionSet,
  typeKeyOf,
} from "@om/shared";
import { and, asc, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { hashToken } from "../auth/participant";
import { pgErrorCode } from "../db/client";
import { matchGroups, matchRuns, participants, sessions } from "../db/schema";
import { Errors } from "../errors";
import {
  bumpSession,
  findSession,
  inTx,
  lockSession,
  participantSetHash,
  revealInMs,
  type ServiceContext,
} from "./context";
import { recomputeGroupScore } from "./matching";

/** 참여 번호: 1000~9999 (앞자리 0이 없어 말로 불러 주기 쉽다) */
export function generateCode(): string {
  return String(randomInt(1000, 10000));
}

export async function listSessions(ctx: ServiceContext): Promise<AdminSessionSummary[]> {
  const rows = await ctx.db
    .select({
      code: sessions.code,
      title: sessions.title,
      status: sessions.status,
      createdAt: sessions.createdAt,
      participantCount: sql<number>`(select count(*)::int from ${participants} where ${participants.sessionId} = ${sessions.id} and ${participants.answers} is not null)`,
    })
    .from(sessions)
    .orderBy(desc(sessions.createdAt))
    .limit(200);
  return rows.map((r) => ({
    ...r,
    participantCount: Number(r.participantCount),
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function createSession(ctx: ServiceContext, body: unknown) {
  const input = createSessionBodySchema.safeParse(body);
  if (!input.success) throw Errors.validation(input.error.issues[0]?.message);
  // 세션은 7일 뒤 자동 삭제되므로 9000개 번호가 모자랄 일은 없다. 겹치면 다시 뽑는다
  for (let attempt = 0; attempt < 50; attempt++) {
    const code = generateCode();
    try {
      const [row] = await ctx.db
        .insert(sessions)
        .values({ code, title: input.data.title, questionSetId: DEFAULT_QUESTION_SET_ID })
        .returning();
      return { code: row!.code, title: row!.title, status: row!.status };
    } catch (err) {
      if (pgErrorCode(err) !== "23505") throw err;
    }
  }
  throw new Error("참여 번호를 만들지 못했어요. 오래된 세션을 지워 주세요.");
}

export async function dashboard(
  ctx: ServiceContext,
  code: string,
  baseUrl: string,
): Promise<AdminDashboard> {
  const session = await findSession(ctx.db, code);
  const ps = await ctx.db
    .select()
    .from(participants)
    .where(eq(participants.sessionId, session.id))
    .orderBy(asc(participants.createdAt), asc(participants.id));
  const groups = await ctx.db
    .select({ id: matchGroups.id, score: matchGroups.score })
    .from(matchGroups)
    .where(eq(matchGroups.sessionId, session.id))
    .orderBy(desc(matchGroups.score), asc(matchGroups.createdAt));
  const [latest] = await ctx.db
    .select()
    .from(matchRuns)
    .where(and(eq(matchRuns.sessionId, session.id), eq(matchRuns.kind, "preview")))
    .orderBy(desc(matchRuns.createdAt))
    .limit(1);

  const submitted = ps.filter((p) => p.answers);
  const currentHash = participantSetHash(submitted.map((p) => p.id));
  const latestPreview =
    session.status === "collecting" && latest && !latest.publishedAt
      ? {
          runId: latest.id,
          groups: latest.groups,
          stats: latest.stats,
          stale: latest.participantSetHash !== currentHash,
        }
      : null;

  return {
    session: {
      code: session.code,
      title: session.title,
      status: session.status,
      siteUrl: baseUrl,
      joinUrl: `${baseUrl}/s/${session.code}`,
      questionSetId: session.questionSetId,
      version: session.version,
      revealInMs: revealInMs(session),
    },
    revealTimerSeconds: ctx.revealTimer.seconds,
    participants: ps.map((p) => ({
      id: p.id,
      name: p.name,
      clue: p.clue,
      answers: p.answers,
      typeKey: p.typeKey,
      groupId: p.groupId,
      found: !!p.foundAt,
      isFake: p.isFake,
      submittedAt: p.submittedAt?.toISOString() ?? null,
    })),
    groups: groups.map((g) => ({
      id: g.id,
      score: g.score,
      memberIds: ps.filter((p) => p.groupId === g.id).map((p) => p.id),
    })),
    latestPreview,
    unmatchedCount: session.status === "revealed" ? submitted.filter((p) => !p.groupId).length : 0,
    features: { fakeParticipants: ctx.fakeParticipants },
  };
}

export async function resetSession(ctx: ServiceContext, code: string) {
  return inTx(ctx, async (tx, emit) => {
    const session = await lockSession(tx, code);
    const removed = await tx
      .delete(participants)
      .where(eq(participants.sessionId, session.id))
      .returning({ id: participants.id });
    await tx.delete(matchGroups).where(eq(matchGroups.sessionId, session.id));
    await tx.delete(matchRuns).where(eq(matchRuns.sessionId, session.id));
    await bumpSession(tx, emit, ctx, session, "reset", {
      status: "collecting",
      revealAt: null,
      revealedAt: null,
      closedAt: null,
    });
    emit(() => removed.forEach((p) => ctx.notifier.me(p.id, "removed")));
  });
}

export async function closeSession(ctx: ServiceContext, code: string) {
  return inTx(ctx, async (tx, emit) => {
    const session = await lockSession(tx, code);
    if (session.status === "closed") return;
    await bumpSession(tx, emit, ctx, session, "close", {
      status: "closed",
      revealAt: null,
      closedAt: new Date(),
    });
  });
}

/** 자동 공개 타이머를 시작한다. 이미 돌고 있으면 그대로 둔다(두 번 눌러도 시간이 늘지 않는다). */
export async function startRevealTimer(ctx: ServiceContext, code: string) {
  return inTx(ctx, async (tx, emit) => {
    const session = await lockSession(tx, code);
    if (session.status !== "collecting")
      throw Errors.invalidState("이미 공개했거나 끝난 세션이에요.");
    if (session.revealAt) return;
    await bumpSession(tx, emit, ctx, session, "timer-start", {
      revealAt: new Date(Date.now() + ctx.revealTimer.seconds * 1000),
    });
    emit(() => ctx.revealTimer.wake());
  });
}

export async function cancelRevealTimer(ctx: ServiceContext, code: string) {
  return inTx(ctx, async (tx, emit) => {
    const session = await lockSession(tx, code);
    if (!session.revealAt) return;
    await bumpSession(tx, emit, ctx, session, "timer-cancel", { revealAt: null });
  });
}

export async function deleteParticipant(ctx: ServiceContext, code: string, participantId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(participantId)) throw Errors.notFound();
  return inTx(ctx, async (tx, emit) => {
    const session = await lockSession(tx, code);
    const [p] = await tx
      .delete(participants)
      .where(and(eq(participants.id, participantId), eq(participants.sessionId, session.id)))
      .returning();
    if (!p) throw Errors.notFound();
    emit(() => ctx.notifier.me(p.id, "removed"));
    if (p.groupId) {
      const rest = await tx.select().from(participants).where(eq(participants.groupId, p.groupId));
      if (rest.length < 2) {
        // 짝이 사라지면 남은 사람은 미매칭으로 돌아가 추가 매칭을 기다린다
        await tx.delete(matchGroups).where(eq(matchGroups.id, p.groupId));
        if (rest.length) {
          await tx
            .update(participants)
            .set({ foundAt: null })
            .where(
              inArray(
                participants.id,
                rest.map((r) => r.id),
              ),
            );
        }
        emit(() => rest.forEach((r) => ctx.notifier.me(r.id, "unmatched")));
      } else {
        await recomputeGroupScore(tx, p.groupId);
        emit(() => rest.forEach((r) => ctx.notifier.me(r.id, "matched")));
      }
    }
    await bumpSession(tx, emit, ctx, session, "participant-deleted");
  });
}

export async function addFakeParticipants(ctx: ServiceContext, code: string, body: unknown) {
  if (!ctx.fakeParticipants) throw Errors.featureDisabled();
  const input = fakeBodySchema.safeParse(body);
  if (!input.success) throw Errors.validation("1~60명까지 추가할 수 있어요.");
  return inTx(ctx, async (tx, emit) => {
    const session = await lockSession(tx, code);
    if (session.status === "closed") throw Errors.sessionClosed();
    const set = getQuestionSet(session.questionSetId);
    const [{ n } = { n: 0 }] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(participants)
      .where(and(eq(participants.sessionId, session.id), eq(participants.isFake, true)));
    const now = Date.now();
    const rows = Array.from({ length: input.data.count }, (_, i) => {
      const answers = Array.from({ length: set.questions.length }, () =>
        randomInt(2) ? "A" : "B",
      ).join("");
      return {
        sessionId: session.id,
        name: `가상 ${Number(n) + i + 1}`,
        clue: "리허설용",
        answers,
        typeKey: typeKeyOf(answers, set),
        tokenHash: hashToken(randomBytes(32).toString("base64url")),
        isFake: true,
        submittedAt: new Date(now + i),
        createdAt: new Date(now + i),
      };
    });
    await tx.insert(participants).values(rows);
    await bumpSession(tx, emit, ctx, session, "fake");
    return { added: rows.length };
  });
}

/** 오래된 세션 삭제(참여자·매칭은 CASCADE). 삭제한 세션 수를 돌려준다. */
export async function purgeSessions(
  ctx: Pick<ServiceContext, "db">,
  opts: { code?: string; olderThanDays?: number },
): Promise<number> {
  if (opts.code) {
    const r = await ctx.db
      .delete(sessions)
      .where(eq(sessions.code, opts.code.toUpperCase()))
      .returning({ id: sessions.id });
    return r.length;
  }
  const days = opts.olderThanDays ?? 7;
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const r = await ctx.db
    .delete(sessions)
    .where(lt(sessions.createdAt, cutoff))
    .returning({ id: sessions.id });
  return r.length;
}
