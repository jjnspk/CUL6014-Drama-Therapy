import { type AdminDashboard, getQuestionSet, groupScore, typeOf } from "@om/shared";
import { useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError } from "../../api/client";
import { useBanner } from "../../components/Banner";
import { CodeStrip } from "../../components/CodeStrip";
import { Countdown } from "../../components/Countdown";
import { PairRow } from "../../components/PairRow";
import { PinCode, siteHost } from "../../components/PinCode";
import { copy } from "../../copy";
import { useAdminLogout } from "./AdminGate";
import { useDashboard } from "./useDashboard";

const durationLabel = (sec: number) => (sec % 60 ? `${sec}초` : `${sec / 60}분`);

type Confirm = null | "reset" | "close" | "unpublish" | `del:${string}`;

export function Dashboard() {
  const code = (useParams().code ?? "").toUpperCase();
  const { q, refetch, connected, deadline } = useDashboard(code);
  const banner = useBanner();
  const logout = useAdminLogout();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>(null);

  if (q.error) {
    const nf = q.error instanceof ApiError && q.error.status === 404;
    return (
      <div className="adm">
        <div className="adm-main">
          <p className="err-text">{nf ? copy.errors.sessionNotFound : copy.errors.network}</p>
          <Link to="/admin">← {copy.admin.sessions}</Link>
        </div>
      </div>
    );
  }
  const d = q.data;
  if (!d)
    return (
      <p className="note" style={{ padding: 24 }}>
        {copy.loading}
      </p>
    );

  const set = getQuestionSet(d.session.questionSetId);
  const N = set.questions.length;
  const S = d.session;
  const byId = new Map(d.participants.map((p) => [p.id, p]));
  const submitted = d.participants.filter((p) => p.answers);
  const answers = Object.fromEntries(submitted.map((p) => [p.id, p.answers!]));
  const preview = d.latestPreview;

  const run = async (fn: () => Promise<unknown>, okCodes: string[] = []) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      if (!(err instanceof ApiError && okCodes.includes(err.code))) {
        banner(err instanceof ApiError ? err.message : copy.errors.generic, true);
      }
    } finally {
      setBusy(false);
      setConfirm(null);
      refetch();
    }
  };

  const B = (label: string, cls: string, onClick: () => void, disabled = false) => (
    <button
      key={label}
      className={`btn ${cls}`}
      type="button"
      disabled={busy || disabled}
      onClick={onClick}
    >
      {label}
    </button>
  );
  const ConfirmRow = (msg: string, yes: string, onYes: () => void) => (
    <span className="confirm" key={msg}>
      {msg}
      {B(yes, "danger", onYes)}
      {B(copy.admin.cancel, "ghost", () => setConfirm(null))}
    </span>
  );

  // ---------- 진행 버튼 ----------
  const items: ReactNode[] = [];
  if (S.status === "collecting") {
    if (deadline === null) {
      items.push(
        B(copy.admin.startTimer(durationLabel(d.revealTimerSeconds)), "butter", () =>
          run(() => api.admin.startTimer(code)),
        ),
      );
    } else {
      items.push(
        <span className="timer" key="timer">
          {copy.admin.timerLeft} <Countdown deadline={deadline} />
        </span>,
        B(copy.admin.cancelTimer, "ghost", () => run(() => api.admin.cancelTimer(code))),
      );
    }
    items.push(
      B(
        preview ? copy.admin.previewAgain : copy.admin.preview,
        "",
        () => run(() => api.admin.preview(code)),
        submitted.length < 2,
      ),
    );
    items.push(
      B(
        copy.admin.publish,
        "violet",
        () => run(() => api.admin.publish(code, preview!.runId), ["INVALID_STATE"]),
        !preview || preview.stale,
      ),
    );
  } else if (S.status === "revealed") {
    if (d.unmatchedCount)
      items.push(
        B(copy.admin.lateMatch(d.unmatchedCount), "violet", () =>
          run(() => api.admin.lateMatch(code)),
        ),
      );
    items.push(
      confirm === "unpublish"
        ? ConfirmRow(copy.admin.unpublishConfirm, copy.admin.unpublish, () =>
            run(() => api.admin.unpublish(code)),
          )
        : B(copy.admin.unpublish, "ghost", () => setConfirm("unpublish")),
    );
  }
  items.push(<span className="sep" key="sep" />);
  if (d.features.fakeParticipants && S.status !== "closed") {
    items.push(B(copy.admin.fake, "ghost", () => run(() => api.admin.fake(code, 5))));
  }
  items.push(
    confirm === "reset"
      ? ConfirmRow(copy.admin.resetConfirm, copy.admin.resetYes, () =>
          run(() => api.admin.reset(code)),
        )
      : B(copy.admin.reset, "ghost", () => setConfirm("reset")),
  );
  if (S.status !== "closed") {
    items.push(
      confirm === "close"
        ? ConfirmRow(copy.admin.closeConfirm, copy.admin.closeYes, () =>
            run(() => api.admin.close(code)),
          )
        : B(copy.admin.close, "ghost", () => setConfirm("close")),
    );
  }

  // ---------- 상태 문구 ----------
  const matchedIds = new Set(d.groups.flatMap((g) => g.memberIds));
  let status = copy.admin.statusReady;
  let warn = false;
  if (S.status === "closed") status = copy.admin.statusClosed;
  else if (S.status === "revealed") {
    const foundN = d.participants.filter((p) => matchedIds.has(p.id) && p.found).length;
    status = copy.admin.statusRevealed(foundN, matchedIds.size, d.unmatchedCount);
  } else if (deadline !== null) status = copy.admin.statusTimer;
  else if (preview?.stale) {
    status = copy.admin.statusStale;
    warn = true;
  } else if (preview) status = copy.admin.statusPreview;
  else if (submitted.length < 2) status = copy.admin.statusWaiting;

  // ---------- 매칭 목록 ----------
  const revealed = S.status !== "collecting" && d.groups.length > 0;
  const shownGroups: { ids: string[]; score: number }[] = revealed
    ? d.groups.map((g) => ({ ids: g.memberIds, score: g.score }))
    : preview
      ? preview.groups.map((g) => ({ ids: g, score: groupScore(g, answers) }))
      : [];
  const scores = shownGroups.map((g) => g.score);
  const avg = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;

  return (
    <div className="adm">
      <header className="adm-head">
        <Link to="/admin">
          <h1 className="d">{copy.admin.title}</h1>
        </Link>
        <span className="tag">
          {S.code} · {S.title}
        </span>
        <span className={`tag${S.status === "revealed" ? " on" : ""}`}>
          {copy.admin.status[S.status]}
        </span>
        {connected === false ? <span className="tag">{copy.errors.reconnecting}</span> : null}
        <span className="sp" />
        <button className="hbtn" type="button" onClick={logout}>
          {copy.admin.logout}
        </button>
      </header>
      <div className="adm-grid">
        <aside className="panel joinp">
          <h2>{copy.admin.joinLink}</h2>
          <PinCode code={S.code} />
          <p className="url">{copy.admin.joinHow(siteHost(S.siteUrl))}</p>
          <div className="count">
            <span className="n d">{submitted.length}</span>
            <span className="u">{copy.admin.joined}</span>
          </div>
          <div className="row-btns">
            <a
              className="btn ghost"
              href={`/admin/sessions/${code}/screen?view=join`}
              target="_blank"
              rel="noopener"
            >
              {copy.admin.openScreenJoin}
            </a>
            <a
              className="btn ghost"
              href={`/admin/sessions/${code}/screen?view=pairs`}
              target="_blank"
              rel="noopener"
            >
              {copy.admin.openScreenPairs}
            </a>
          </div>
        </aside>
        <div className="stack">
          <section className="panel">
            <h2>{copy.admin.progress}</h2>
            <div className="ctrls">{items}</div>
            <p className={`status${warn ? " warn" : ""}`} aria-live="polite">
              {status}
            </p>
          </section>
          <section className="panel">
            <h2>{copy.admin.matching}</h2>
            {shownGroups.length ? (
              <>
                <p className="stats">
                  <span>
                    <b>{shownGroups.length}</b>
                    {copy.admin.groupsCount}
                    {!revealed ? " (미리보기)" : ""}
                  </span>
                  <span>
                    {copy.admin.avg} <b>{avg.toFixed(1)}</b> / {N} {copy.admin.diffWord}
                  </span>
                  <span>
                    {copy.admin.minDiff} <b>{Math.min(...scores)}</b> / {N}
                  </span>
                </p>
                <div className="groups">
                  {shownGroups.map((g) => (
                    <PairRow
                      key={g.ids.join(",")}
                      n={N}
                      score={g.score}
                      showFound={revealed}
                      members={g.ids.map((id) => {
                        const p = byId.get(id);
                        return {
                          id,
                          name: p?.name ?? "(나감)",
                          answers: p?.answers ?? null,
                          found: p?.found,
                        };
                      })}
                    />
                  ))}
                </div>
              </>
            ) : (
              <p className="empty">{copy.admin.noMatch}</p>
            )}
          </section>
          <section className="panel">
            <h2>
              {copy.admin.participants} ({d.participants.length})
            </h2>
            <ParticipantTable
              d={d}
              n={N}
              busy={busy}
              confirm={confirm}
              setConfirm={setConfirm}
              onDelete={(id) => run(() => api.admin.removeParticipant(code, id))}
            />
          </section>
        </div>
      </div>
    </div>
  );
}

