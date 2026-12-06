import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ApiError, api } from "../api/client";
import { copy } from "../copy";

const CODE_LENGTH = 4;

/** 참여자 첫 화면: 진행자가 알려 준 참여 번호 4자리를 넣는다 */
export function Home() {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const nav = useNavigate();
  const qc = useQueryClient();
  const ready = code.length === CODE_LENGTH;

  async function enter() {
    if (!ready || checking) return;
    setChecking(true);
    setError(null);
    try {
      // 없는 번호면 여기서 바로 알려 주고, 있으면 받은 정보를 참여 화면이 그대로 쓴다
      const session = await api.session(code);
      qc.setQueryData(["session", code], session);
      nav(`/s/${code}`);
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 404 ? copy.home.notFound : copy.errors.network,
      );
      setChecking(false);
    }
  }

  return (
    <main className="app">
      <header className="hero">
        <div className="ha d">{copy.home.heroA}</div>
        <div className="hb">
          <div className="big d">{copy.home.heroB}</div>
          <p>{copy.home.lead}</p>
        </div>
      </header>
      <form
        className="form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void enter();
        }}
      >
        <div className="field">
          <label htmlFor="code">{copy.home.codeLabel}</label>
          <input
            id="code"
            className="pin-input"
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            maxLength={CODE_LENGTH}
            placeholder={copy.home.codePlaceholder}
            value={code}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "code-error" : undefined}
            onChange={(e) => {
              setCode(e.target.value.replace(/\D/g, "").slice(0, CODE_LENGTH));
              setError(null);
            }}
          />
          {error ? (
            <p id="code-error" className="err-text" role="alert">
              {error}
            </p>
          ) : null}
        </div>
        <button className="btn" type="submit" disabled={!ready || checking}>
          {checking ? copy.home.checking : copy.home.go}
        </button>
      </form>
    </main>
  );
}
