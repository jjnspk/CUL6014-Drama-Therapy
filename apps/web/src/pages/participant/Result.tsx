import { analyze, type QuestionSet } from "@om/shared";
import { useState } from "react";
import { AxisMeter } from "../../components/AxisMeter";
import { CodeStrip } from "../../components/CodeStrip";
import { Countdown } from "../../components/Countdown";
import { copy } from "../../copy";

interface Props {
  name: string;
  answers: string;
  set: QuestionSet;
  unmatched: boolean;
  liveCount: number;
  /** 자동 공개 시각. 타이머가 없으면 null */
  deadline: number | null;
  canRedo: boolean;
  onRedo: () => Promise<void>;
}

export function Result({
  name,
  answers,
  set,
  unmatched,
  liveCount,
  deadline,
  canRedo,
  onRedo,
}: Props) {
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
        {deadline !== null ? (
          <span className="reveal-in">
            {copy.result.timer} <Countdown deadline={deadline} />
          </span>
        ) : null}
        <span className="note">
          {unmatched
            ? copy.result.unmatchedNote
            : deadline !== null
              ? copy.result.timerNote
              : copy.result.submittedNote}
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
