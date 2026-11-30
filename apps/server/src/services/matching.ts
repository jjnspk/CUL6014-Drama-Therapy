import {
  ALGORITHM_VERSION,
  type Answers,
  type LateMatchResponse,
  type PreviewResponse,
  attachBest,
  groupScore,
  randomSeed,
  solve,
  statsOf,
} from "@om/shared";
import { and, asc, desc, eq, inArray, isNotNull } from "drizzle-orm";
import type { Tx } from "../db/client";
import { matchGroups, matchRuns, participants, type SessionRow } from "../db/schema";
import { Errors } from "../errors";
import { bumpSession, inTx, lockSession, participantSetHash, type ServiceContext } from "./context";

/** 답을 제출한 참여자(제출 순서대로 정렬해 같은 seed면 같은 결과가 나오게 한다) */
async function submittedParticipants(tx: Tx, session: SessionRow) {
  return tx
    .select({ id: participants.id, answers: participants.answers, groupId: participants.groupId })
    .from(participants)
    .where(and(eq(participants.sessionId, session.id), isNotNull(participants.answers)))
    .orderBy(asc(participants.submittedAt), asc(participants.id));
}

function answersOf(rows: { id: string; answers: string | null }[]): Answers {
  return Object.fromEntries(rows.map((r) => [r.id, r.answers ?? ""]));
}

/** 그룹 행을 만들고 참여자에 group_id를 단다 */
async function insertGroups(
  tx: Tx,
  session: SessionRow,
  runId: string,
  groups: string[][],
  answers: Answers,
) {
  for (const g of groups) {
    const [row] = await tx
      .insert(matchGroups)
      .values({ sessionId: session.id, runId, score: groupScore(g, answers) })
      .returning({ id: matchGroups.id });
    await tx
      .update(participants)
      .set({ groupId: row!.id, foundAt: null, updatedAt: new Date() })
      .where(and(eq(participants.sessionId, session.id), inArray(participants.id, g)));
  }
}

export async function recomputeGroupScore(tx: Tx, groupId: string) {
  const members = await tx
    .select({ id: participants.id, answers: participants.answers })
    .from(participants)
    .where(eq(participants.groupId, groupId));
  const score = groupScore(
    members.map((m) => m.id),
    answersOf(members),
  );
  await tx.update(matchGroups).set({ score }).where(eq(matchGroups.id, groupId));
}

export async function preview(ctx: ServiceContext, code: string): Promise<PreviewResponse> {
  return inTx(ctx, async (tx, emit) => {
    const session = await lockSession(tx, code);
    if (session.status === "closed") throw Errors.sessionClosed();
    if (session.status !== "collecting") throw Errors.invalidState("이미 매칭을 공개했어요.");
    const ps = await submittedParticipants(tx, session);
    if (ps.length < 2) throw Errors.notEnough();
    const ids = ps.map((p) => p.id);
    const seed = randomSeed();
    const result = solve(ids, answersOf(ps), { seed });
    const [run] = await tx
      .insert(matchRuns)
      .values({
        sessionId: session.id,
        kind: "preview",
        participantSetHash: participantSetHash(ids),
        groups: result.groups,
        stats: result.stats,
        algorithmVersion: ALGORITHM_VERSION,
        seed,
      })
      .returning({ id: matchRuns.id });
    // 미리보기는 관리자에게만 알린다(참여자 화면은 바뀌지 않는다)
    emit(() => ctx.notifier.admin(session.code, "preview"));
    return { runId: run!.id, groups: result.groups, stats: result.stats };
  });
}

