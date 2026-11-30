# 정반대 짝 매칭 웹앱 — 개발 설계 문서

> 이 문서는 Claude Code에 넣어 구현을 진행하기 위한 설계 문서다.
> 기존 프로토타입 `index.html`(단일 파일, 데모 모드)은 **화면 흐름과 디자인의 기준**으로만 쓰고, 코드는 이 문서의 구조대로 새로 만든다.

---

## 0. 요약

| 항목 | 결정 |
|---|---|
| 목적 | 10~40명이 각자 휴대폰으로 웹 링크에 접속해 밸런스 게임 10문항에 답하면, 관리자가 답이 가장 많이 갈리는 사람끼리 짝을 지어 공개한다. |
| 형태 | 모바일 웹(설치 없음, 로그인 없음). 참여자는 QR/링크로 접속한다. |
| 구성 | Node.js 단일 서비스(API + 실시간 푸시 + 정적 파일 제공) + PostgreSQL |
| 스택 | TypeScript, Fastify, Socket.IO, Drizzle ORM, React(Vite), pnpm workspace |
| DB | PostgreSQL (운영: Neon 무료 플랜 / 로컬: Docker Postgres / 테스트: PGlite) |
| 배포 | Render Web Service(Docker) + Neon. 대체 경로: 노트북에서 Docker 실행 + Cloudflare Quick Tunnel |
| 실시간 | Socket.IO는 서버 → 클라이언트 알림 전용. 데이터 변경은 전부 REST로 한다. |

---

## 1. 범위

### 1.1 기능 요구사항

**참여자 (휴대폰 브라우저)**
- P1. `https://<도메인>/s/<세션코드>`로 접속해 이름(필수, 1~12자)과 나를 알아볼 특징(선택, 30자)을 입력하고 참여한다.
- P2. 밸런스 게임 10문항에 한 문항씩 답한다. 이전 문항으로 돌아갈 수 있다. 마지막 문항에 답하면 자동 제출된다.
- P3. 제출 후 성향 유형, 답 코드(10칸), 축별 점수와 '지금 N명 참여 중'을 본다.
- P4. 매칭이 공개되기 전에는 답을 다시 고를 수 있다.
- P5. 매칭이 공개되면 **새로고침 없이** 짝의 이름·특징·유형, 서로 다른 문항 목록이 나타난다.
- P6. '짝을 찾았어요' 버튼으로 만남을 표시한다.
- P7. 새로고침하거나 브라우저를 닫았다가 다시 열어도 같은 기기에서는 상태가 유지된다.
- P8. 공개 뒤에 들어온 참여자는 '아직 짝이 정해지지 않았어요' 화면에서 기다리고, 추가 매칭이 되면 짝이 나타난다.

**관리자 (노트북 + 프로젝터)**
- A1. 비밀번호로 로그인한다.
- A2. 세션을 만들고(제목 입력) 짧은 세션 코드와 참여 QR을 받는다.
- A3. 참여자 목록(이름, 특징, 답 코드, 유형, 만남 여부)을 실시간으로 본다. 참여자를 삭제할 수 있다.
- A4. **매칭 미리보기**: 매칭을 계산해 그룹 목록과 통계(평균 차이, 최소 차이)를 본다. 참여자에게는 보이지 않는다. 다시 누르면 다른 조합을 계산한다.
- A5. **결과 공개**: 미리보기 결과를 확정해 참여자에게 공개한다.
- A6. **공개 취소**: 공개를 되돌린다(매칭 삭제, 수집 상태로 복귀).
- A7. **추가 매칭**: 공개 뒤에 들어온 미매칭 참여자를 매칭한다. 1명이면 기존 짝에 붙여 3인조로 만든다.
- A8. **세션 초기화**: 참여자와 매칭을 모두 지운다. 기존 참여자 화면은 시작 화면으로 돌아간다.
- A9. **프로젝터 화면**: (a) 큰 QR + 실시간 인원수, (b) 공개된 짝 목록을 크게 보여 준다.
- A10. **가상 참여자 추가**(리허설용, 환경변수로 켜고 끔).

### 1.2 비기능 요구사항

| 항목 | 기준 |
|---|---|
| 동시 사용자 | 세션당 최대 60명(목표 40명) + 관리자 화면 2개 |
| 응답 시간 | API p95 < 300ms(워밍업된 서버 기준), 매칭 계산 40명 < 200ms |
| 실시간 반영 | 공개 버튼 → 참여자 화면 반영 2초 이내 |
| 복원력 | 서버 재시작, 폰 화면 꺼짐, 네트워크 끊김 뒤 재접속 시 상태가 서버 데이터로 복구된다 |
| 브라우저 | iOS Safari 16+, Android Chrome 최근 2개 버전, 데스크톱 Chrome/Edge |
| 보안 | 참여자는 자기 데이터와 자기 짝 정보만 읽는다. 관리자 API는 인증 필수. HTTPS 전용 |
| 개인정보 | 저장 항목은 이름·특징·답뿐이다. 행사 후 세션 단위로 삭제한다 |

### 1.3 범위 밖

참여자 회원가입, 여러 관리자 계정, 다국어, 네이티브 앱, 참여자 간 채팅, 통계 대시보드.

---

## 2. 아키텍처

```
[휴대폰 브라우저 x 40]          [관리자 노트북]        [프로젝터]
   React SPA (/s/:code)       React SPA (/admin)     (/admin/.../screen)
        │  REST (fetch)  +  Socket.IO (알림 수신)          │
        └──────────────────────┬──────────────────────────┘
                               ▼
              ┌────────────────────────────────────┐
              │  Node.js 서비스 (단일 프로세스)       │
              │  Fastify  ── REST API /api/*        │
              │  Socket.IO ── 실시간 알림            │
              │  @fastify/static ── web 빌드 제공    │
              │  shared/matching ── 매칭 계산        │
              └───────────────┬────────────────────┘
                              ▼
                   PostgreSQL (Neon / Docker)
```

