import { getQuestionSet } from "@om/shared";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { PinCode, siteHost } from "../../components/PinCode";
import { copy } from "../../copy";
import { useDashboard } from "./useDashboard";

/** 프로젝터용 전체 화면: ?view=join | pairs */
export function Screen() {
  const code = (useParams().code ?? "").toUpperCase();
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "pairs" ? "pairs" : "join";
  const { q } = useDashboard(code);
  const d = q.data;

  const tools = (
    <div className="tools">
      <button type="button" onClick={() => setParams({ view: view === "join" ? "pairs" : "join" })}>
        {view === "join" ? copy.screen.toPairs : copy.screen.toJoin}
      </button>
      <button
        type="button"
        onClick={() => void document.documentElement.requestFullscreen?.().catch(() => {})}
      >
        {copy.screen.fullscreen}
      </button>
      <Link to={`/admin/sessions/${code}`}>{copy.screen.back}</Link>
    </div>
  );

  if (!d) {
    return (
      <div className="screen">
        <p>{q.isError ? copy.errors.sessionNotFound : copy.loading}</p>
      </div>
    );
  }
  const N = getQuestionSet(d.session.questionSetId).questions.length;
  const count = d.participants.filter((p) => p.answers).length;
  const byId = new Map(d.participants.map((p) => [p.id, p]));

  if (view === "join") {
    return (
      <div className="screen">
        {tools}
        <div className="ov-join">
          <div className="ov-pin">
            <p className="lbl">{copy.screen.pinLabel}</p>
            <PinCode code={d.session.code} />
          </div>
          <div>
            <h2 className="d">{copy.screen.joinTitle}</h2>
            <p>{copy.screen.joinSub(N)}</p>
            <p className="host">{siteHost(d.session.siteUrl)}</p>
            <div className="count">
              <span className="n d">{count}</span>
              <span className="u">{copy.admin.joined}</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="screen">
      {tools}
      <div className="ov-res">
        <h2 className="d">{copy.screen.pairsTitle}</h2>
        {d.session.status !== "collecting" && d.groups.length ? (
          <div className="ov-grid">
            {d.groups.map((g) => (
              <div
                key={g.id}
                className="grp"
                style={{ "--k": g.memberIds.length } as React.CSSProperties}
              >
                {g.memberIds.map((id, i) => (
                  <div key={id} className={`mem c${i}`}>
                    <div className="nm">{byId.get(id)?.name ?? ""}</div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        ) : (
          <p style={{ fontSize: 24, opacity: 0.75 }}>{copy.screen.notRevealed}</p>
        )}
      </div>
    </div>
  );
}