export async function publish(ctx: ServiceContext, code: string, runId: string) {
  return inTx(ctx, async (tx, emit) => {
    const session = await lockSession(tx, code);
    if (session.status !== "collecting")
      throw Errors.invalidState("이미 공개했거나 끝난 세션이에요.");
    const [latest] = await tx
      .select()
      .from(matchRuns)
      .where(and(eq(matchRuns.sessionId, session.id), eq(matchRuns.kind, "preview")))
      .orderBy(desc(matchRuns.createdAt))
      .limit(1);
    if (!latest || latest.id !== runId || latest.publishedAt) throw Errors.stalePreview();
    const ps = await submittedParticipants(tx, session);
    if (participantSetHash(ps.map((p) => p.id)) !== latest.participantSetHash)
      throw Errors.participantsChanged();

    const now = new Date();
    await insertGroups(tx, session, latest.id, latest.groups, answersOf(ps));
    await tx.update(matchRuns).set({ publishedAt: now }).where(eq(matchRuns.id, latest.id));
    const state = await bumpSession(tx, emit, ctx, session, "publish", {
      status: "revealed",
      revealedAt: now,
    });
    const matched = latest.groups.flat();
    emit(() => matched.forEach((id) => ctx.notifier.me(id, "matched")));
    return { status: state.status };
  });
}

export async function unpublish(ctx: ServiceContext, code: string) {
  return inTx(ctx, async (tx, emit) => {
    const session = await lockSession(tx, code);
    if (session.status !== "revealed") throw Errors.invalidState("공개된 매칭이 없어요.");
    const matched = await tx
      .select({ id: participants.id })
      .from(participants)
      .where(and(eq(participants.sessionId, session.id), isNotNull(participants.groupId)));
    await tx.delete(matchGroups).where(eq(matchGroups.sessionId, session.id));
    await tx
      .update(participants)
      .set({ foundAt: null, groupId: null, updatedAt: new Date() })
      .where(eq(participants.sessionId, session.id));
    await bumpSession(tx, emit, ctx, session, "unpublish", {
      status: "collecting",
      revealedAt: null,
    });
    emit(() => matched.forEach((p) => ctx.notifier.me(p.id, "unmatched")));
  });
}

export async function lateMatch(ctx: ServiceContext, code: string): Promise<LateMatchResponse> {
  return inTx(ctx, async (tx, emit) => {
    const session = await lockSession(tx, code);
    if (session.status !== "revealed")
      throw Errors.invalidState("매칭을 공개한 뒤에만 추가 매칭할 수 있어요.");
    const ps = await submittedParticipants(tx, session);
    const unmatched = ps.filter((p) => !p.groupId);
    if (unmatched.length === 0) return { addedGroups: 0, attached: false };

    const answers = answersOf(ps);
    const notify: string[] = [];

    if (unmatched.length === 1) {
      const x = unmatched[0]!.id;
      const groupIds = await tx
        .select({ id: matchGroups.id })
        .from(matchGroups)
        .where(eq(matchGroups.sessionId, session.id))
        .orderBy(asc(matchGroups.createdAt));
      const groups = groupIds.map((g) => ps.filter((p) => p.groupId === g.id).map((p) => p.id));
      const gi = attachBest(x, groups, answers);
      if (gi < 0) return { addedGroups: 0, attached: false };
      const target = groupIds[gi]!.id;
      await tx
        .update(participants)
        .set({ groupId: target, foundAt: null, updatedAt: new Date() })
        .where(eq(participants.id, x));
      await recomputeGroupScore(tx, target);
      notify.push(x, ...groups[gi]!);
      await bumpSession(tx, emit, ctx, session, "late-match");
      emit(() => notify.forEach((id) => ctx.notifier.me(id, "matched")));
      return { addedGroups: 0, attached: true };
    }

    const ids = unmatched.map((p) => p.id);
    const seed = randomSeed();
    const result = solve(ids, answers, { seed });
    const [run] = await tx
      .insert(matchRuns)
      .values({
        sessionId: session.id,
        kind: "late",
        participantSetHash: participantSetHash(ids),
        groups: result.groups,
        stats: statsOf(result.groups, answers),
        algorithmVersion: ALGORITHM_VERSION,
        seed,
        publishedAt: new Date(),
      })
      .returning({ id: matchRuns.id });
    await insertGroups(tx, session, run!.id, result.groups, answers);
    await bumpSession(tx, emit, ctx, session, "late-match");
    emit(() => ids.forEach((id) => ctx.notifier.me(id, "matched")));
    return { addedGroups: result.groups.length, attached: false };
  });
}
