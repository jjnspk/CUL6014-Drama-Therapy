import { type MeResponse, type QuestionSet, typeOf } from "@om/shared";
import { useState } from "react";
import { CodeStrip } from "../../components/CodeStrip";
import { copy } from "../../copy";

interface Props {
  me: MeResponse;
  set: QuestionSet;
  onFound: () => Promise<void>;
}

export function Reveal({ me, set, onFound }: Props) {
  const N = set.questions.length;
  const mine = me.participant.answers ?? "";
  const partners = me.match?.partners ?? [];
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState(false);

  const diffs = set.questions
    .map((q, i) => {
      const others = partners.filter((p) => p.answers && p.answers[i] !== mine[i]);
      return others.length ? { q, i, others } : null;
    })
    .filter((x): x is NonNullable<typeof x> => !!x);
  const shown = showAll ? diffs : diffs.slice(0, 3);
  const pick = (q: (typeof set.questions)[number], c: string | undefined) =>
    c === "A" ? q.a : q.b;

  return (
    <>
      <div className="rv-top">
        <p>{partners.length > 1 ? copy.reveal.top2(partners.length) : copy.reveal.top1}</p>
      </div>
      {partners.map((p) => (
        <section className="rv-partner" key={p.id}>
          <h1 className="pname d">{p.name}</h1>
          {p.clue ? <p className="pclue">{p.clue}</p> : null}
          {p.distance !== null && p.answers ? (
            <p className="pmeta">{copy.reveal.meta(N, p.distance, typeOf(p.typeKey, set).name)}</p>
          ) : null}
        </section>
      ))}
      <div className="rv-body">
        {partners.map((p) =>
          p.answers ? (
            <div className="cmp" key={p.id}>
              <div className="row">
                <span>{copy.reveal.me}</span>
                <CodeStrip answers={mine} other={p.answers} n={N} />
              </div>
              <div className="row">
                <span>{p.name}</span>
                <CodeStrip answers={p.answers} other={mine} n={N} label={`${p.name}의 답 코드`} />
              </div>
            </div>
          ) : null,
        )}
        {diffs.length ? (
          <div>
            <p className="cap">{copy.reveal.askFirst}</p>
            <ul className="diffs">
              {shown.map(({ q, i, others }) => (
                <li key={i}>
                  <div className="dq">{q.q}</div>
                  <div className="da">
                    <span className="who">{copy.reveal.me}</span>
                    <span>{pick(q, mine[i])}</span>
                    {others.map((p) => (
                      <span key={p.id} style={{ display: "contents" }}>
                        <span className="who">{p.name}</span>
                        <span>{pick(q, p.answers?.[i])}</span>
                      </span>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
            {!showAll && diffs.length > 3 ? (
              <button className="link" type="button" onClick={() => setShowAll(true)}>
                {copy.reveal.more(diffs.length - 3)}
              </button>
            ) : null}
          </div>
        ) : null}
        {me.participant.found ? (
          <div className="found-ok" role="status">
            {copy.afterFound}
          </div>
        ) : me.session.status === "revealed" ? (
          <>
            <p className="note">{copy.reveal.goFind}</p>
            <button
              className="btn violet"
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onFound();
                } finally {
                  setBusy(false);
                }
              }}
            >
              {copy.reveal.found}
            </button>
          </>
        ) : null}
      </div>
    </>
  );
}
