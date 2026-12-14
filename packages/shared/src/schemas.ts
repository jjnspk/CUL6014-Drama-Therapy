import { z } from "zod";
import type { QuestionSet } from "./questions";

/* ---------------- 요청 ---------------- */

export const NAME_MAX = 12;
export const CLUE_MAX = 30;
export const TITLE_MAX = 60;

export const joinBodySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "이름을 입력해 주세요.")
    .max(NAME_MAX, `이름은 ${NAME_MAX}자까지 쓸 수 있어요.`),
  clue: z
    .string()
    .trim()
    .max(CLUE_MAX, `특징은 ${CLUE_MAX}자까지 쓸 수 있어요.`)
    .optional()
    .default(""),
});
export type JoinBody = z.input<typeof joinBodySchema>;

export const answersBodySchema = z.object({
  answers: z.string().regex(/^[AB]+$/, "답은 A와 B로만 이뤄져야 해요."),
});
export type AnswersBody = z.infer<typeof answersBodySchema>;

export function answersBodySchemaFor(set: QuestionSet) {
  const n = set.questions.length;
  return z.object({
    answers: z.string().regex(new RegExp(`^[AB]{${n}}$`), `답은 A/B ${n}개여야 해요.`),
  });
}

export const loginBodySchema = z.object({ password: z.string().min(1).max(200) });
export const createSessionBodySchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "제목을 입력해 주세요.")
    .max(TITLE_MAX, `제목은 ${TITLE_MAX}자까지 쓸 수 있어요.`),
});
export const publishBodySchema = z.object({ runId: z.uuid() });
export const fakeBodySchema = z.object({ count: z.number().int().min(1).max(60) });
export const sessionCodeSchema = z
  .string()
  .regex(/^[A-Za-z0-9]{4,8}$/)
  .transform((s) => s.toUpperCase());

/* ---------------- 응답 ---------------- */

export const SESSION_STATUSES = ["collecting", "revealed", "closed"] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

export interface ApiError {
  error: { code: ErrorCode; message: string };
}

export type ErrorCode =
  | "VALIDATION"
  | "SESSION_NOT_FOUND"
  | "SESSION_CLOSED"
  | "SESSION_REVEALED"
  | "PARTICIPANT_NOT_FOUND"
  | "ALREADY_MATCHED"
  | "NOT_MATCHED"
  | "NOT_ENOUGH_PARTICIPANTS"
  | "INVALID_STATE"
  | "STALE_PREVIEW"
  | "PARTICIPANTS_CHANGED"
  | "UNAUTHORIZED"
  | "INVALID_PASSWORD"
  | "FEATURE_DISABLED"
  | "NOT_FOUND"
  | "RATE_LIMITED"
  | "INTERNAL";

export interface PublicSession {
  code: string;
  title: string;
  status: SessionStatus;
  questionSet: QuestionSet;
  participantCount: number;
  version: number;
}

export interface JoinResponse {
  participantId: string;
  token: string;
}

export interface Partner {
  id: string;
  name: string;
  clue: string;
  answers: string | null;
  typeKey: string | null;
  distance: number | null;
}

export interface MeResponse {
  participant: {
    id: string;
    name: string;
    clue: string;
    answers: string | null;
    typeKey: string | null;
    found: boolean;
  };
  session: SessionStateEvent;
  match: { partners: Partner[] } | null;
}

export interface SessionStateEvent {
  status: SessionStatus;
  participantCount: number;
  version: number;
  /** 자동 공개까지 남은 시간(ms). 타이머가 없으면 null. 기기 시계가 달라도 맞도록 시각 대신 남은 시간을 보낸다 */
  revealInMs: number | null;
}

export type MeChangedReason = "matched" | "unmatched" | "removed";

export interface AdminSessionSummary {
  code: string;
  title: string;
  status: SessionStatus;
  participantCount: number;
  createdAt: string;
}

export interface AdminParticipant {
  id: string;
  name: string;
  clue: string;
  answers: string | null;
  typeKey: string | null;
  groupId: string | null;
  found: boolean;
  isFake: boolean;
  submittedAt: string | null;
}

export interface AdminDashboard {
  session: {
    code: string;
    title: string;
    status: SessionStatus;
    /** 참여자가 들어올 사이트 주소(끝 / 없음) */
    siteUrl: string;
    joinUrl: string;
    questionSetId: string;
    version: number;
    /** 자동 공개까지 남은 시간(ms). 타이머가 없으면 null */
    revealInMs: number | null;
  };
  /** 타이머를 시작하면 몇 초 뒤에 공개하는지 */
  revealTimerSeconds: number;
  participants: AdminParticipant[];
  groups: { id: string; memberIds: string[]; score: number }[];
  latestPreview: {
    runId: string;
    groups: string[][];
    stats: { avg: number; min: number; count: number };
    stale: boolean;
  } | null;
  unmatchedCount: number;
  features: { fakeParticipants: boolean };
}

export interface PreviewResponse {
  runId: string;
  groups: string[][];
  stats: { avg: number; min: number; count: number };
}

export interface LateMatchResponse {
  addedGroups: number;
  attached: boolean;
}
