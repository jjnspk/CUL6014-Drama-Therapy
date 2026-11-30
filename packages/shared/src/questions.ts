export interface Axis {
  id: string;
  name: string;
  a: string;
  b: string;
}

export interface Question {
  axis: string;
  q: string;
  a: string;
  b: string;
}

export interface PersonaType {
  name: string;
  desc: string;
}

export interface QuestionSet {
  id: string;
  axes: readonly Axis[];
  questions: readonly Question[];
  types: Readonly<Record<string, PersonaType>>;
}

/**
 * 문항 세트 v1.
 * 문항을 바꿀 때는 이 세트를 고치지 말고 v2를 새로 추가한다(진행 중인 세션의 답 해석이 바뀌지 않도록).
 * 축당 문항 수는 홀수로 유지한다(동점 방지).
 */
export const QUESTION_SET: QuestionSet = {
  id: "v1",
  axes: [
    { id: "E", name: "에너지", a: "밖으로", b: "안으로" },
    { id: "R", name: "리듬", a: "계획", b: "즉흥" },
  ],
  questions: [
    { axis: "E", q: "공강 2시간이 생겼다", a: "친구 불러서 카페", b: "혼자 조용한 데서 쉬기" },
    { axis: "R", q: "과제가 나왔다", a: "나오자마자 조금씩", b: "마감 전날 몰아서" },
    { axis: "E", q: "금요일 밤", a: "약속 잡고 나간다", b: "집에서 넷플릭스" },
    { axis: "R", q: "여행 준비는", a: "시간 단위 계획표", b: "일단 가서 정하기" },
    { axis: "E", q: "주말 충전법", a: "산책이나 나들이", b: "침대와 한 몸" },
    { axis: "R", q: "머리가 제일 잘 돌아갈 때", a: "아침", b: "새벽" },
    { axis: "E", q: "팀플 첫 모임", a: "내가 먼저 말을 건다", b: "누가 말 걸 때까지 기다린다" },
    { axis: "R", q: "점심 메뉴는", a: "미리 정해 둔 곳", b: "그날 기분 따라" },
    { axis: "E", q: "안 읽은 단톡 300개", a: "바로 다 읽고 답장", b: "일단 묵혀 둔다" },
    { axis: "R", q: "시험 공부는", a: "플래너에 범위를 나눠서", b: "벼락치기로 몰입" },
  ],
  types: {
    aa: {
      name: "판을 짜는 사자",
      desc: "사람을 모으고 일정을 세우는 쪽. 모임이 굴러가는 건 대개 이 사람 덕분이에요.",
    },
    ab: {
      name: "일단 나가는 사자",
      desc: "계획보다 현장. 나가서 부딪히면서 재미를 찾아내는 쪽이에요.",
    },
    ba: {
      name: "차곡차곡 사자",
      desc: "혼자만의 시간에 조용히 쌓아 올리는 쪽. 꾸준함이 무기예요.",
    },
    bb: { name: "새벽 영감 사자", desc: "혼자 있을 때, 늦은 밤에 아이디어가 터지는 쪽이에요." },
  },
};

export const QUESTION_SETS: Readonly<Record<string, QuestionSet>> = {
  v1: QUESTION_SET,
};

export const DEFAULT_QUESTION_SET_ID = "v1";

export function getQuestionSet(id: string): QuestionSet {
  const set = QUESTION_SETS[id];
  if (!set) throw new Error(`Unknown question set: ${id}`);
  return set;
}

export function answersPattern(set: QuestionSet): RegExp {
  return new RegExp(`^[AB]{${set.questions.length}}$`);
}

export function isValidAnswers(answers: unknown, set: QuestionSet): answers is string {
  return typeof answers === "string" && answersPattern(set).test(answers);
}