### 2.1 설계 원칙
1. **DB가 유일한 진실의 원천이다.** 서버 메모리에는 상태를 두지 않는다(Socket.IO 연결 정보만). 재시작해도 잃는 것이 없다.
2. **쓰기는 REST, 알림은 Socket.IO.** 소켓 이벤트에는 "바뀌었다"는 신호와 최소 정보만 담고, 클라이언트는 REST로 다시 조회한다. 재접속 시에도 REST 재조회로 동기화한다.
3. **짝 정보는 브로드캐스트하지 않는다.** 공개 시 세션 방에는 상태 변경만 알리고, 각 참여자는 인증된 `GET /me`로 자기 짝만 받는다.
4. **매칭 로직은 순수 함수**(`packages/shared/matching.ts`)로 분리해 단위 테스트한다.

### 2.2 실시간 전송으로 Socket.IO를 고른 이유
- SSE가 더 단순하지만, 대체 배포 경로인 Cloudflare Quick Tunnel이 SSE를 지원하지 않는다. Socket.IO는 WebSocket이 막히면 HTTP long-polling으로 자동 전환되고 재연결을 내장한다.
- 소켓이 완전히 실패해도 동작하도록 클라이언트는 **5초 주기 폴링 폴백**을 둔다(소켓 미연결 상태가 10초 이상일 때만).

---

## 3. 저장소 구조

```
opposite-match/
├─ apps/
│  ├─ server/
│  │  ├─ src/
│  │  │  ├─ index.ts            # 진입점: buildApp() + listen
│  │  │  ├─ app.ts              # buildApp(): Fastify 인스턴스 구성 (테스트에서 재사용)
│  │  │  ├─ env.ts              # 환경변수 파싱(zod)
│  │  │  ├─ db/
│  │  │  │  ├─ schema.ts        # Drizzle 스키마
│  │  │  │  ├─ client.ts        # 연결 (postgres.js / PGlite 선택)
│  │  │  │  └─ migrate.ts       # 시작 시 마이그레이션 실행
│  │  │  ├─ auth/
│  │  │  │  ├─ admin.ts         # 로그인, 서명 쿠키 검증
│  │  │  │  └─ participant.ts   # Bearer 토큰 검증
│  │  │  ├─ routes/
│  │  │  │  ├─ public.ts        # 참여자 API
│  │  │  │  ├─ admin.ts         # 관리자 API
│  │  │  │  └─ health.ts
│  │  │  ├─ services/
│  │  │  │  ├─ sessions.ts
│  │  │  │  ├─ participants.ts
│  │  │  │  └─ matching.ts      # DB ↔ shared/matching 연결, 트랜잭션
│  │  │  ├─ realtime.ts         # Socket.IO 설정, 방, emit 헬퍼
│  │  │  └─ errors.ts           # AppError, 에러 코드
│  │  ├─ drizzle/               # 생성된 마이그레이션 SQL
│  │  ├─ test/                  # API 통합 테스트
│  │  └─ drizzle.config.ts
│  └─ web/
│     ├─ index.html
│     └─ src/
│        ├─ main.tsx, router.tsx
│        ├─ api/                # fetch 래퍼, TanStack Query 훅
│        ├─ realtime/           # socket.io-client 연결 훅
│        ├─ pages/participant/  # Join, Quiz, Result, Reveal
│        ├─ pages/admin/        # Login, Sessions, Dashboard, Screen
│        ├─ components/         # CodeStrip, AxisMeter, PairRow, QrCode ...
│        ├─ copy.ts             # 화면 문구 모음(한국어)
│        └─ styles/             # tokens.css, global.css
├─ packages/
│  └─ shared/
│     ├─ questions.ts           # 문항 세트(v1), 축, 유형
│     ├─ scoring.ts             # 답 → 유형/축 점수
│     ├─ matching.ts            # 매칭 알고리즘(순수 함수)
│     ├─ schemas.ts             # zod 스키마(요청/응답)
│     └─ index.ts
├─ e2e/                         # Playwright
├─ scripts/
│  ├─ purge.ts                  # 오래된 세션 삭제
│  └─ loadtest.ts               # 동시 접속 시뮬레이션
├─ Dockerfile
├─ docker-compose.yml           # 로컬 Postgres + 앱
├─ render.yaml                  # Render Blueprint
├─ .env.example
├─ .github/workflows/ci.yml
├─ pnpm-workspace.yaml
└─ package.json
```

### 3.1 주요 의존성

| 영역 | 패키지 |
|---|---|
| 서버 | `fastify`, `@fastify/static`, `@fastify/cookie`, `@fastify/rate-limit`, `@fastify/helmet`, `socket.io`, `drizzle-orm`, `postgres`, `zod`, `pino`(Fastify 내장) |
| DB 도구 | `drizzle-kit`, `@electric-sql/pglite`(테스트) |
| 웹 | `react`, `react-dom`, `react-router-dom`, `@tanstack/react-query`, `socket.io-client`, `qrcode` |
| 공통 | `typescript`, `tsx`(개발 실행), `tsup`(서버 번들), `vite`, `vitest`, `@playwright/test`, `eslint`, `prettier` |

런타임은 Node.js 현재 LTS를 쓴다. 이 목록 밖의 의존성은 꼭 필요할 때만 추가한다.

---

## 4. 도메인 모델

### 4.1 문항 세트 (`packages/shared/questions.ts`)

