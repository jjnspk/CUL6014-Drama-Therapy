import { useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";

export type RealtimeAuth =
  { role: "participant"; code: string; token: string } | { role: "admin"; code: string };

interface Options {
  auth: RealtimeAuth | null;
  /** 서버 이벤트 이름 → 처리 함수 */
  handlers: Record<string, (payload: never) => void>;
  /** REST로 전체 상태를 다시 조회한다 */
  resync: () => void;
}

const FALLBACK_AFTER_MS = 10_000;
const POLL_MS = 5_000;

/**
 * Socket.IO 알림 수신.
 * - 연결될 때마다, 화면이 다시 보일 때마다 resync()
 * - 10초 이상 연결되지 않으면 5초마다 resync() (폴링 폴백)
 * 반환값: 지금 연결돼 있는지 (null이면 아직 시도 전)
 */
export function useRealtime({ auth, handlers, resync }: Options): boolean | null {
  const handlersRef = useRef(handlers);
  const resyncRef = useRef(resync);
  useEffect(() => {
    handlersRef.current = handlers;
    resyncRef.current = resync;
  });
  const [connected, setConnected] = useState<boolean | null>(null);
  const key = auth ? JSON.stringify(auth) : "";

  useEffect(() => {
    if (!key) return;
    const a = JSON.parse(key) as RealtimeAuth;
    const socket: Socket = io({ path: "/socket.io", auth: a, reconnectionDelayMax: 5000 });
    let disconnectedSince = Date.now();
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    socket.on("connect", () => {
      setConnected(true);
      resyncRef.current();
    });
    socket.on("disconnect", () => {
      disconnectedSince = Date.now();
      setConnected(false);
    });
    socket.on("connect_error", () => {
      setConnected(false);
      if (!socket.active) {
        // 서버가 인증을 거부함(초기화 등) → REST로 확인하고 잠시 뒤 다시 시도
        resyncRef.current();
        clearTimeout(retryTimer);
        retryTimer = setTimeout(() => socket.connect(), POLL_MS);
      }
    });
    socket.onAny((event: string, payload: unknown) => {
      const h = handlersRef.current[event] as ((p: unknown) => void) | undefined;
      h?.(payload);
    });

    const poll = setInterval(() => {
      if (!socket.connected && Date.now() - disconnectedSince >= FALLBACK_AFTER_MS)
        resyncRef.current();
    }, POLL_MS);

    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      resyncRef.current();
      if (!socket.connected) socket.connect();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onVisible);

    return () => {
      clearInterval(poll);
      clearTimeout(retryTimer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onVisible);
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [key]);

  return key ? connected : null;
}
