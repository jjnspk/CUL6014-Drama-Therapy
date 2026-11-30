import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { api, ApiError } from "../../api/client";
import { copy } from "../../copy";

export function useAdminLogout() {
  const qc = useQueryClient();
  return async () => {
    try {
      await api.admin.logout();
    } finally {
      qc.clear();
      window.location.assign("/admin");
    }
  };
}

export function AdminGate({ children }: { children: ReactNode }) {
  const q = useQuery({ queryKey: ["admin", "me"], queryFn: api.admin.me, staleTime: 60_000 });
  if (q.isPending)
    return (
      <p className="note" style={{ padding: 24 }}>
        {copy.loading}
      </p>
    );
  if (q.data?.authenticated) return <>{children}</>;
  return <Login onDone={() => void q.refetch()} />;
}

function Login({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="pin"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setMsg("");
        try {
          await api.admin.login(pw);
          onDone();
        } catch (err) {
          setMsg(err instanceof ApiError ? err.message : copy.errors.generic);
          setBusy(false);
        }
      }}
    >
      <h1 className="d">{copy.admin.loginTitle}</h1>
      <div className="field">
        <label htmlFor="pw">{copy.admin.password}</label>
        <input
          id="pw"
          type="password"
          autoComplete="current-password"
          value={pw}
          onChange={(e) => setPw(e.target.value)}
          autoFocus
        />
      </div>
      <button className="btn" type="submit" disabled={!pw || busy}>
        {copy.admin.login}
      </button>
      {msg ? (
        <p className="err-text" role="alert">
          {msg}
        </p>
      ) : null}
    </form>
  );
}