```ts
export const QUESTION_SET = {
  id: "v1",
  axes: [
    { id: "E", name: "에너지", a: "밖으로", b: "안으로" },
    { id: "R", name: "리듬",   a: "계획",   b: "즉흥" },
  ],
  questions: [
    { axis: "E", q: "공강 2시간이 생겼다",      a: "친구 불러서 카페",       b: "혼자 조용한 데서 쉬기" },
    { axis: "R", q: "과제가 나왔다",            a: "나오자마자 조금씩",      b: "마감 전날 몰아서" },
    { axis: "E", q: "금요일 밤",                a: "약속 잡고 나간다",       b: "집에서 넷플릭스" },
    { axis: "R", q: "여행 준비는",              a: "시간 단위 계획표",       b: "일단 가서 정하기" },
    { axis: "E", q: "주말 충전법",              a: "산책이나 나들이",        b: "침대와 한 몸" },
    { axis: "R", q: "머리가 제일 잘 돌아갈 때", a: "아침",                   b: "새벽" },
    { axis: "E", q: "팀플 첫 모임",             a: "내가 먼저 말을 건다",    b: "누가 말 걸 때까지 기다린다" },
    { axis: "R", q: "점심 메뉴는",              a: "미리 정해 둔 곳",        b: "그날 기분 따라" },
    { axis: "E", q: "안 읽은 단톡 300개",       a: "바로 다 읽고 답장",      b: "일단 묵혀 둔다" },
    { axis: "R", q: "시험 공부는",              a: "플래너에 범위를 나눠서", b: "벼락치기로 몰입" },
  ],
  types: {
    aa: { name: "판을 짜는 사자",   desc: "사람을 모으고 일정을 세우는 쪽. 모임이 굴러가는 건 대개 이 사람 덕분이에요." },
    ab: { name: "일단 나가는 사자", desc: "계획보다 현장. 나가서 부딪히면서 재미를 찾아내는 쪽이에요." },
    ba: { name: "차곡차곡 사자",    desc: "혼자만의 시간에 조용히 쌓아 올리는 쪽. 꾸준함이 무기예요." },
    bb: { name: "새벽 영감 사자",   desc: "혼자 있을 때, 늦은 밤에 아이디어가 터지는 쪽이에요." },
  },
} as const;
```

- 답은 문항 순서대로 `"A"`(위 선택지) / `"B"`(아래 선택지)를 이어 붙인 문자열이다. 예: `"ABBAABABBA"`.
- 검증 정규식: `^[AB]{N}$` (N = 문항 수).
- 세션은 `question_set_id`를 저장한다. 문항을 바꿀 때는 기존 세트를 수정하지 말고 `v2`를 추가한다.

### 4.2 성향 판정 (`scoring.ts`)
- 축마다 해당 축 문항에서 A를 고른 수 `a`와 문항 수 `n`을 센다.
- `2a >= n`이면 그 축은 `a`, 아니면 `b`. 축 순서대로 이어 붙인 값(`"ab"` 등)이 유형 키다.
- 축당 문항 수를 홀수로 유지해 동점이 생기지 않게 한다(v1은 축당 5문항).

### 4.3 상태 머신 (세션)

```
            preview(여러 번)          publish
 collecting ───────────────▶ collecting ─────────▶ revealed ──┐
     ▲                                               │  late-match (상태 유지)
     │                unpublish                      │◀────────┘
     └───────────────────────────────────────────────┘
 어느 상태든 ── reset ──▶ collecting (참여자·매칭 전부 삭제)
 어느 상태든 ── close ──▶ closed (참여·수정 불가, 조회만)
```

| 동작 | 허용 상태 |
|---|---|
| 참여(join) | collecting, revealed |
| 답 제출 | collecting, revealed(미매칭인 경우만) |
| 답 다시 고르기 | collecting |
| 짝 찾음 표시 | revealed(매칭된 경우만) |
| 미리보기 / 공개 | collecting |
| 추가 매칭 / 공개 취소 | revealed |

---

## 5. 데이터베이스 스키마 (PostgreSQL)

```sql
CREATE TABLE sessions (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code             varchar(8)  NOT NULL UNIQUE,         -- URL용, 예: 'K7QM'
  title            varchar(60) NOT NULL,
  status           varchar(12) NOT NULL DEFAULT 'collecting'
                   CHECK (status IN ('collecting','revealed','closed')),
  question_set_id  varchar(16) NOT NULL DEFAULT 'v1',
  version          integer     NOT NULL DEFAULT 0,       -- 상태가 바뀔 때마다 +1 (실시간 이벤트용)
  created_at       timestamptz NOT NULL DEFAULT now(),
  revealed_at      timestamptz,
  closed_at        timestamptz
);

CREATE TABLE match_runs (                                -- 미리보기·공개·추가매칭 기록
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id            uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  kind                  varchar(10) NOT NULL CHECK (kind IN ('preview','late')),
  participant_set_hash  char(64) NOT NULL,                -- 계산 당시 참여자 id 집합의 sha256
  groups                jsonb NOT NULL,                   -- [["pid","pid"],["pid","pid","pid"]]
  stats                 jsonb NOT NULL,                   -- {avg, min, count}
  algorithm_version     varchar(32) NOT NULL,
  seed                  bigint NOT NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  published_at          timestamptz
);

CREATE TABLE match_groups (                              -- 공개된 그룹만 저장
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id  uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  run_id      uuid NOT NULL REFERENCES match_runs(id) ON DELETE CASCADE,
  score       smallint NOT NULL,                         -- 그룹 내 최소 차이
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE participants (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id    uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  name          varchar(20) NOT NULL,
  clue          varchar(40) NOT NULL DEFAULT '',
  answers       varchar(32),                             -- 제출 전 NULL
  type_key      varchar(8),
  token_hash    char(64) NOT NULL,                       -- sha256(참여자 토큰)
  group_id      uuid REFERENCES match_groups(id) ON DELETE SET NULL,
  is_fake       boolean NOT NULL DEFAULT false,
  submitted_at  timestamptz,
  found_at      timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX participants_session_idx ON participants(session_id);
CREATE INDEX participants_group_idx   ON participants(group_id);
CREATE UNIQUE INDEX participants_token_idx ON participants(token_hash);
```

- 짝 관계는 `participants.group_id`로 표현한다. 같은 `group_id`를 가진 사람이 서로의 짝이다.
- 세션 코드: 혼동 문자(0/O, 1/I/L)를 뺀 대문자·숫자 4자. 충돌 시 재생성한다.
- Drizzle 스키마(`db/schema.ts`)를 기준으로 `drizzle-kit generate`로 마이그레이션 SQL을 만들고 저장소에 커밋한다.

