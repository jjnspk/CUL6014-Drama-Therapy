/**
 * 정반대 짝 매칭 (순수 함수).
 *
 * - 두 사람의 차이 d(a,b) = 답 문자열의 해밍 거리.
 * - 그룹 점수 = 그룹 안 모든 쌍의 d 중 최솟값.
 * - 목표(leximin): 그룹 점수를 오름차순 정렬한 벡터를 사전순으로 최대화한다.
 * - 인원이 홀수면 3인조 1개를 허용한다.
 */

export type Answers = Record<string, string>;
export interface SolveOptions {
  seed?: number;
  restarts?: number;
}
export interface MatchStats {
  avg: number;
  min: number;
  count: number;
}
export interface SolveResult {
  groups: string[][];
  stats: MatchStats;
}

export const ALGORITHM_VERSION = "leximin-2opt-v1";
const DEFAULT_RESTARTS = 300;

type Matrix = number[][];
type Rng = () => number;

export function hamming(a: string, b: string): number {
  const n = Math.max(a.length, b.length);
  let d = 0;
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) d++;
  return d;
}

/** mulberry32 — 같은 seed면 같은 수열 */
export function mulberry32(seed: number): Rng {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomSeed(): number {
  return Math.floor(Math.random() * 0x7fffffff);
}

/** 오름차순 정렬된 두 벡터를 사전순 비교. >0이면 v1이 더 좋다. */
export function compareLeximin(v1: readonly number[], v2: readonly number[]): number {
  const n = Math.min(v1.length, v2.length);
  for (let i = 0; i < n; i++) {
    const a = v1[i]!;
    const b = v2[i]!;
    if (a !== b) return a - b;
  }
  return 0;
}

function sorted2(x: number, y: number): [number, number] {
  return x <= y ? [x, y] : [y, x];
}

function cmp2(a: [number, number], b: [number, number]): number {
  return a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1];
}

function score(g: readonly number[], D: Matrix): number {
  let m = Infinity;
  for (let i = 0; i < g.length; i++)
    for (let j = i + 1; j < g.length; j++) m = Math.min(m, D[g[i]!]![g[j]!]!);
  return m === Infinity ? 0 : m;
}

function vector(groups: readonly (readonly number[])[], D: Matrix): number[] {
  return groups.map((g) => score(g, D)).sort((x, y) => x - y);
}

function shuffle<T>(arr: T[], rnd: Rng): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [arr[i], arr[j]] = [arr[j]!, arr[i]!];
  }
  return arr;
}

/** 2-swap 국소 탐색. 각 교체가 두 그룹의 (최솟값, 합)을 사전순으로 올리므로 반드시 끝난다. */
function improve(pairs: number[][], D: Matrix): void {
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < pairs.length; i++) {
      for (let j = i + 1; j < pairs.length; j++) {
        const [a, b] = pairs[i] as [number, number];
        const [c, d] = pairs[j] as [number, number];
        const old = sorted2(D[a]![b]!, D[c]![d]!);
        const o1 = sorted2(D[a]![c]!, D[b]![d]!);
        const o2 = sorted2(D[a]![d]!, D[b]![c]!);
        // 두 후보 중 old보다 사전순으로 큰 것 중 최선
        let pick = 0;
        if (cmp2(o1, old) > 0) pick = 1;
        if (cmp2(o2, pick === 1 ? o1 : old) > 0) pick = 2;
        if (pick === 1) {
          pairs[i] = [a, c];
          pairs[j] = [b, d];
          changed = true;
        } else if (pick === 2) {
          pairs[i] = [a, d];
          pairs[j] = [b, c];
          changed = true;
        }
      }
    }
  }
}

function solveEven(ids: readonly number[], D: Matrix, restarts: number, rnd: Rng): number[][] {
  let best: number[][] | null = null;
  let bestV: number[] = [];
  for (let r = 0; r < restarts; r++) {
    const rem = shuffle(ids.slice(), rnd);
    const pairs: number[][] = [];
    while (rem.length) {
      const a = rem.pop()!;
      let bi = 0;
      let bd = -1;
      for (let k = 0; k < rem.length; k++) {
        const d = D[a]![rem[k]!]!;
        if (d > bd) {
          bd = d;
          bi = k;
        }
      }
      pairs.push([a, rem.splice(bi, 1)[0]!]);
    }
    improve(pairs, D);
    const v = vector(pairs, D);
    if (!best || compareLeximin(v, bestV) > 0) {
      best = pairs.map((p) => p.slice());
      bestV = v;
    }
  }
  return best ?? [];
}

/** min(D[x][p0], D[x][p1], D[p0][p1]) 최대, 동점이면 D[x][p0]+D[x][p1] 최대인 2인 그룹 index */
function attachBestIdx(x: number, groups: readonly (readonly number[])[], D: Matrix): number {
  let bi = -1;
  let bs = -1;
  let bsum = -1;
  groups.forEach((g, i) => {
    if (g.length !== 2) return;
    const [p0, p1] = g as [number, number];
    const s = Math.min(D[x]![p0]!, D[x]![p1]!, D[p0]![p1]!);
    const sum = D[x]![p0]! + D[x]![p1]!;
    if (s > bs || (s === bs && sum > bsum)) {
      bs = s;
      bsum = sum;
      bi = i;
    }
  });
  if (bi >= 0) return bi;
  // 2인 그룹이 없으면(예: 3인조 하나뿐) 아무 그룹 중 최선
  groups.forEach((g, i) => {
    const s = Math.min(...g.map((y) => D[x]![y]!));
    const sum = g.reduce((acc, y) => acc + D[x]![y]!, 0);
    if (s > bs || (s === bs && sum > bsum)) {
      bs = s;
      bsum = sum;
      bi = i;
    }
  });
  return bi;
}

