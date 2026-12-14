import type { MeChangedReason, SessionStateEvent, SessionStatus } from "@om/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { api, ApiError, type Credentials, storage } from "../../api/client";
import { useBanner } from "../../components/Banner";
import { deadlineOf } from "../../components/Countdown";
import { copy } from "../../copy";
import { useRealtime } from "../../realtime/useRealtime";
import { Join } from "./Join";
import { Quiz } from "./Quiz";
import { Result } from "./Result";
import { Reveal } from "./Reveal";

const noRetryOn =
  (...statuses: number[]) =>
  (count: number, err: unknown) =>
    !(err instanceof ApiError && statuses.includes(err.status)) && count < 3;

function Center({ title, note }: { title: string; note?: string }) {
  return (
    <section className="center-msg" aria-live="polite">
      <h1 className="tname d">{title}</h1>
      {note ? <p className="note">{note}</p> : null}
    </section>
  );
}

export function ParticipantPage() {
  const code = (useParams().code ?? "").toUpperCase();
  const qc = useQueryClient();
  const banner = useBanner();
  const [cred, setCred] = useState<Credentials | null>(() => storage.getCred(code));
  const [live, setLive] = useState<(SessionStateEvent & { at: number }) | null>(null);
  const versionRef = useRef(-1);
  const statusRef = useRef<SessionStatus | null>(null);

  const sessionQ = useQuery({
    queryKey: ["session", code],
    queryFn: () => api.session(code),
    retry: noRetryOn(404),
  });
  const meQ = useQuery({
    queryKey: ["me", code, cred?.token],
    queryFn: () => api.me(code, cred!.token),
    enabled: !!cred,
    retry: noRetryOn(401, 404),
  });

  // 참여 정보가 사라졌으면(초기화·삭제) 저장값을 지우고 참여 화면으로
  useEffect(() => {
    const e = meQ.error;
    if (e instanceof ApiError && (e.status === 401 || e.status === 404)) {
      storage.clear(code);
      setCred(null);
      setLive(null);
    }
  }, [meQ.error, code]);

  useEffect(() => {
    if (!meQ.data) return;
    statusRef.current = meQ.data.session.status;
    if (meQ.data.session.version > versionRef.current)
      versionRef.current = meQ.data.session.version;
  }, [meQ.data]);

  useEffect(() => {
    document.title = sessionQ.data ? `${sessionQ.data.title} · ${copy.appTitle}` : copy.appTitle;
  }, [sessionQ.data]);

  const resync = useCallback(() => {
    void qc.invalidateQueries({ queryKey: ["me", code] });
  }, [qc, code]);

  const connected = useRealtime({
    auth: cred ? { role: "participant", code, token: cred.token } : null,
    handlers: {
      "session:state": (p: SessionStateEvent) => {
        const at = Date.now();
        setLive((cur) => (!cur || p.version >= cur.version ? { ...p, at } : cur));
        if (p.version > versionRef.current) {
          versionRef.current = p.version;
          // 인원·타이머는 이벤트 값으로 충분하다. 누가 들어올 때마다 모두가 다시 조회하면 요청이 인원의 제곱으로 는다
          if (p.status !== statusRef.current) resync();
        }
      },
      "me:changed": (_p: { reason: MeChangedReason }) => resync(),
    },
    resync,
  });

  const content = (() => {
    if (sessionQ.error instanceof ApiError && sessionQ.error.status === 404) {
      return <Center title={copy.errors.sessionNotFound} note={copy.errors.sessionNotFoundNote} />;
    }
    const session = sessionQ.data;
    if (!session) return <Center title={sessionQ.isError ? copy.errors.network : copy.loading} />;
    const set = session.questionSet;

    if (!cred) {
      if (session.status === "closed")
        return <Center title={copy.closed.title} note={copy.closed.note} />;
      return (
        <Join
          code={code}
          n={set.questions.length}
          onJoined={(c) => {
            storage.setCred(code, c);
            storage.setDraft(code, "");
            setCred(c);
          }}
        />
      );
    }

    const me = meQ.data;
    if (!me) return <Center title={meQ.isError ? copy.errors.network : copy.loading} />;
    const status = me.session.status;
    const now =
      live && live.version >= me.session.version ? live : { ...me.session, at: meQ.dataUpdatedAt };
    const liveCount = now.participantCount;
    const deadline = now.status === "collecting" ? deadlineOf(now.revealInMs, now.at) : null;

    if (me.match) {
      return (
        <Reveal
          me={me}
          set={set}
          onFound={async () => {
            try {
              await api.found(code, cred.token);
            } catch (err) {
              banner(err instanceof ApiError ? err.message : copy.errors.generic, true);
            }
            await qc.invalidateQueries({ queryKey: ["me", code] });
          }}
        />
      );
    }
    if (status === "closed") return <Center title={copy.closed.title} note={copy.closed.note} />;
    if (!me.participant.answers) {
      return (
        <Quiz
          code={code}
          token={cred.token}
          name={me.participant.name}
          set={set}
          deadline={deadline}
          onSubmitted={() => void qc.invalidateQueries({ queryKey: ["me", code] })}
          onConflict={(msg) => {
            banner(msg, true);
            resync();
          }}
        />
      );
    }
    return (
      <Result
        name={me.participant.name}
        answers={me.participant.answers}
        set={set}
        unmatched={status === "revealed"}
        liveCount={liveCount}
        deadline={deadline}
        canRedo={status === "collecting"}
        onRedo={async () => {
          try {
            await api.clearAnswers(code, cred.token);
            storage.setDraft(code, "");
          } catch (err) {
            banner(err instanceof ApiError ? err.message : copy.errors.generic, true);
          }
          await qc.invalidateQueries({ queryKey: ["me", code] });
        }}
      />
    );
  })();

  return (
    <main className="app">
      {connected === false ? (
        <div className="conn" role="status">
          {copy.errors.reconnecting}
        </div>
      ) : null}
      {content}
    </main>
  );
}