---

## 6. 인증

### 6.1 참여자
- 참여 시 서버가 32바이트 무작위 토큰을 만들어 응답으로 한 번만 돌려주고, DB에는 `sha256(token)`만 저장한다.
- 클라이언트는 `localStorage["om:<세션코드>"] = { participantId, token }`으로 보관한다.
- 이후 요청: `Authorization: Bearer <token>`. 토큰은 해당 세션의 해당 참여자에게만 유효하다.
- 세션 초기화나 관리자 삭제로 참여자 행이 사라지면 `401 PARTICIPANT_NOT_FOUND` → 클라이언트는 저장값을 지우고 참여 화면으로 이동한다.

### 6.2 관리자
- 환경변수 `ADMIN_PASSWORD` 하나로 로그인한다(`POST /api/admin/login`). 비교는 timing-safe로 한다.
- 성공 시 `SESSION_SECRET`으로 서명한 httpOnly 쿠키 `om_admin`(만료 12시간, `Secure`, `SameSite=Lax`)을 발급한다.
- `/api/admin/*`과 관리자 소켓 연결은 이 쿠키를 검증한다.
- 로그인 시도는 IP당 분당 10회로 제한한다.

### 6.3 요청 제한 주의
강의실 참여자들은 같은 Wi-Fi(같은 공인 IP)로 접속할 수 있다. IP 기준 제한은 넉넉하게 둔다.
- 전체: IP당 분당 600회
- 참여(join): IP당 분당 120회
- 관리자 로그인: IP당 분당 10회

---

## 7. REST API

- 기본 경로 `/api`, JSON. 요청·응답 스키마는 `packages/shared/schemas.ts`의 zod로 정의하고 서버·웹이 함께 쓴다.
- 에러 형식: `{ "error": { "code": "PARTICIPANTS_CHANGED", "message": "사람이 읽을 수 있는 한국어 설명" } }`

### 7.1 참여자 API

| 메서드·경로 | 인증 | 설명 |
|---|---|---|
| `GET /api/sessions/:code` | 없음 | 세션 공개 정보 |
| `POST /api/sessions/:code/participants` | 없음 | 참여 |
| `GET /api/sessions/:code/me` | 참여자 | 내 상태 + 짝 정보 |
| `PUT /api/sessions/:code/me/answers` | 참여자 | 답 제출 |
| `DELETE /api/sessions/:code/me/answers` | 참여자 | 답 다시 고르기 |
| `POST /api/sessions/:code/me/found` | 참여자 | 짝 찾음 표시 |

**`GET /api/sessions/:code`** → 200
```json
{ "code": "K7QM", "title": "예술로 마음 열기", "status": "collecting",
  "questionSet": { "...": "QUESTION_SET v1 전체" }, "participantCount": 23 }
```
`participantCount`는 답을 제출한 사람 수다.

**`POST /api/sessions/:code/participants`** `{ "name": "박준서", "clue": "회색 후드티" }` → 201
```json
{ "participantId": "uuid", "token": "base64url..." }
```
오류: `404 SESSION_NOT_FOUND`, `409 SESSION_CLOSED`, `400 VALIDATION`.

**`GET /api/sessions/:code/me`** → 200
```json
{
  "participant": { "id": "uuid", "name": "박준서", "clue": "회색 후드티",
                   "answers": "ABBAABABBA", "typeKey": "ab", "found": false },
  "session": { "status": "revealed", "participantCount": 31 },
  "match": {
    "partners": [
      { "id": "uuid", "name": "김하늘", "clue": "빨간 목도리",
        "answers": "BAABBABAAB", "typeKey": "ba", "distance": 10 }
    ]
  }
}
```
- `answers`가 `null`이면 아직 제출 전이다.
- `match`는 `status = revealed`이고 그룹이 있을 때만 들어가고, 아니면 `null`이다.
- 짝 정보는 같은 그룹 사람만 담는다.

**`PUT /api/sessions/:code/me/answers`** `{ "answers": "ABBAABABBA" }` → 200 `{ "typeKey": "ab" }`
오류: `400 VALIDATION`, `409 ALREADY_MATCHED`(매칭된 뒤 변경 시도), `409 SESSION_CLOSED`.

**`DELETE /api/sessions/:code/me/answers`** → 204. `collecting`에서만 허용(`409 SESSION_REVEALED`).

**`POST /api/sessions/:code/me/found`** → 204. 멱등이다. 매칭되지 않았으면 `409 NOT_MATCHED`.

### 7.2 관리자 API

| 메서드·경로 | 설명 |
|---|---|
| `POST /api/admin/login` `{password}` | 쿠키 발급 |
| `POST /api/admin/logout` | 쿠키 삭제 |
| `GET /api/admin/sessions` | 세션 목록 |
| `POST /api/admin/sessions` `{title}` | 세션 생성 → `{code, ...}` |
| `GET /api/admin/sessions/:code` | 대시보드 데이터 |
| `POST /api/admin/sessions/:code/preview` | 매칭 계산(공개 안 함) |
| `POST /api/admin/sessions/:code/publish` `{runId}` | 미리보기 확정·공개 |
| `POST /api/admin/sessions/:code/unpublish` | 공개 취소 |
| `POST /api/admin/sessions/:code/late-match` | 미매칭 참여자 추가 매칭 |
| `POST /api/admin/sessions/:code/reset` | 참여자·매칭 전부 삭제 |
| `POST /api/admin/sessions/:code/close` | 세션 종료 |
| `DELETE /api/admin/sessions/:code/participants/:id` | 참여자 삭제 |
| `POST /api/admin/sessions/:code/fake` `{count}` | 가상 참여자 추가(`ENABLE_FAKE_PARTICIPANTS=true`일 때만) |

