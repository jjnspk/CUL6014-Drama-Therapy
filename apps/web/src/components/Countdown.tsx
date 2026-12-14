import { useSyncExternalStore } from "react";

const tick = (cb: () => void) => {
  const id = setInterval(cb, 250);
  return () => clearInterval(id);
};

/** 남은 시간을 m:ss로 보여 준다. deadline은 이 기기 시계 기준(ms) */
export function Countdown({ deadline }: { deadline: number }) {
  const sec = useSyncExternalStore(tick, () =>
    Math.max(0, Math.ceil((deadline - Date.now()) / 1000)),
  );
  return (
    <span className={`countdown${sec <= 30 ? " soon" : ""}`} role="timer">
      {Math.floor(sec / 60)}:{String(sec % 60).padStart(2, "0")}
    </span>
  );
}

/** 서버가 알려 준 남은 시간을 받은 시각에 더해 이 기기 시계 기준 마감으로 바꾼다 */
export function deadlineOf(revealInMs: number | null, receivedAt: number): number | null {
  return revealInMs === null ? null : receivedAt + revealInMs;
}