function ParticipantTable({
  d,
  n,
  busy,
  confirm,
  setConfirm,
  onDelete,
}: {
  d: AdminDashboard;
  n: number;
  busy: boolean;
  confirm: Confirm;
  setConfirm: (c: Confirm) => void;
  onDelete: (id: string) => void;
}) {
  if (!d.participants.length) return <p className="empty">{copy.admin.noParticipants}</p>;
  const set = getQuestionSet(d.session.questionSetId);
  return (
    <div style={{ overflowX: "auto" }}>
      <table className="ptable">
        <thead>
          <tr>
            <th>{copy.admin.thName}</th>
            <th>{copy.admin.thCode}</th>
            <th>{copy.admin.thType}</th>
            <th>{copy.admin.thState}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {d.participants.map((p) => (
            <tr key={p.id}>
              <td>
                <div className="nm">
                  {p.name} {p.isFake ? <span className="pill">{copy.admin.fakeTag}</span> : null}
                </div>
                {p.clue ? <div className="cl">{p.clue}</div> : null}
              </td>
              <td>
                {p.answers ? (
                  <CodeStrip answers={p.answers} n={n} variant="mini" />
                ) : (
                  <span className="mute">—</span>
                )}
              </td>
              <td>{p.answers ? typeOf(p.typeKey, set).name : ""}</td>
              <td>
                {!p.answers ? (
                  <span className="pill">{copy.admin.answering}</span>
                ) : p.found ? (
                  <span className="pill violet">{copy.admin.met}</span>
                ) : p.groupId ? (
                  <span className="pill butter">{copy.admin.paired}</span>
                ) : d.session.status === "revealed" ? (
                  <span className="pill">{copy.admin.waitingPill}</span>
                ) : (
                  <span className="pill">{copy.admin.submittedPill}</span>
                )}
              </td>
              <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                {confirm === `del:${p.id}` ? (
                  <>
                    <button
                      className="xbtn danger"
                      type="button"
                      disabled={busy}
                      onClick={() => onDelete(p.id)}
                    >
                      {copy.admin.delYes}
                    </button>
                    <button className="xbtn" type="button" onClick={() => setConfirm(null)}>
                      {copy.admin.cancel}
                    </button>
                  </>
                ) : (
                  <button
                    className="xbtn"
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirm(`del:${p.id}`)}
                  >
                    {copy.admin.del}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