**`GET /api/admin/sessions/:code`** → 200
```json
{
  "session": { "code": "K7QM", "title": "...", "status": "revealed", "joinUrl": "https://.../s/K7QM" },
  "participants": [
    { "id": "uuid", "name": "박준서", "clue": "...", "answers": "ABBAABABBA",
      "typeKey": "ab", "groupId": "uuid|null", "found": true, "isFake": false, "submittedAt": "..." }
  ],
  "groups": [ { "id": "uuid", "memberIds": ["uuid","uuid"], "score": 9 } ],
  "latestPreview": { "runId": "uuid", "groups": [["uuid","uuid"]], "stats": { "avg": 7.6, "min": 6, "count": 15 },
                     "stale": false },
  "unmatchedCount": 0
}
```
`stale`은 미리보기 이후 제출 참여자 집합이 바뀌었는지를 나타낸다(현재 집합 해시 ≠ run의 해시).

**`POST .../preview`** → 200 `{ runId, groups, stats }`
- 대상: 답을 제출한 참여자 전원. 2명 미만이면 `409 NOT_ENOUGH_PARTICIPANTS`.
- `match_runs`에 `kind='preview'`로 저장한다. 호출할 때마다 새 seed로 계산한다.

**`POST .../publish` `{ runId }`** → 200. 트랜잭션으로 처리한다.
1. `SELECT ... FROM sessions WHERE code = $1 FOR UPDATE` → `collecting`이 아니면 `409 INVALID_STATE`.
2. run이 이 세션의 가장 최근 preview인지 확인한다. 아니면 `409 STALE_PREVIEW`.
3. 현재 제출 참여자 집합의 해시가 run의 해시와 다르면 `409 PARTICIPANTS_CHANGED`.
4. 그룹마다 `match_groups` 행을 만들고 `participants.group_id`를 갱신한다.
5. 세션을 `revealed`로 바꾸고 `revealed_at`, run의 `published_at`을 기록한다.
6. 커밋 후 실시간 이벤트를 보낸다.

같은 runId로 다시 호출하면(더블클릭) 이미 공개된 상태이므로 `409 INVALID_STATE`를 돌려주고, 웹은 이를 성공처럼 처리한다.

**`POST .../unpublish`** → 200. 세션의 `match_groups`를 삭제하고(`group_id`는 `SET NULL`), `found_at`을 비우고, `collecting`으로 되돌린다.

**`POST .../late-match`** → 200 `{ addedGroups, attached }`
- 미매칭 제출자 집합을 U라 한다. |U| = 0이면 변화 없이 200.
- |U| = 1이면 `attachBest`(8.4)로 기존 2인 그룹 중 하나에 붙이고 그 그룹의 `score`를 다시 계산한다.
- |U| ≥ 2이면 U만으로 `solve`를 돌려 새 그룹을 추가한다(`kind='late'` run 기록).

**`POST .../reset`** → 200. 세션의 participants, match_groups, match_runs를 삭제하고 `collecting`으로 되돌린다.

---

## 8. 매칭 알고리즘 (`packages/shared/matching.ts`)

### 8.1 정의
- 두 사람의 **차이** `d(a,b)` = 답 문자열의 해밍 거리(0~N).
- 그룹 점수 = 그룹 안 모든 쌍의 `d` 중 최솟값(2인이면 그 둘의 `d`).
- 매칭 결과의 평가 벡터 = 그룹 점수들을 오름차순 정렬한 배열.
- **목표(leximin)**: 평가 벡터를 사전순으로 최대화한다. 즉 가장 덜 반대인 그룹의 점수를 최대로 하고, 같으면 그다음 그룹 점수를 최대로 한다. 한 쌍만 극단적으로 반대이고 다른 쌍이 비슷해지는 결과를 피하기 위해서다.
- 인원이 홀수면 3인조 1개를 허용한다. 1명이면 그룹 없음, 3명이면 3인조 하나다.

### 8.2 인터페이스

```ts
export type Answers = Record<string, string>;            // id → "ABBA..."
export interface SolveOptions { seed?: number; restarts?: number; }  // restarts 기본 300
export interface SolveResult { groups: string[][]; stats: { avg: number; min: number; count: number } }

export function hamming(a: string, b: string): number;
export function solve(ids: string[], answers: Answers, opts?: SolveOptions): SolveResult;
export function attachBest(x: string, groups: string[][], answers: Answers): number; // 붙일 그룹 index
export function evaluate(groups: string[][], answers: Answers): number[];           // 오름차순 평가 벡터
export function compareLeximin(v1: number[], v2: number[]): number;                 // >0이면 v1이 더 좋음
export const ALGORITHM_VERSION = "leximin-2opt-v1";
```

난수는 seed 기반 PRNG(예: mulberry32)를 써서 같은 seed면 같은 결과가 나오게 한다.

### 8.3 짝수 인원

```
solveEven(ids, D, restarts):
  best = null
  repeat restarts times:
    rem = shuffle(ids)
    pairs = []
    while rem not empty:                  # 탐욕 초기화
      a = rem.pop()
      b = argmax_{x in rem} D[a][x]
      pairs.push([a, b]); rem.remove(b)
    improve(pairs, D)
    if leximin(pairs) > leximin(best): best = pairs
  return best

improve(pairs, D):                         # 2-swap 국소 탐색
  loop until no change:
    for each (i < j):
      (a,b) = pairs[i], (c,d) = pairs[j]
      old = sort([D[a][b], D[c][d]])
      cand1 = sort([D[a][c], D[b][d]]);  cand2 = sort([D[a][d], D[b][c]])
      두 후보 중 old보다 사전순으로 큰 것 중 최선을 적용
```

각 교체는 두 그룹의 (최솟값, 합)을 사전순으로 증가시키므로 전체 평가 벡터가 단조 증가해 반복은 반드시 끝난다.

### 8.4 홀수 인원 (5명 이상)

```
for each x in ids:                         # x = 3인조에 들어갈 후보
  pairs  = solveEven(ids \ {x}, D, max(12, 2*restarts/n))
  gi     = attachBest(x, pairs)            # min(D[x][p0], D[x][p1], D[p0][p1]) 최대, 동점이면 D[x][p0]+D[x][p1] 최대
  groups = pairs with pairs[gi] += x
  improveTrio(groups, D)                   # 3인조 멤버와 2인 그룹 멤버를 맞바꾸는 국소 탐색 + 2인 그룹끼리 improve
  keep the leximin-best groups
```

