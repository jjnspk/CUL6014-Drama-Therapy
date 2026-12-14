import { eq } from "drizzle-orm";
import type { AddressInfo } from "node:net";
import { io as ioc } from "socket.io-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/app";
import { sessions } from "../src/db/schema";
import { loadEnv } from "../src/env";
import { ADMIN_PASSWORD, type Api, answersFor, errorCode, setup } from "./helpers";

let api: Api;
beforeEach(async () => {
  api = await setup({ REVEAL_TIMER_SECONDS: "1" });
  await api.login();
});
afterEach(() => api.close());

const dash = async (code: string) => (await api.admin("GET", `/sessions/${code}`)).json();
const start = (code: string) => api.admin("POST", `/sessions/${code}/timer`);
const waitStatus = (code: string, status: string) =>
  vi.waitFor(async () => expect((await dash(code)).session.status).toBe(status), {
    timeout: 4000,
    interval: 50,
  });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("자동 공개 타이머", () => {
  it("기본값은 3분", () => {
    const env = loadEnv({
      NODE_ENV: "test",
      DB_DRIVER: "pglite",
      ADMIN_PASSWORD,
      SESSION_SECRET: "x".repeat(40),
    });
    expect(env.REVEAL_TIMER_SECONDS).toBe(180);
  });

  it("시간이 끝나면 관리자가 아무것도 안 해도 모두에게 짝이 공개된다", async () => {
    const code = await api.createSession();
    const ps = [];
    for (let i = 0; i < 5; i++) ps.push(await api.joinAndSubmit(code, "p" + i, answersFor(i + 1)));
    expect((await start(code)).statusCode).toBe(200);

    const before = (await api.me(code, ps[0]!.token)).json();
    expect(before.session.status).toBe("collecting");
    expect(before.session.revealInMs).toBeGreaterThan(0);
    expect(before.session.revealInMs).toBeLessThanOrEqual(1000);
    expect(before.match).toBeNull();

    await waitStatus(code, "revealed");
    for (const p of ps) {
      const me = (await api.me(code, p.token)).json();
      expect(me.match.partners.length).toBeGreaterThan(0);
      expect(me.session.revealInMs).toBeNull();
    }
    expect((await dash(code)).groups).toHaveLength(2);
  });

  it("미리보기 뒤에 들어온 사람도 함께 공개된다", async () => {
    const code = await api.createSession();
    for (let i = 0; i < 3; i++) await api.joinAndSubmit(code, "p" + i, answersFor(i + 1));
    await start(code);
    await api.admin("POST", `/sessions/${code}/preview`);
    const last = await api.joinAndSubmit(code, "막차", answersFor(9));
    await waitStatus(code, "revealed");
    expect((await api.me(code, last.token)).json().match).not.toBeNull();
    expect((await dash(code)).unmatchedCount).toBe(0);
  });

  it("참여자가 그대로면 관리자가 본 미리보기 조합을 공개한다", async () => {
    const code = await api.createSession();
    for (let i = 0; i < 6; i++) await api.joinAndSubmit(code, "p" + i, answersFor(i + 1));
    await start(code);
    const pr = (await api.admin("POST", `/sessions/${code}/preview`)).json();
    await waitStatus(code, "revealed");
    const norm = (g: string[][]) => g.map((x) => x.slice().sort().join()).sort();
    const shown = (await dash(code)).groups.map((g: { memberIds: string[] }) => g.memberIds);
    expect(norm(shown)).toEqual(norm(pr.groups));
  });

  it("취소하면 공개되지 않는다", async () => {
    const code = await api.createSession();
    for (let i = 0; i < 2; i++) await api.joinAndSubmit(code, "p" + i, answersFor(i + 1));
    await start(code);
    expect((await api.admin("DELETE", `/sessions/${code}/timer`)).statusCode).toBe(204);
    await sleep(1400);
    const d = await dash(code);
    expect(d.session.status).toBe("collecting");
    expect(d.session.revealInMs).toBeNull();
  });

  it("2명이 안 되면 공개하지 않고 타이머만 끝난다. 다시 시작할 수 있다", async () => {
    const code = await api.createSession();
    await api.joinAndSubmit(code, "혼자", answersFor(1));
    await start(code);
    await vi.waitFor(async () => expect((await dash(code)).session.revealInMs).toBeNull(), {
      timeout: 4000,
      interval: 50,
    });
    expect((await dash(code)).session.status).toBe("collecting");
    await api.joinAndSubmit(code, "둘째", answersFor(2));
    await start(code);
    await waitStatus(code, "revealed");
  });

  it("두 번 눌러도 시간이 늘지 않고, 직접 공개·초기화·종료하면 타이머가 사라진다", async () => {
    const slow = await setup({ REVEAL_TIMER_SECONDS: "600" });
    try {
      await slow.login();
      const code = await slow.createSession();
      const revealAt = async () =>
        (await slow.ctx.db.select().from(sessions).where(eq(sessions.code, code)))[0]!.revealAt;
      for (let i = 0; i < 2; i++) await slow.joinAndSubmit(code, "p" + i, answersFor(i + 1));
      await slow.admin("POST", `/sessions/${code}/timer`);
      const first = await revealAt();
      expect(first).not.toBeNull();
      await sleep(20);
      await slow.admin("POST", `/sessions/${code}/timer`);
      expect(await revealAt()).toEqual(first);

      await slow.previewAndPublish(code);
      expect(await revealAt()).toBeNull();
      expect(errorCode(await slow.admin("POST", `/sessions/${code}/timer`))).toBe("INVALID_STATE");

      await slow.admin("POST", `/sessions/${code}/reset`);
      await slow.admin("POST", `/sessions/${code}/timer`);
      await slow.admin("POST", `/sessions/${code}/reset`);
      expect(await revealAt()).toBeNull();

      await slow.admin("POST", `/sessions/${code}/timer`);
      await slow.admin("POST", `/sessions/${code}/close`);
      expect(await revealAt()).toBeNull();
    } finally {
      await slow.close();
    }
  });

  it("서버가 꺼진 사이 시간이 지났으면 다시 켜질 때 공개한다", async () => {
    const code = await api.createSession();
    for (let i = 0; i < 2; i++) await api.joinAndSubmit(code, "p" + i, answersFor(i + 1));
    await api.app.close();
    await api.database.db
      .update(sessions)
      .set({ revealAt: new Date(Date.now() - 60_000) })
      .where(eq(sessions.code, code));

    const env = loadEnv({
      NODE_ENV: "test",
      DB_DRIVER: "pglite",
      ADMIN_PASSWORD,
      SESSION_SECRET: "x".repeat(40),
      WEB_DIST: "/nonexistent",
    });
    const second = await buildApp({ env, database: api.database, logger: false });
    try {
      await second.app.ready();
      await vi.waitFor(async () => {
        const r = await second.app.inject({ method: "GET", url: `/api/sessions/${code}` });
        expect(r.json().status).toBe("revealed");
      });
    } finally {
      await second.app.close();
    }
  });

  it("타이머 시작과 자동 공개가 참여자에게 실시간으로 간다", async () => {
    const code = await api.createSession();
    const a = await api.joinAndSubmit(code, "가", answersFor(1));
    await api.joinAndSubmit(code, "나", answersFor(2));
    await api.app.listen({ port: 0, host: "127.0.0.1" });
    const port = (api.app.server.address() as AddressInfo).port;
    const s = ioc(`http://127.0.0.1:${port}`, {
      auth: { role: "participant", code, token: a.token },
      transports: ["websocket"],
    });
    const states: { status: string; revealInMs: number | null }[] = [];
    const reasons: string[] = [];
    s.on("session:state", (p) => states.push(p));
    s.on("me:changed", (p) => reasons.push(p.reason));
    try {
      await new Promise<void>((r) => s.on("connect", () => r()));
      await start(code);
      await vi.waitFor(() => expect(reasons).toEqual(["matched"]), { timeout: 4000 });
      expect(states[0]!.status).toBe("collecting");
      expect(states[0]!.revealInMs).toBeGreaterThan(0);
      expect(states.at(-1)).toMatchObject({ status: "revealed", revealInMs: null });
    } finally {
      s.disconnect();
    }
  });

  it("관리자만 시작·취소할 수 있다", async () => {
    const code = await api.createSession();
    for (const method of ["POST", "DELETE"] as const) {
      const r = await api.app.inject({ method, url: `/api/admin/sessions/${code}/timer` });
      expect(r.statusCode).toBe(401);
    }
  });
});

describe("요청 제한", () => {
  it("화면·글꼴 파일은 세지 않고 API는 센다", async () => {
    const page = await api.app.inject({ method: "GET", url: "/assets/font.woff2" });
    expect(page.headers["x-ratelimit-limit"]).toBeUndefined();
    const r = await api.app.inject({ method: "GET", url: "/api/sessions/0000" });
    expect(r.headers["x-ratelimit-limit"]).toBeDefined();
  });
});
