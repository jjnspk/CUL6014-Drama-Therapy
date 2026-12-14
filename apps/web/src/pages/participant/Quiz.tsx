import type { QuestionSet } from "@om/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, storage } from "../../api/client";
import { Countdown } from "../../components/Countdown";
import { copy } from "../../copy";

interface Props {
  code: string;
  token: string;
  name: string;
  set: QuestionSet;
  /** 자동 공개 시각. 타이머가 없으면 null */
  deadline: number | null;
  onSubmitted: () => void;
  onConflict: (msg: string) => void;
}

export function Quiz({ code, token, name, set, deadline, onSubmitted, onConflict }: Props) {
  const N = set.questions.length;
  const [draft, setDraftState] = useState(() => storage.getDraft(code).slice(0, N));
  const [picked, setPicked] = useState<"A" | "B" | null>(null);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);

  const setDraft = useCallback(
    (v: string) => {
      storage.setDraft(code, v);
      setDraftState(v);
    },
    [code],
  );

  const submit = useCallback(
    async (answers: string) => {
      if (busy.current) return;
      busy.current = true;
      setSending(true);
      setFailed(false);
      try {
        await api.submit(code, token, answers);
        storage.setDraft(code, "");
        onSubmitted();
      } catch (err) {
        if (
          err instanceof ApiError &&
          err.status >= 400 &&
          err.status < 500 &&
          err.code !== "VALIDATION"
        ) {
          onConflict(err.message);
        } else {
          setFailed(true);
        }
      } finally {
        busy.current = false;
        setSending(false);
      }
    },
    [code, token, onSubmitted, onConflict],
  );

  // 마지막 문항에 답하면 자동 제출
  useEffect(() => {
    if (draft.length === N && !busy.current && !failed) void submit(draft);
  }, [draft, N, submit, failed]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [draft.length]);

  const qi = draft.length;
  if (qi >= N) {
    return (
      <section className="sending" aria-live="polite">
        <h1 className="tname d">{failed ? copy.quiz.sendFailed : copy.quiz.sending}</h1>
        {failed ? (
          <>
            <p className="note">{copy.quiz.sendFailedNote}</p>
            <button
              className="btn"
              type="button"
              onClick={() => void submit(draft)}
              disabled={sending}
            >
              {copy.quiz.retry}
            </button>
          </>
        ) : null}
        <button
          className="link"
          type="button"
          disabled={sending}
          onClick={() => {
            setFailed(false);
            setDraft(draft.slice(0, -1));
          }}
        >
          {copy.quiz.redoLast}
        </button>
      </section>
    );
  }

  const q = set.questions[qi]!;
  const pick = (x: "A" | "B") => {
    if (picked) return;
    setPicked(x);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setTimeout(
      () => {
        setPicked(null);
        setDraft(draft + x);
      },
      reduce ? 0 : 140,
    );
  };

  return (
    <section className="quiz">
      <div className="bar" style={{ "--n": N } as React.CSSProperties} aria-hidden="true">
        {Array.from({ length: N }, (_, i) => (
          <i key={i} className={i < qi ? draft[i] : i === qi ? "cur" : ""} />
        ))}
      </div>
      <div className="qhead">
        <div className="qtop">
          <div className="qnum">
            {qi + 1} / {N}
          </div>
          {deadline !== null ? (
            <div className="qtimer">
              {copy.quiz.timeLeft} <Countdown deadline={deadline} />
            </div>
          ) : null}
        </div>
        <h1 className="qtext d">{q.q}</h1>
      </div>
      <div className="choices" key={qi}>
        <button
          className={`choice A${picked === "A" ? " picked" : ""}`}
          type="button"
          onClick={() => pick("A")}
        >
          {q.a}
        </button>
        <button
          className={`choice B${picked === "B" ? " picked" : ""}`}
          type="button"
          onClick={() => pick("B")}
        >
          {q.b}
        </button>
        <div className="vs d" aria-hidden="true">
          VS
        </div>
      </div>
      <div className="qfoot">
        {qi > 0 ? (
          <button className="link" type="button" onClick={() => setDraft(draft.slice(0, -1))}>
            {copy.quiz.prev}
          </button>
        ) : (
          <span />
        )}
        <span className="mute" style={{ fontSize: 14 }}>
          {name}
        </span>
      </div>
    </section>
  );
}