### 8.5 검증 기준(테스트로 강제)
- 결과가 입력 id의 분할이다(누락·중복 없음, 그룹 크기는 2, 홀수면 3인조 정확히 1개).
- n ≤ 9인 무작위 입력 200건에서 전수 탐색 최적값과 평가 벡터가 같다(짝수·홀수 모두).
- n = 40, 41에서 기본 설정 실행 시간이 200ms 미만이다(CI 기준 넉넉히 500ms).
- 같은 seed는 같은 결과를 낸다.

---

## 9. 실시간 (Socket.IO)

### 9.1 연결
- 경로 기본값 `/socket.io`. 같은 오리진이라 CORS 설정은 필요 없다.
- 클라이언트 `auth`:
  - 참여자: `{ role: "participant", code, token }`
  - 관리자: `{ role: "admin", code }` (쿠키는 핸드셰이크에 자동 포함)
- 서버는 핸드셰이크에서 인증 후 방에 넣는다.
  - 참여자 → `s:<code>`, `p:<participantId>`
  - 관리자 → `s:<code>`, `a:<code>`
- 인증 실패 시 `connect_error`(`UNAUTHORIZED`).

### 9.2 이벤트 (서버 → 클라이언트)

| 이벤트 | 방 | 페이로드 | 클라이언트 동작 |
|---|---|---|---|
| `session:state` | `s:<code>` | `{ status, participantCount, version }` | 상태가 바뀌었으면 `GET /me` 재조회, 인원수는 바로 갱신 |
| `me:changed` | `p:<id>` | `{ reason: "matched" \| "unmatched" \| "removed" }` | `GET /me` 재조회 |
| `admin:changed` | `a:<code>` | `{ reason }` | `GET /api/admin/sessions/:code` 재조회 |

- `version`은 `sessions.version` 값이다. 참여·제출·매칭 등 세션에 영향을 주는 쓰기 트랜잭션마다 1씩 올린다. 클라이언트는 받은 값이 가진 값보다 클 때만 재조회한다.
- 보내는 시점: join, 답 제출·취소, found, preview(관리자에게만), publish/unpublish/late-match/reset, 참여자 삭제.
- 관리자 화면 갱신이 몰리지 않도록 `admin:changed`는 서버에서 300ms 단위로 묶어서(debounce) 보낸다.

### 9.3 재연결과 폴백
- `socket.on("connect")` 때마다 REST로 전체 상태를 다시 조회한다.
- `document.visibilitychange` → visible이 되면 재조회한다(폰 화면이 꺼졌다 켜진 경우).
- 소켓이 10초 이상 연결되지 않으면 5초 주기 폴링으로 전환하고, 연결되면 폴링을 멈춘다.

---

## 10. 프론트엔드

### 10.1 라우트

| 경로 | 화면 |
|---|---|
| `/s/:code` | 참여자 전체 흐름(상태에 따라 화면 전환) |
| `/admin` | 로그인 → 세션 목록 |
| `/admin/sessions/:code` | 대시보드 |
| `/admin/sessions/:code/screen?view=join\|pairs` | 프로젝터용 전체 화면 |
| `/` | 세션 코드 입력 화면 |

### 10.2 참여자 화면 상태

```
토큰 없음 ───────────────▶ [Join]
GET /me → answers=null ──▶ [Quiz]    (진행 중 답은 localStorage에 임시 저장, 마지막 문항에서 PUT)
answers 있음 & collecting ▶ [Result: 제출 완료, 대기]
revealed & match 있음 ────▶ [Reveal]
revealed & match 없음 ────▶ [Result: 아직 짝이 정해지지 않았어요]
401/404 ──────────────────▶ 저장값 삭제 → [Join]
closed ───────────────────▶ [종료 안내]
```

### 10.3 화면별 요구사항 (프로토타입 `index.html` 기준)
- **Join**: 상단 보라/노랑 2단 헤더("나랑" / "정반대인 사람"), 이름·특징 입력, 시작 버튼(이름 입력 전 비활성).
- **Quiz**: 상단 10칸 진행 막대(답한 칸은 보라=A, 노랑=B), 문항 번호, 문항, 화면을 위아래로 나눈 두 선택지 버튼과 가운데 `VS`, '이전 문항' 버튼. 선택 시 짧은 눌림 효과 후 다음 문항으로 넘어간다(`prefers-reduced-motion`이면 즉시).
- **Result**: 유형 이름·설명, 답 코드 10칸, 축별 막대, 대기 박스(실시간 인원수), '답 다시 고르기'(collecting에서만).
- **Reveal**: 짝 이름(크게)·특징·"10개 중 N개가 달라요"·상대 유형, 나와 짝의 답 코드 비교(다른 칸 강조), "만나면 이것부터 물어보세요" 목록(처음 3개, 나머지는 펼치기), '짝을 찾았어요' 버튼 → 누르면 소품 교환 안내 문구.
- **관리자 대시보드**: 왼쪽 QR·링크·참여 인원, 오른쪽 진행 버튼 영역/매칭 목록/참여자 표. 버튼 활성 조건은 4.3의 상태 표를 따른다. '새로 시작'은 2단계 확인(인라인 확인 버튼)으로 한다. 브라우저 `confirm()`은 쓰지 않는다.
- **프로젝터 화면**: 남색 배경. `join`은 큰 QR + 실시간 인원수, `pairs`는 보라/노랑으로 나뉜 짝 카드 격자.

### 10.4 디자인 토큰 (`styles/tokens.css`)

