import { describe, expect, it } from "vitest";
import {
  type Answers,
  attachBest,
  compareLeximin,
  evaluate,
  hamming,
  mulberry32,
  solve,
} from "./matching";

const N = 10;

function randomAnswers(n: number, rnd: () => number): Answers {
  const out: Answers = {};
  for (let i = 0; i < n; i++) {
    out["p" + i] = Array.from({ length: N }, () => (rnd() < 0.5 ? "A" : "B")).join("");
  }
  return out;
}

/** 모든 분할(2인조, 홀수면 3인조 1개)을 전수 탐색해 최적 평가 벡터를 구한다. */
function bruteForceBest(ids: string[], answers: Answers): number[] {
  let best: number[] | null = null;
  const rec = (rem: string[], groups: string[][], trioUsed: boolean) => {
    if (rem.length === 0) {
      const v = evaluate(groups, answers);
      if (!best || compareLeximin(v, best) > 0) best = v;
      return;
    }
    const [first, ...rest] = rem as [string, ...string[]];
    for (let i = 0; i < rest.length; i++) {
      const pairRest = rest.filter((_, k) => k !== i);
      rec(pairRest, [...groups, [first, rest[i]!]], trioUsed);
      if (!trioUsed) {
        for (let j = i + 1; j < rest.length; j++) {
          const trioRest = rest.filter((_, k) => k !== i && k !== j);
          rec(trioRest, [...groups, [first, rest[i]!, rest[j]!]], true);
        }
      }
    }
  };
  rec(ids, [], ids.length % 2 === 0);
  return best ?? [];
}

function assertPartition(ids: string[], groups: string[][]) {
  const flat = groups.flat();
  expect(flat.slice().sort()).toEqual(ids.slice().sort());
  expect(new Set(flat).size).toBe(flat.length);
  const trios = groups.filter((g) => g.length === 3).length;
  if (ids.length < 2) {
    expect(groups).toEqual([]);
    return;
  }
  for (const g of groups) expect([2, 3]).toContain(g.length);
  expect(trios).toBe(ids.length % 2 === 1 ? 1 : 0);
}

describe("hamming / compareLeximin", () => {
  it("해밍 거리", () => {
    expect(hamming("AAAA", "AAAA")).toBe(0);
    expect(hamming("ABAB", "BABA")).toBe(4);
    expect(hamming("AABB", "ABBB")).toBe(1);
  });
  it("leximin 비교", () => {
    expect(compareLeximin([3, 5], [3, 4])).toBeGreaterThan(0);
    expect(compareLeximin([2, 9], [3, 3])).toBeLessThan(0);
    expect(compareLeximin([4, 4], [4, 4])).toBe(0);
  });
});

describe("solve", () => {
  it("작은 인원 처리", () => {
    const ans = randomAnswers(3, mulberry32(1));
    expect(solve([], ans).groups).toEqual([]);
    expect(solve(["p0"], ans).groups).toEqual([]);
    expect(solve(["p0", "p1"], ans).groups).toEqual([["p0", "p1"]]);
    expect(solve(["p0", "p1", "p2"], ans).groups).toEqual([["p0", "p1", "p2"]]);
  });

  it("결과는 항상 입력의 분할이다 (n = 2..41)", () => {
    const rnd = mulberry32(42);
    for (let n = 2; n <= 41; n++) {
      const answers = randomAnswers(n, rnd);
      const ids = Object.keys(answers);
      const { groups, stats } = solve(ids, answers, { seed: n, restarts: 60 });
      assertPartition(ids, groups);
      expect(stats.count).toBe(groups.length);
    }
  });

  it("n ≤ 9 무작위 입력 200건에서 전수 탐색 최적값과 같다", () => {
    const rnd = mulberry32(2024);
    for (let t = 0; t < 200; t++) {
      const n = 4 + (t % 6); // 4..9
      const answers = randomAnswers(n, rnd);
      const ids = Object.keys(answers);
      const { groups } = solve(ids, answers, { seed: t });
      assertPartition(ids, groups);
      expect(evaluate(groups, answers), `case ${t} (n=${n})`).toEqual(bruteForceBest(ids, answers));
    }
  });

  it("같은 seed는 같은 결과를 낸다", () => {
    const answers = randomAnswers(21, mulberry32(7));
    const ids = Object.keys(answers);
    expect(solve(ids, answers, { seed: 99 })).toEqual(solve(ids, answers, { seed: 99 }));
  });

  it("n = 40, 41 기본 설정이 500ms 안에 끝난다", () => {
    for (const n of [40, 41]) {
      const answers = randomAnswers(n, mulberry32(n));
      const ids = Object.keys(answers);
      const t0 = performance.now();
      const { groups } = solve(ids, answers);
      const ms = performance.now() - t0;
      assertPartition(ids, groups);
      expect(ms).toBeLessThan(500);
    }
  });
});

describe("attachBest", () => {
  it("세 사람 모두와 가장 덜 겹치는 2인 그룹을 고른다", () => {
    const answers: Answers = {
      x: "AAAAAAAAAA",
      a: "BBBBBBBBBB",
      b: "AAAAABBBBB",
      c: "BBBBBBBBBA",
      d: "BBBBBAAAAA",
    };
    // 그룹0: a-b → min(10,5,5)=5 / 그룹1: c-d → min(9,5,4)=4
    expect(
      attachBest(
        "x",
        [
          ["a", "b"],
          ["c", "d"],
        ],
        answers,
      ),
    ).toBe(0);
    expect(attachBest("x", [], answers)).toBe(-1);
  });
});
