import {
  type MeResponse,
  type Partner,
  answersBodySchemaFor,
  getQuestionSet,
  hamming,
  joinBodySchema,
  typeKeyOf,
} from "@om/shared";
import { and, eq, ne } from "drizzle-orm";
import { newToken } from "../auth/participant";
import type { DB, Tx } from "../db/client";
import { type ParticipantRow, participants, type SessionRow } from "../db/schema";
import { Errors } from "../errors";
import {
  bumpSession,
  findSession,
  inTx,
  lockSession,
  normalizeCode,
  revealInMs,
  type ServiceContext,
  submittedCount,
} from "./context";

async function participantByToken(
  db: DB | Tx,
  session: SessionRow,
  tokenHash: string,
): Promise<ParticipantRow> {
  const [p] = await db
    .select()
    .from(participants)
    .where(and(eq(participants.tokenHash, tokenHash), eq(participants.sessionId, session.id)));
  if (!p) throw Errors.participantNotFound();
  return p;
}

export async function join(ctx: ServiceContext, code: string, body: unknown) {
  const input = joinBodySchema.safeParse(body);
  if (!input.success) throw Errors.validation(input.error.issues[0]?.message);
  return inTx(ctx, async (tx, emit) => {
    const session = await lockSession(tx, code);
    if (session.status === "closed") throw Errors.sessionClosed();
    const { token, hash } = newToken();
    const [row] = await tx
      .insert(participants)
      .values({
        sessionId: session.id,
        name: input.data.name,
        clue: input.data.clue,
        tokenHash: hash,
      })
      .returning({ id: participants.id });
    await bumpSession(tx, emit, ctx, session, "join");
    return { participantId: row!.id, token };
  });
}

export async function getMe(
  ctx: ServiceContext,
  code: string,
  tokenHash: string,
): Promise<MeResponse> {
  const session = await findSession(ctx.db, code);
  const me = await participantByToken(ctx.db, session, tokenHash);
  let match: MeResponse["match"] = null;
  if (session.status !== "collecting" && me.groupId) {
    const others = await ctx.db
      .select()
      .from(participants)
      .where(and(eq(participants.groupId, me.groupId), ne(participants.id, me.id)));
    if (others.length) {
      match = {
        partners: others
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
          .map((p): Partner => ({
            id: p.id,
            name: p.name,
            clue: p.clue,
            answers: p.answers,
            typeKey: p.typeKey,
            distance: p.answers && me.answers ? hamming(p.answers, me.answers) : null,
          })),
      };
    }
  }
  return {
    participant: {
      id: me.id,
      name: me.name,
      clue: me.clue,
      answers: me.answers,
      typeKey: me.typeKey,
      found: !!me.foundAt,
    },
    session: {
      status: session.status,
      version: session.version,
      participantCount: await submittedCount(ctx.db, session.id),
      revealInMs: revealInMs(session),
    },
    match,
  };
}

export async function submitAnswers(
  ctx: ServiceContext,
  code: string,
  tokenHash: string,
  body: unknown,
) {
  return inTx(ctx, async (tx, emit) => {
    const session = await lockSession(tx, code);
    const me = await participantByToken(tx, session, tokenHash);
    if (session.status === "closed") throw Errors.sessionClosed();
    if (me.groupId) throw Errors.alreadyMatched();
    const set = getQuestionSet(session.questionSetId);
    const parsed = answersBodySchemaFor(set).safeParse(body);
    if (!parsed.success) throw Errors.validation(parsed.error.issues[0]?.message);
    const typeKey = typeKeyOf(parsed.data.answers, set);
    const now = new Date();
    await tx
      .update(participants)
      .set({ answers: parsed.data.answers, typeKey, submittedAt: now, updatedAt: now })
      .where(eq(participants.id, me.id));
    await bumpSession(tx, emit, ctx, session, "submit");
    return { typeKey };
  });
}

export async function clearAnswers(ctx: ServiceContext, code: string, tokenHash: string) {
  return inTx(ctx, async (tx, emit) => {
    const session = await lockSession(tx, code);
    const me = await participantByToken(tx, session, tokenHash);
    if (session.status === "closed") throw Errors.sessionClosed();
    if (session.status === "revealed") throw Errors.sessionRevealed();
    await tx
      .update(participants)
      .set({ answers: null, typeKey: null, submittedAt: null, updatedAt: new Date() })
      .where(eq(participants.id, me.id));
    await bumpSession(tx, emit, ctx, session, "unsubmit");
  });
}

export async function markFound(ctx: ServiceContext, code: string, tokenHash: string) {
  return inTx(ctx, async (tx, emit) => {
    const session = await lockSession(tx, code);
    const me = await participantByToken(tx, session, tokenHash);
    if (session.status !== "revealed" || !me.groupId) throw Errors.notMatched();
    if (me.foundAt) return; // 멱등
    const now = new Date();
    await tx
      .update(participants)
      .set({ foundAt: now, updatedAt: now })
      .where(eq(participants.id, me.id));
    await bumpSession(tx, emit, ctx, session, "found");
  });
}

/** Socket.IO 인증용 */
export async function resolveParticipantId(
  db: DB,
  code: string,
  tokenHash: string,
): Promise<string | null> {
  const [row] = await db
    .select({ id: participants.id, code: participants.sessionId })
    .from(participants)
    .where(eq(participants.tokenHash, tokenHash));
  if (!row) return null;
  try {
    const session = await findSession(db, normalizeCode(code));
    return session.id === row.code ? row.id : null;
  } catch {
    return null;
  }
}