```css
--violet: #5B3DF5;  --butter: #FFC93C;  --ink: #17152E;
--paper:  #F5F4FA;  --line:   #DCDAE8;  --mute: #6B6880;  --danger: #C8264B;
--font-display: "Black Han Sans", ...;   /* 제목, 유형명, 짝 이름 */
--font-body: "Pretendard Variable", ...; /* 본문 */
```
- 웹폰트는 self-host(`public/fonts`)해서 외부 CDN 장애의 영향을 받지 않게 한다.
- 터치 영역 최소 48px, 본문 16px 이상, 키보드 포커스 표시, `100dvh` 레이아웃.

### 10.5 기타
- 사용자 입력은 React 렌더링으로만 출력한다(`dangerouslySetInnerHTML` 금지).
- 화면 문구는 `copy.ts` 한곳에 모은다(한국어, 해요체).
- QR: `qrcode` 패키지로 SVG 생성. 링크는 `PUBLIC_BASE_URL + "/s/" + code`.

---

## 11. 환경 변수 (`.env.example`)

```bash
NODE_ENV=production
PORT=3000
DATABASE_URL=postgres://user:pass@host/db?sslmode=require
ADMIN_PASSWORD=change-me
SESSION_SECRET=32자 이상 무작위 문자열
PUBLIC_BASE_URL=https://opposite-match.onrender.com   # QR에 들어갈 주소
ENABLE_FAKE_PARTICIPANTS=false                         # 리허설 때만 true
DB_DRIVER=postgres                                     # 테스트에서는 pglite
```
`env.ts`에서 zod로 검증하고, 빠진 값이 있으면 서버가 시작되지 않게 한다.

---

## 12. 빌드와 배포

### 12.1 로컬 개발
```bash
pnpm i
docker compose up -d db              # postgres:16, 포트 5432
pnpm db:migrate
pnpm dev                             # server(tsx watch) + web(vite, /api·/socket.io 프록시)
```
- Vite dev 서버는 `/api`, `/socket.io`(ws 포함)를 `localhost:3000`으로 프록시한다.
- 같은 Wi-Fi의 휴대폰으로 시험할 때는 `vite --host`로 띄우고 노트북 IP로 접속한다.

### 12.2 Docker 이미지
- 다단계 빌드: `deps` → `build`(shared, web을 vite build, server를 tsup 번들) → `runtime`(node slim, 비root 사용자).
- 런타임 이미지에는 `apps/server/dist`, `apps/web/dist`, 마이그레이션 SQL만 넣는다.
- 시작 명령: `node dist/migrate.js && node dist/index.js` (마이그레이션은 멱등).
- 서버는 `apps/web/dist`를 정적 제공하고, `/api`·`/socket.io`가 아닌 경로는 SPA `index.html`로 돌려준다.
- 헬스체크: `GET /healthz` → `SELECT 1` 성공 시 200.

### 12.3 운영 배포: Render + Neon

**DB (Neon)**
1. Neon 프로젝트를 만들고(리전: 한국에서 가까운 아시아 리전) 연결 문자열을 복사한다. Render 서비스와 같은 지역대로 맞춘다.
2. 이 규모(세션당 수십 행)는 무료 플랜 한도에 충분히 들어간다.
3. Neon 무료 플랜은 5분 동안 쓰지 않으면 컴퓨트를 멈추고, 다음 요청 때 수백 ms 안에 다시 켠다. 서버 쪽에서 첫 쿼리 재시도(최대 3회, 지수 백오프)를 넣는다.

**앱 (Render Web Service)**
1. GitHub 저장소를 연결해 `render.yaml` Blueprint로 서비스를 만든다(런타임 Docker, `healthCheckPath: /healthz`).
2. 환경 변수를 등록한다(`DATABASE_URL`, `ADMIN_PASSWORD`, `PUBLIC_BASE_URL`; `SESSION_SECRET`은 `generateValue: true`).
3. `main` 브랜치 푸시 시 자동 배포한다.

```yaml
# render.yaml
services:
  - type: web
    name: opposite-match
    runtime: docker
    plan: free
    region: singapore
    healthCheckPath: /healthz
    envVars:
      - key: NODE_ENV
        value: production
      - key: DATABASE_URL
        sync: false
      - key: ADMIN_PASSWORD
        sync: false
      - key: PUBLIC_BASE_URL
        sync: false
      - key: SESSION_SECRET
        generateValue: true
      - key: ENABLE_FAKE_PARTICIPANTS
        value: "false"
```

**Render 무료 플랜의 제약과 대응**

| 제약 | 대응 |
|---|---|
| 15분 동안 요청이 없으면 서비스가 멈추고, 다시 켜지는 데 약 1분 걸린다 | 행사 10분 전에 관리자 화면을 열어 깨운다. 진행 중에는 관리자 화면의 소켓·요청이 계속 오가므로 멈추지 않는다 |
| 파일 시스템이 휘발성이라 재시작·재배포 때 로컬 파일(SQLite 등)이 사라진다 | 상태를 전부 외부 Postgres(Neon)에 둔다 |
| 언제든 재시작될 수 있다 | 클라이언트 재연결 + REST 재조회(9.3)로 복구한다 |
| Render 무료 Postgres는 생성 30일 뒤 만료된다 | Render Postgres 대신 Neon을 쓴다 |

### 12.4 대체 배포: 노트북 + Cloudflare Quick Tunnel
Render가 장애이거나 행사장 상황상 필요할 때 쓴다.
```bash
docker compose up -d                   # app + db
cloudflared tunnel --url http://localhost:3000
# 출력된 https://xxxx.trycloudflare.com 을 PUBLIC_BASE_URL로 두고 앱 재시작
```
- 계정과 도메인이 필요 없다.
- 제약: 동시 처리 요청이 200개로 제한되고(초과 시 429), SSE를 지원하지 않는다. 그래서 실시간 전송을 SSE가 아닌 Socket.IO로 정했다. long-polling이 요청을 오래 붙잡으므로 참여자 60명 이하에서만 쓴다.
- 가동 보장이 없으니 리허설로 먼저 확인한다.

