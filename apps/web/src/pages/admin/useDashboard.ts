import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { api } from "../../api/client";
import { deadlineOf } from "../../components/Countdown";
import { useRealtime } from "../../realtime/useRealtime";

export function useDashboard(code: string) {
  const qc = useQueryClient();
  const key = ["admin", "dash", code];
  const q = useQuery({ queryKey: key, queryFn: () => api.admin.dashboard(code) });
  const refetch = useCallback(() => {
    void qc.invalidateQueries({ queryKey: ["admin", "dash", code] });
  }, [qc, code]);
  const connected = useRealtime({
    auth: q.data ? { role: "admin", code } : null,
    handlers: { "admin:changed": refetch, "session:state": refetch },
    resync: refetch,
  });
  /** 자동 공개 시각(이 기기 시계 기준). 타이머가 없으면 null */
  const deadline = deadlineOf(q.data?.session.revealInMs ?? null, q.dataUpdatedAt);
  return { q, refetch, connected, deadline };
}