/** 3인조 멤버와 2인 그룹 멤버를 맞바꾸는 국소 탐색 + 2인 그룹끼리 improve */
function improveTrio(groups: number[][], D: Matrix): void {
  let changed = true;
  while (changed) {
    changed = false;
    const ti = groups.findIndex((g) => g.length === 3);
    if (ti < 0) return;
    for (let pi = 0; pi < groups.length; pi++) {
      if (pi === ti || groups[pi]!.length !== 2) continue;
      const t = groups[ti]!;
      const p = groups[pi]!;
      let best: [number[], number[]] | null = null;
      let bv = sorted2(score(t, D), score(p, D));
      for (let a = 0; a < 3; a++) {
        for (let b = 0; b < 2; b++) {
          const t2 = t.slice();
          const p2 = p.slice();
          t2[a] = p[b]!;
          p2[b] = t[a]!;
          const v = sorted2(score(t2, D), score(p2, D));
          if (cmp2(v, bv) > 0) {
            best = [t2, p2];
            bv = v;
          }
        }
      }
      if (best) {
        groups[ti] = best[0];
        groups[pi] = best[1];
        changed = true;
      }
    }
    const pairIdx = groups.map((g, i) => (g.length === 2 ? i : -1)).filter((i) => i >= 0);
    const pairs = pairIdx.map((i) => groups[i]!);
    const before = vector(pairs, D);
    improve(pairs, D);
    pairIdx.forEach((gi, k) => (groups[gi] = pairs[k]!));
    if (compareLeximin(vector(pairs, D), before) > 0) changed = true;
  }
}

function matrixOf(ids: readonly string[], answers: Answers): Matrix {
  return ids.map((a) => ids.map((b) => hamming(answers[a] ?? "", answers[b] ?? "")));
}

export function groupScore(group: readonly string[], answers: Answers): number {
  let m = Infinity;
  for (let i = 0; i < group.length; i++)
    for (let j = i + 1; j < group.length; j++)
      m = Math.min(m, hamming(answers[group[i]!] ?? "", answers[group[j]!] ?? ""));
  return m === Infinity ? 0 : m;
}

/** 오름차순 평가 벡터 */
export function evaluate(groups: readonly (readonly string[])[], answers: Answers): number[] {
  return groups.map((g) => groupScore(g, answers)).sort((x, y) => x - y);
}

export function statsOf(groups: readonly (readonly string[])[], answers: Answers): MatchStats {
  const v = evaluate(groups, answers);
  const avg = v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
  return { avg: Math.round(avg * 10) / 10, min: v.length ? v[0]! : 0, count: v.length };
}

/** x를 붙일 그룹 index. 붙일 그룹이 없으면 -1 */
export function attachBest(
  x: string,
  groups: readonly (readonly string[])[],
  answers: Answers,
): number {
  const ids = [x, ...groups.flat()];
  const index = new Map(ids.map((id, i) => [id, i]));
  const D = matrixOf(ids, answers);
  return attachBestIdx(
    0,
    groups.map((g) => g.map((id) => index.get(id)!)),
    D,
  );
}

export function solve(
  ids: readonly string[],
  answers: Answers,
  opts: SolveOptions = {},
): SolveResult {
  const restarts = Math.max(1, opts.restarts ?? DEFAULT_RESTARTS);
  const rnd = mulberry32(opts.seed ?? randomSeed());
  const n = ids.length;
  const D = matrixOf(ids, answers);
  const all = ids.map((_, i) => i);
  let groups: number[][];

  if (n < 2) groups = [];
  else if (n === 2 || n === 3) groups = [all];
  else if (n % 2 === 0) groups = solveEven(all, D, restarts, rnd);
  else {
    let best: number[][] | null = null;
    let bestV: number[] = [];
    const per = Math.max(12, Math.floor((2 * restarts) / n));
    for (const x of all) {
      const pairs = solveEven(
        all.filter((y) => y !== x),
        D,
        per,
        rnd,
      );
      // attachBest가 고른 그룹을 먼저 보고, 나머지 그룹에 붙인 경우도 국소 탐색해 본다.
      // (attachBest만으로는 n ≤ 9 전수 탐색 최적값을 놓치는 경우가 있다)
      const first = attachBestIdx(x, pairs, D);
      const order = [first, ...pairs.map((_, i) => i).filter((i) => i !== first)];
      for (const gi of order) {
        const cand = pairs.map((p) => p.slice());
        cand[gi] = [...cand[gi]!, x];
        improveTrio(cand, D);
        const v = vector(cand, D);
        if (!best || compareLeximin(v, bestV) > 0) {
          best = cand;
          bestV = v;
        }
      }
    }
    groups = best ?? [];
  }

  // 차이가 큰 그룹부터 보여 준다
  const out = groups
    .map((g) => ({ g, s: score(g, D) }))
    .sort((p, q) => q.s - p.s)
    .map(({ g }) => g.map((i) => ids[i]!));
  return { groups: out, stats: statsOf(out, answers) };
}