### 12.5 CI (`.github/workflows/ci.yml`)
`pnpm i --frozen-lockfile` → `lint` → `typecheck` → `test`(unit + API, PGlite) → `build` → Playwright E2E(로컬 서버 + PGlite 또는 서비스 컨테이너 Postgres). `main`에 머지되면 Render가 배포한다.

---

## 13. 테스트 계획

| 단계 | 도구 | 내용 |
|---|---|---|
| 단위 | Vitest | `scoring`(유형 판정, 동점 규칙), `matching`(8.5의 기준 전부) |
| API 통합 | Vitest + `app.inject()` + PGlite | 아래 시나리오 |
| 실시간 | Vitest + `socket.io-client` | publish 후 참여자 소켓이 `session:state`, `me:changed` 수신 |
| E2E | Playwright | 관리자 1 + 모바일 뷰포트 참여자 5~9명 컨텍스트로 전체 흐름 |
| 부하 | `scripts/loadtest.ts` | 60명이 10초 안에 참여·제출 + 소켓 연결, API p95 < 300ms, 오류 0 |

**API 통합 시나리오 (필수)**
1. 세션 생성 → 참여 3명 → 답 제출 → preview → publish → 각자 `GET /me`에 서로의 짝이 보인다(그룹 밖 사람은 안 보인다).
2. preview 후 1명 더 제출 → publish → `409 PARTICIPANTS_CHANGED`.
3. 홀수(7명) → 3인조 1개.
4. publish 뒤 1명 참여·제출 → late-match → 기존 2인 그룹이 3인조가 된다.
5. publish 뒤 2명 참여·제출 → late-match → 새 2인 그룹 1개. 3명이면 새 3인조 1개.
6. unpublish → 모두 match null, found 초기화.
7. reset → 기존 토큰으로 `GET /me` → 401.
8. 다른 참여자의 토큰으로 내 데이터 수정 불가. 관리자 쿠키 없이 admin API → 401.
9. 잘못된 답 형식(`"ABC"`, 길이 불일치) → 400.
10. publish 동시 2회 호출 → 하나만 성공.

**E2E 시나리오**: Join → Quiz 10문항 → Result 대기 화면 → 관리자 미리보기 시 참여자 화면이 변하지 않음 → 공개 → 2초 안에 Reveal → '짝을 찾았어요' → 관리자 화면에 '만남' 표시 → 늦은 참여자 추가 매칭 → 초기화 후 참여자 화면이 Join으로 돌아감.

---

## 14. 운영 체크리스트

**하루 전**
- [ ] 운영 주소에서 리허설 세션을 만들고 휴대폰 3대(iOS·Android 포함)로 전체 흐름 확인
- [ ] `ENABLE_FAKE_PARTICIPANTS=true`로 가상 40명 매칭 확인 후 다시 `false`
- [ ] 대체 배포(12.4) 명령을 노트북에서 한 번 실행해 본다

**당일**
- [ ] 시작 10분 전 관리자 화면 접속(서버 깨우기), 새 세션 생성
- [ ] 프로젝터에 `screen?view=join`
- [ ] 전원 제출 확인 → 미리보기 → 공개 → `screen?view=pairs`
- [ ] 늦은 참여자는 추가 매칭

**종료 후**
- [ ] 세션 `close` → 행사 종료 후 `pnpm purge --session <code>`로 데이터 삭제(또는 7일 지난 세션 자동 삭제)

---

## 15. 구현 순서 (Claude Code 작업 단위)

각 단계는 별도 커밋으로 끝내고, 완료 기준을 테스트로 확인한 뒤 다음 단계로 넘어간다.

| 단계 | 작업 | 완료 기준 |
|---|---|---|
| M0 | pnpm workspace, TS·ESLint·Prettier·Vitest 설정, 빈 server/web/shared | `pnpm lint && pnpm typecheck && pnpm test` 통과 |
| M1 | `shared`: questions, scoring, matching, schemas | 8.5의 테스트 전부 통과 |
| M2 | DB 스키마·마이그레이션, db client(postgres/pglite), docker-compose | 마이그레이션이 빈 DB와 기존 DB 모두에서 성공 |
| M3 | 참여자 API + 참여자 인증 | 13의 시나리오 1, 7, 8, 9 통과 |
| M4 | 관리자 API(로그인, 세션, preview, publish, unpublish, late-match, reset, delete, fake) | 시나리오 2~6, 10 통과 |
| M5 | Socket.IO 연결·방·이벤트 | 실시간 테스트 통과 |
| M6 | 웹: 참여자 화면 4종 + 재연결·폴링 폴백 | 모바일 뷰포트에서 프로토타입과 같은 흐름 |
| M7 | 웹: 관리자 대시보드 + 프로젝터 화면 + QR | E2E 시나리오 통과 |
| M8 | Dockerfile, render.yaml, CI, healthz, purge·loadtest 스크립트 | 로컬 Docker로 E2E 통과, 부하 테스트 기준 충족 |
| M9 | Render + Neon 배포, 대체 배포 문서화 | 운영 주소에서 14의 '하루 전' 체크리스트 통과 |

### Claude Code에 주는 작업 지침
- 이 문서와 다른 선택이 필요하면 구현 전에 이유를 설명하고 확인을 받는다.
- 매칭·상태 전이 같은 핵심 로직은 테스트를 먼저 쓴다.
- 상태 변경 API는 전부 트랜잭션 안에서 세션 행을 `FOR UPDATE`로 잠그고 상태를 검사한다.
- 비밀값(`ADMIN_PASSWORD`, `SESSION_SECRET`, `DATABASE_URL`)은 커밋하지 않는다. `.env`는 `.gitignore`에 넣는다.
- 화면은 프로토타입 `index.html`을 열어 보고 흐름·문구·색을 맞춘다. 코드를 그대로 옮기지는 않는다.

---

## 참고
- Render 무료 플랜: https://render.com/docs/free
- Neon 무료 플랜: https://neon.com/docs/introduction/plans
- Cloudflare Quick Tunnels: https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/
- Socket.IO: https://socket.io/docs/v4/
- Drizzle ORM: https://orm.drizzle.team/
