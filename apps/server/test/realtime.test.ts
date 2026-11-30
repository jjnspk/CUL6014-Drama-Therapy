import type { AddressInfo } from "node:net";
import { io as ioc, type Socket } from "socket.io-client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Api, answersFor, setup } from "./helpers";

let api: Api;
let base: string;
const sockets: Socket[] = [];

beforeEach(async () => {
  api = await setup();
  await api.login();
  await api.app.listen({ port: 0, host: "127.0.0.1" });
  base = `http://127.0.0.1:${(api.app.server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  sockets.splice(0).forEach((s) => s.disconnect());
  await api.close();
});

function connect(auth: object, headers?: Record<string, string>): Promise<Socket> {
  const s = ioc(base, {
    auth,
    transports: ["websocket"],
    extraHeaders: headers,
    reconnection: false,
  });
  sockets.push(s);
  return new Promise((resolve, reject) => {
    s.on("connect", () => resolve(s));
    s.on("connect_error", (e) => reject(e));
  });
}

function next<T>(s: Socket, event: string, timeout = 2000): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout waiting for ${event}`)), timeout);
    s.once(event, (p: T) => {
      clearTimeout(t);
      resolve(p);
    });
  });
}

describe("Socket.IO", () => {
  it("publish 후 참여자 소켓이 session:state와 me:changed를 받는다", async () => {
    const code = await api.createSession();
    const a = await api.joinAndSubmit(code, "가", answersFor(1));
    await api.joinAndSubmit(code, "나", answersFor(2));
    const sa = await connect({ role: "participant", code, token: a.token });
    const admin = await connect({ role: "admin", code }, { cookie: api.adminCookie });

    const pr = await api.admin("POST", `/sessions/${code}/preview`);
    // 미리보기는 관리자에게만
    await expect(next(admin, "admin:changed")).resolves.toMatchObject({ reason: "preview" });

    const state = next<{ status: string; version: number; participantCount: number }>(
      sa,
      "session:state",
    );
    const me = next<{ reason: string }>(sa, "me:changed");
    const t0 = Date.now();
    await api.admin("POST", `/sessions/${code}/publish`, { runId: pr.json().runId });
    expect(await state).toMatchObject({ status: "revealed", participantCount: 2 });
    expect(await me).toEqual({ reason: "matched" });
    expect(Date.now() - t0).toBeLessThan(2000);
    await expect(next(admin, "admin:changed")).resolves.toBeTruthy();
  });

  it("참여 시 session:state version이 올라간다", async () => {
    const code = await api.createSession();
    const a = await api.join(code, "가");
    const sa = await connect({ role: "participant", code, token: a.token });
    const p1 = next<{ version: number }>(sa, "session:state");
    await api.join(code, "나");
    const v1 = (await p1).version;
    const p2 = next<{ version: number; participantCount: number }>(sa, "session:state");
    await api.submit(code, a.token, answersFor(3));
    const s2 = await p2;
    expect(s2.version).toBeGreaterThan(v1);
    expect(s2.participantCount).toBe(1);
  });

  it("잘못된 인증은 거부된다", async () => {
    const code = await api.createSession();
    await expect(connect({ role: "participant", code, token: "A".repeat(43) })).rejects.toThrow(
      "UNAUTHORIZED",
    );
    await expect(connect({ role: "admin", code })).rejects.toThrow("UNAUTHORIZED");
    const other = await api.createSession();
    const a = await api.join(code, "가");
    await expect(connect({ role: "participant", code: other, token: a.token })).rejects.toThrow(
      "UNAUTHORIZED",
    );
  });

  it("reset 시 참여자에게 removed가 간다", async () => {
    const code = await api.createSession();
    const a = await api.join(code, "가");
    const sa = await connect({ role: "participant", code, token: a.token });
    const me = next<{ reason: string }>(sa, "me:changed");
    await api.admin("POST", `/sessions/${code}/reset`);
    expect(await me).toEqual({ reason: "removed" });
  });
});
