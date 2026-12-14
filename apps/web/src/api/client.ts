import type {
  AdminDashboard,
  AdminSessionSummary,
  ApiError as ApiErrorBody,
  JoinResponse,
  LateMatchResponse,
  MeResponse,
  PreviewResponse,
  PublicSession,
} from "@om/shared";
import { copy } from "../copy";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(
  method: string,
  url: string,
  opts: { body?: unknown; token?: string } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch {
    throw new ApiError(0, "NETWORK", copy.errors.network);
  }
  if (res.status === 204) return undefined as T;
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    /* 본문 없음 */
  }
  if (!res.ok) {
    const err = (data as ApiErrorBody | null)?.error;
    throw new ApiError(
      res.status,
      err?.code ?? "HTTP_" + res.status,
      err?.message ?? copy.errors.generic,
    );
  }
  return data as T;
}

const enc = encodeURIComponent;

export const api = {
  session: (code: string) => request<PublicSession>("GET", `/api/sessions/${enc(code)}`),
  join: (code: string, name: string, clue: string) =>
    request<JoinResponse>("POST", `/api/sessions/${enc(code)}/participants`, {
      body: { name, clue },
    }),
  me: (code: string, token: string) =>
    request<MeResponse>("GET", `/api/sessions/${enc(code)}/me`, { token }),
  submit: (code: string, token: string, answers: string) =>
    request<{ typeKey: string }>("PUT", `/api/sessions/${enc(code)}/me/answers`, {
      token,
      body: { answers },
    }),
  clearAnswers: (code: string, token: string) =>
    request<void>("DELETE", `/api/sessions/${enc(code)}/me/answers`, { token }),
  found: (code: string, token: string) =>
    request<void>("POST", `/api/sessions/${enc(code)}/me/found`, { token }),

  admin: {
    me: () => request<{ authenticated: boolean }>("GET", "/api/admin/me"),
    login: (password: string) =>
      request<{ ok: true }>("POST", "/api/admin/login", { body: { password } }),
    logout: () => request<{ ok: true }>("POST", "/api/admin/logout"),
    sessions: () => request<AdminSessionSummary[]>("GET", "/api/admin/sessions"),
    create: (title: string) =>
      request<{ code: string }>("POST", "/api/admin/sessions", { body: { title } }),
    dashboard: (code: string) => request<AdminDashboard>("GET", `/api/admin/sessions/${enc(code)}`),
    preview: (code: string) =>
      request<PreviewResponse>("POST", `/api/admin/sessions/${enc(code)}/preview`),
    publish: (code: string, runId: string) =>
      request<unknown>("POST", `/api/admin/sessions/${enc(code)}/publish`, { body: { runId } }),
    startTimer: (code: string) =>
      request<unknown>("POST", `/api/admin/sessions/${enc(code)}/timer`),
    cancelTimer: (code: string) =>
      request<void>("DELETE", `/api/admin/sessions/${enc(code)}/timer`),
    unpublish: (code: string) =>
      request<unknown>("POST", `/api/admin/sessions/${enc(code)}/unpublish`),
    lateMatch: (code: string) =>
      request<LateMatchResponse>("POST", `/api/admin/sessions/${enc(code)}/late-match`),
    reset: (code: string) => request<unknown>("POST", `/api/admin/sessions/${enc(code)}/reset`),
    close: (code: string) => request<unknown>("POST", `/api/admin/sessions/${enc(code)}/close`),
    removeParticipant: (code: string, id: string) =>
      request<void>("DELETE", `/api/admin/sessions/${enc(code)}/participants/${enc(id)}`),
    fake: (code: string, count: number) =>
      request<{ added: number }>("POST", `/api/admin/sessions/${enc(code)}/fake`, {
        body: { count },
      }),
  },
};

/* ---------- 참여자 토큰 저장 (localStorage["om:<코드>"]) ---------- */

export interface Credentials {
  participantId: string;
  token: string;
}

const credKey = (code: string) => `om:${code}`;
const draftKey = (code: string) => `om:${code}:draft`;

function safeStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export const storage = {
  getCred(code: string): Credentials | null {
    try {
      const v = JSON.parse(safeStorage()?.getItem(credKey(code)) ?? "null") as Credentials | null;
      return v && typeof v.token === "string" && typeof v.participantId === "string" ? v : null;
    } catch {
      return null;
    }
  },
  setCred(code: string, c: Credentials) {
    safeStorage()?.setItem(credKey(code), JSON.stringify(c));
  },
  clear(code: string) {
    safeStorage()?.removeItem(credKey(code));
    safeStorage()?.removeItem(draftKey(code));
  },
  getDraft(code: string): string {
    const v = safeStorage()?.getItem(draftKey(code)) ?? "";
    return /^[AB]*$/.test(v) ? v : "";
  },
  setDraft(code: string, v: string) {
    if (v) safeStorage()?.setItem(draftKey(code), v);
    else safeStorage()?.removeItem(draftKey(code));
  },
};
