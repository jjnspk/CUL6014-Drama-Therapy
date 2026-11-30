import type { Axis, PersonaType, QuestionSet } from "./questions";
import { QUESTION_SET } from "./questions";

export interface AxisLean {
  axis: Axis;
  /** 이 축에 속한 문항 index */
  indices: number[];
  /** 이 축에서 A를 고른 수 */
  a: number;
  total: number;
  side: "a" | "b";
}

export interface Analysis {
  lean: AxisLean[];
  typeKey: string;
  type: PersonaType;
}

const FALLBACK_TYPE: PersonaType = { name: "정반대 탐험가", desc: "" };

/** 답 문자열 → 축별 기울기와 유형. 축마다 `2a >= n`이면 a 쪽. */
export function analyze(answers: string, set: QuestionSet = QUESTION_SET): Analysis {
  const lean = set.axes.map((axis): AxisLean => {
    const indices: number[] = [];
    set.questions.forEach((q, i) => {
      if (q.axis === axis.id) indices.push(i);
    });
    const a = indices.filter((i) => answers[i] === "A").length;
    return { axis, indices, a, total: indices.length, side: 2 * a >= indices.length ? "a" : "b" };
  });
  const typeKey = lean.map((l) => l.side).join("");
  return { lean, typeKey, type: set.types[typeKey] ?? FALLBACK_TYPE };
}

export function typeKeyOf(answers: string, set: QuestionSet = QUESTION_SET): string {
  return analyze(answers, set).typeKey;
}

export function typeOf(typeKey: string | null | undefined, set: QuestionSet = QUESTION_SET) {
  return (typeKey && set.types[typeKey]) || FALLBACK_TYPE;
}
