import { and, asc, eq, isNotNull } from "drizzle-orm";
import type { FastifyBaseLogger } from "fastify";
import { sessions } from "../db/schema";
import type { ServiceContext } from "./context";
import { autoReveal } from "./matching";

/** 예약이 없어도 이 간격으로 DB를 확인한다(배포 중 다른 서버가 받은 예약도 놓치지 않게) */
const POLL_MS = 15_000;
const RETRY_MS = 2_000;

/**
 * 자동 공개 스케줄러. 마감 시각은 DB(sessions.reveal_at)가 갖고 있고, 여기서는 제때 깨어나 확인만 한다.
 * 그래서 서버가 다시 시작돼도 남은 타이머가 이어진다.
 */
export function createRevealScheduler(ctx: ServiceContext, log: FastifyBaseLogger) {
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> | null = null;
  let again = false;
  let stopped = false;

  /** 끝난 타이머를 처리하고, 다음에 확인할 때까지의 시간(ms)을 돌려준다 */
  async function sweep(): Promise<number> {
    const pending = await ctx.db
      .select({ code: sessions.code, revealAt: sessions.revealAt })
      .from(sessions)
      .where(and(eq(sessions.status, "collecting"), isNotNull(sessions.revealAt)))
      .orderBy(asc(sessions.revealAt));
    let wait = POLL_MS;
    for (const s of pending) {
      const left = s.revealAt!.getTime() - Date.now();
      if (left > 0) {
        wait = Math.min(wait, left);
        continue;
      }
      try {
        await autoReveal(ctx, s.code);
      } catch (err) {
        log.error({ err, code: s.code }, "자동 공개 실패, 다시 시도해요");
        wait = Math.min(wait, RETRY_MS);
      }
    }
    return wait;
  }

  async function run() {
    let wait = RETRY_MS;
    try {
      do {
        again = false;
        wait = await sweep();
      } while (again && !stopped);
    } catch (err) {
      log.error({ err }, "자동 공개 타이머를 확인하지 못했어요");
    }
    running = null;
    if (stopped) return;
    timer = setTimeout(wake, again ? 0 : wait);
    timer.unref();
  }

  function wake() {
    if (stopped) return;
    again = true;
    if (running) return;
    clearTimeout(timer);
    running = run();
  }

  return {
    wake,
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await running;
    },
  };
}
