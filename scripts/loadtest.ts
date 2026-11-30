/**
 * 동시 접속 시뮬레이션: N명이 10초 안에 참여·제출하고 소켓을 연결한다.
 *   pnpm loadtest --base http://localhost:3000 --password <관리자 비밀번호> --n 60
 * 기준: API p95 < 300ms, 오류 0
 */
import { parseArgs } from "node:util";
import { io, type Socket } from "socket.io-client";

const { values } = parseArgs({
  options: {
    base: { type: "string", default: "http://localhost:3000" },
    password: { type: "string" },
    n: { type: "string", default: "60" },
    window: { type: "string", default: "10000" },
  },
});
const base = values.base!.replace(/\/+$/, "");
const N = Number(values.n);
const WINDOW = Number(values.window);
const password = values.password ?? process.env.ADMIN_PASSWORD;
if (!password) {
  console.error("--password 또는 ADMIN_PASSWORD가 필요해요.");
  process.exit(1);
}

const latencies: Record<string, number[]> = {};
let errors = 0;

async function timed<T>(label: string, fn: () => Promise<Response>): Promise<T> {
  const t0 = performance.now();
  const res = await fn();
  (latencies[label] ??= []).push(performance.now() - t0);
  if (!res.ok) {
    errors++;
    throw new Error(`${label} ${res.status} ${await res.text()}`);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

const p = (arr: number[], q: number) => {
  const s = arr.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? 0;
};

async function main() {
  const login = await fetch(`${base}/api/admin/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password }),
  });
  if (!login.ok) throw new Error("관리자 로그인 실패");
  const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0]!;
  const created = await fetch(`${base}/api/admin/sessions`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ title: `부하 테스트 ${new Date().toISOString()}` }),
  });
  const { code } = (await created.json()) as { code: string };
  console.log(`세션 ${code}에 ${N}명 접속 시뮬레이션…`);

  const sockets: Socket[] = [];
  let revealed = 0;
  const one = async (i: number) => {
    await new Promise((r) => setTimeout(r, Math.random() * WINDOW));
    try {
      await timed("GET session", () => fetch(`${base}/api/sessions/${code}`));
      const me = await timed<{ token: string }>("POST join", () =>
        fetch(`${base}/api/sessions/${code}/participants`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: `부하${i}` }),
        }),
      );
      const auth = { authorization: `Bearer ${me.token}` };
      const s = io(base, { auth: { role: "participant", code, token: me.token } });
      sockets.push(s);
      s.on("me:changed", () => revealed++);
      await timed("GET me", () => fetch(`${base}/api/sessions/${code}/me`, { headers: auth }));
      const answers = Array.from({ length: 10 }, () => (Math.random() < 0.5 ? "A" : "B")).join("");
      await timed("PUT answers", () =>
        fetch(`${base}/api/sessions/${code}/me/answers`, {
          method: "PUT",
          headers: { ...auth, "content-type": "application/json" },
          body: JSON.stringify({ answers }),
        }),
      );
      await timed("GET me", () => fetch(`${base}/api/sessions/${code}/me`, { headers: auth }));
    } catch (e) {
      console.error(String(e));
    }
  };
  await Promise.all(Array.from({ length: N }, (_, i) => one(i)));

  const admin = async (path: string, body?: unknown) => {
    const res = await fetch(`${base}/api/admin/sessions/${code}${path}`, {
      method: "POST",
      headers: body ? { "content-type": "application/json", cookie } : { cookie },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`${path} ${res.status} ${await res.text()}`);
    return res;
  };
  const t0 = performance.now();
  const pr = (await (await admin("/preview")).json()) as { runId: string };
  const tPreview = performance.now() - t0;
  const t1 = performance.now();
  await admin("/publish", { runId: pr.runId });
  await new Promise((r) => setTimeout(r, 2000));
  const tPublish = performance.now() - t1;

  console.log("\n요청별 지연(ms)");
  const all: number[] = [];
  for (const [k, v] of Object.entries(latencies)) {
    all.push(...v);
    console.log(
      `  ${k.padEnd(12)} n=${String(v.length).padStart(3)}  p50=${p(v, 0.5).toFixed(0)}  p95=${p(v, 0.95).toFixed(0)}  max=${Math.max(...v).toFixed(0)}`,
    );
  }
  const p95 = p(all, 0.95);
  console.log(`\n전체 p95=${p95.toFixed(0)}ms, 오류 ${errors}건`);
  console.log(
    `preview ${tPreview.toFixed(0)}ms, 공개 후 2초 안에 짝 알림 받은 참여자 ${revealed}/${N} (publish+대기 ${tPublish.toFixed(0)}ms)`,
  );
  sockets.forEach((s) => s.disconnect());
  await fetch(`${base}/api/admin/sessions/${code}/reset`, { method: "POST", headers: { cookie } });
  const ok = p95 < 300 && errors === 0 && revealed === N;
  console.log(ok ? "\n✅ 기준 충족" : "\n❌ 기준 미달");
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
