import { describe, expect, it } from "vitest";
import { QUESTION_SET, isValidAnswers } from "./questions";
import { analyze, typeKeyOf } from "./scoring";

describe("scoring", () => {
  it("축마다 A가 과반이면 a 쪽", () => {
    // E 문항 index: 0,2,4,6,8 / R 문항 index: 1,3,5,7,9
    expect(typeKeyOf("AAAAAAAAAA")).toBe("aa");
    expect(typeKeyOf("BBBBBBBBBB")).toBe("bb");
    expect(typeKeyOf("ABABABABAB")).toBe("ab");
    expect(typeKeyOf("BABABABABA")).toBe("ba");
  });

  it("축당 3:2 경계를 올바르게 판정한다", () => {
    // E: A,A,A,B,B → a (3/5) / R: A,A,B,B,B → b (2/5)
    const ans = "AAAAABBBBB";
    const { lean, typeKey } = analyze(ans);
    expect(lean[0]!.a).toBe(3);
    expect(lean[1]!.a).toBe(2);
    expect(typeKey).toBe("ab");
  });

  it("동점(짝수 문항)이면 a 쪽 (2a >= n)", () => {
    const set = {
      ...QUESTION_SET,
      questions: QUESTION_SET.questions.slice(0, 4),
    };
    // E: idx0,2 / R: idx1,3 → E: A,B (1/2) → a, R: B,A → a
    expect(analyze("ABBA", set).typeKey).toBe("aa");
  });

  it("유형 정보와 축별 index를 돌려준다", () => {
    const r = analyze("ABBAABABBA");
    expect(r.type.name).toBe(QUESTION_SET.types[r.typeKey]!.name);
    expect(r.lean.map((l) => l.indices)).toEqual([
      [0, 2, 4, 6, 8],
      [1, 3, 5, 7, 9],
    ]);
  });

  it("답 형식 검증", () => {
    expect(isValidAnswers("ABBAABABBA", QUESTION_SET)).toBe(true);
    expect(isValidAnswers("ABC", QUESTION_SET)).toBe(false);
    expect(isValidAnswers("ABBAABABB", QUESTION_SET)).toBe(false);
    expect(isValidAnswers(null, QUESTION_SET)).toBe(false);
  });
});
