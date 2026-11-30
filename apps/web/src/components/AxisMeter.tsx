import { analyze, type QuestionSet } from "@om/shared";

export function AxisMeter({ answers, set }: { answers: string; set: QuestionSet }) {
  const { lean } = analyze(answers, set);
  return (
    <div className="meters">
      {lean.map((l) => (
        <div
          className="meter"
          key={l.axis.id}
          aria-label={`${l.axis.name}: ${l.axis.a} ${l.a}, ${l.axis.b} ${l.total - l.a}`}
        >
          <span>{l.axis.a}</span>
          <span className="cells">
            {l.indices.map((i) => (
              <i key={i} className={answers[i]} />
            ))}
          </span>
          <span className="r">{l.axis.b}</span>
        </div>
      ))}
    </div>
  );
}
