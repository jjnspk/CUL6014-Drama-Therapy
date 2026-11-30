import { TITLE_MAX } from "@om/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, ApiError } from "../../api/client";
import { copy } from "../../copy";
import { useAdminLogout } from "./AdminGate";

export function Sessions() {
  const q = useQuery({ queryKey: ["admin", "sessions"], queryFn: api.admin.sessions });
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const nav = useNavigate();
  const logout = useAdminLogout();

  return (
    <div className="adm">
      <header className="adm-head">
        <h1 className="d">{copy.admin.title}</h1>
        <span className="sp" />
        <button className="hbtn" type="button" onClick={logout}>
          {copy.admin.logout}
        </button>
      </header>
      <div className="adm-main">
        <section className="panel">
          <h2>{copy.admin.newSession}</h2>
          <form
            className="inline-form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!title.trim()) return;
              setBusy(true);
              setErr("");
              try {
                const r = await api.admin.create(title.trim());
                nav(`/admin/sessions/${r.code}`);
              } catch (e2) {
                setErr(e2 instanceof ApiError ? e2.message : copy.errors.generic);
                setBusy(false);
              }
            }}
          >
            <label htmlFor="title" className="sr-only">
              제목
            </label>
            <input
              id="title"
              type="text"
              maxLength={TITLE_MAX}
              placeholder={copy.admin.newSessionPlaceholder}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <button className="btn violet" type="submit" disabled={!title.trim() || busy}>
              {copy.admin.create}
            </button>
          </form>
          {err ? <p className="err-text">{err}</p> : null}
        </section>
        <section className="panel">
          <h2>{copy.admin.sessions}</h2>
          {q.data && q.data.length ? (
            <ul className="slist">
              {q.data.map((s) => (
                <li key={s.code}>
                  <Link to={`/admin/sessions/${s.code}`}>
                    <span className="scode d">{s.code}</span>
                    <span className="stitle">{s.title}</span>
                    <span
                      className={`pill${s.status === "revealed" ? " violet" : s.status === "collecting" ? " butter" : ""}`}
                    >
                      {copy.admin.status[s.status]}
                    </span>
                    <span className="mute" style={{ fontSize: 14 }}>
                      {s.participantCount}
                      {copy.admin.joined} · {new Date(s.createdAt).toLocaleDateString("ko-KR")}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">{q.isPending ? copy.loading : copy.admin.noSessions}</p>
          )}
        </section>
      </div>
    </div>
  );
}
