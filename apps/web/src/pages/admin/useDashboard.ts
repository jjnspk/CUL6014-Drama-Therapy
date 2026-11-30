import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { api } from "../../api/client";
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
  return { q, refetch, connected };
}
