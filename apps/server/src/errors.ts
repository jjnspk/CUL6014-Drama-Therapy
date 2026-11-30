import type { ErrorCode } from "@om/shared";

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const Errors = {
  validation: (msg = "입력값이 올바르지 않아요.") => new AppError(400, "VALIDATION", msg),
  sessionNotFound: () =>
    new AppError(404, "SESSION_NOT_FOUND", "세션을 찾을 수 없어요. 코드를 다시 확인해 주세요."),
  sessionClosed: () => new AppError(409, "SESSION_CLOSED", "이미 끝난 세션이에요."),
  sessionRevealed: () =>
    new AppError(409, "SESSION_REVEALED", "매칭이 공개된 뒤에는 답을 다시 고를 수 없어요."),
  participantNotFound: () =>
    new AppError(401, "PARTICIPANT_NOT_FOUND", "참여 정보를 찾을 수 없어요. 다시 참여해 주세요."),
  alreadyMatched: () =>
    new AppError(409, "ALREADY_MATCHED", "이미 짝이 정해져서 답을 바꿀 수 없어요."),
  notMatched: () => new AppError(409, "NOT_MATCHED", "아직 짝이 정해지지 않았어요."),
  notEnough: () =>
    new AppError(409, "NOT_ENOUGH_PARTICIPANTS", "답을 낸 사람이 2명 이상이어야 매칭할 수 있어요."),
  invalidState: (msg = "지금 상태에서는 할 수 없는 동작이에요.") =>
    new AppError(409, "INVALID_STATE", msg),
  stalePreview: () =>
    new AppError(409, "STALE_PREVIEW", "더 최근 미리보기가 있어요. 화면을 새로 고쳐 주세요."),
  participantsChanged: () =>
    new AppError(
      409,
      "PARTICIPANTS_CHANGED",
      "미리보기 뒤에 참여자가 바뀌었어요. 미리보기를 다시 눌러 주세요.",
    ),
  unauthorized: () => new AppError(401, "UNAUTHORIZED", "관리자 로그인이 필요해요."),
  invalidPassword: () => new AppError(401, "INVALID_PASSWORD", "비밀번호가 달라요."),
  featureDisabled: () =>
    new AppError(403, "FEATURE_DISABLED", "이 서버에서는 꺼져 있는 기능이에요."),
  notFound: () => new AppError(404, "NOT_FOUND", "찾을 수 없어요."),
};
