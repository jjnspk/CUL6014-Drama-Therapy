import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { copy } from "../copy";

export function Home() {
  const [code, setCode] = useState("");
  const nav = useNavigate();
  const clean = code
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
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
        onSubmit={(e) => {
          e.preventDefault();
          if (clean.length >= 4) nav(`/s/${clean}`);
        }}
      >
        <div className="field">
          <label htmlFor="code">{copy.home.codeLabel}</label>
          <input
            id="code"
            type="text"
            inputMode="text"
            autoCapitalize="characters"
            autoComplete="off"
            maxLength={8}
            placeholder={copy.home.codePlaceholder}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </div>
        <button className="btn" type="submit" disabled={clean.length < 4}>
          {copy.home.go}
        </button>
      </form>
    </main>
  );
}
