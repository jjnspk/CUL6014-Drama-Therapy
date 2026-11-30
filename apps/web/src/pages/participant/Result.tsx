import { analyze, type QuestionSet } from "@om/shared";
import { useState } from "react";
import { AxisMeter } from "../../components/AxisMeter";
import { CodeStrip } from "../../components/CodeStrip";
import { copy } from "../../copy";

interface Props {
  name: string;
  answers: string;
  set: QuestionSet;
  unmatched: boolean;
  liveCount: number;
  canRedo: boolean;
  onRedo: () => Promise<void>;
}

export function Result({ name, answers, set, unmatched, liveCount, canRedo, onRedo }: Props) {
  const { type } = analyze(answers, set);
  const [busy, setBusy] = useState(false);
  return (
    <section className="result">
      <div>
        <p className="lead">{copy.result.lead(name)}</p>
        <h1 className="tname d">{type.name}</h1>
        {type.desc ? <p className="tdesc">{type.desc}</p> : null}
      </div>
      <div>
        <p className="cap">{copy.result.codeCap}</p>
        <CodeStrip answers={answers} n={set.questions.length} />
      </div>
      <AxisMeter answers={answers} set={set} />
      <div className="wait" aria-live="polite">
        <strong>{unmatched ? copy.result.unmatched : copy.result.submitted}</strong>
        <span className="note">
          {unmatched ? copy.result.unmatchedNote : copy.result.submittedNote}
        </span>
        <span className="live">{copy.result.live(liveCount)}</span>
      </div>
      {canRedo ? (
        <button
          className="btn ghost"
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onRedo();
            } finally {
              setBusy(false);
            }
          }}
        >
          {copy.result.redo}
        </button>
      ) : null}
    </section>
  );
}
