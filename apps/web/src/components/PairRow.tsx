import { CodeStrip } from "./CodeStrip";
import { copy } from "../copy";

export interface Member {
  id: string;
  name: string;
  answers: string | null;
  found?: boolean;
}

export function PairRow({
  members,
  score,
  n,
  showFound,
}: {
  members: Member[];
  score: number;
  n: number;
  showFound: boolean;
}) {
  return (
    <div className="grp" style={{ "--k": members.length } as React.CSSProperties}>
      {members.map((m, i) => (
        <div key={m.id} className={`mem c${i}`}>
          <div className="nm">{m.name}</div>
          {m.answers ? <CodeStrip answers={m.answers} n={n} variant="mini" /> : null}
          {showFound && m.found ? <div className="found">{copy.admin.met}</div> : null}
        </div>
      ))}
      <div className="dist">
        <div>
          <b>
            {score}/{n}
          </b>
          {members.length > 2 ? copy.admin.trioMin : copy.admin.diffWord}
        </div>
      </div>
    </div>
  );
}
