import { CLUE_MAX, NAME_MAX } from "@om/shared";
import { useEffect, useRef, useState } from "react";
import { api, ApiError, type Credentials } from "../../api/client";
import { copy } from "../../copy";

export function Join({
  code,
  n,
  onJoined,
}: {
  code: string;
  n: number;
  onJoined: (c: Credentials) => void;
}) {
  const [name, setName] = useState("");
  const [clue, setClue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const t = setTimeout(() => nameRef.current?.focus(), 50);
    return () => clearTimeout(t);
  }, []);

  return (
    <>
      <header className="hero">
        <div className="ha d">{copy.join.heroA}</div>
        <div className="hb">
          <div className="big d">{copy.join.heroB}</div>
          <p>{copy.join.heroSub}</p>
        </div>
      </header>
      <form
        className="form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim() || busy) return;
          setBusy(true);
          setError("");
          try {
            onJoined(await api.join(code, name.trim(), clue.trim()));
          } catch (err) {
            setError(err instanceof ApiError ? err.message : copy.errors.generic);
            setBusy(false);
          }
        }}
      >
        <div className="field">
          <label htmlFor="nm">{copy.join.nameLabel}</label>
          <input
            ref={nameRef}
            id="nm"
            type="text"
            maxLength={NAME_MAX}
            autoComplete="off"
            placeholder={copy.join.namePlaceholder}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <span className="hint">{copy.join.nameHint}</span>
        </div>
        <div className="field">
          <label htmlFor="cl">{copy.join.clueLabel}</label>
          <input
            id="cl"
            type="text"
            maxLength={CLUE_MAX}
            autoComplete="off"
            placeholder={copy.join.cluePlaceholder}
            value={clue}
            onChange={(e) => setClue(e.target.value)}
          />
        </div>
        {error ? (
          <p className="err-text" role="alert">
            {error}
          </p>
        ) : null}
        <button className="btn" type="submit" disabled={!name.trim() || busy}>
          {busy ? copy.join.starting : copy.join.start}
        </button>
        <p className="note">{copy.join.note(n)}</p>
      </form>
    </>
  );
}
