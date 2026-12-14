# 나랑 정반대인 사람 (opposite-match)

10~40명이 각자 휴대폰으로 링크에 들어와 밸런스 게임 10문항에 답하면, 진행자가 답이 가장 많이 갈리는 사람끼리 짝을 지어 공개하는 모바일 웹앱이에요.
설계는 [DESIGN.md](DESIGN.md)를 따릅니다.

- **참여자**: 사이트 첫 화면(`/`)에서 **참여 번호 4자리** 입력 → 이름 입력 → 10문항 → 성향 결과 → (공개되면 새로고침 없이) 짝 확인 → '짝을 찾았어요'
- **관리자**: `/admin` — 세션 만들기(참여 번호 4자리 자동 생성), 참여자 표, 3분 타이머(끝나면 자동 매칭·공개), 매칭 미리보기·공개·취소, 추가 매칭, 초기화, 종료
- **프로젝터**: `/admin/sessions/<코드>/screen?view=join|pairs`

## 구성

```
apps/server     Fastify + Socket.IO + Drizzle (API, 실시간 알림, 정적 파일 제공)
apps/web        React + Vite (참여자·관리자·프로젝터 화면)
packages/shared 문항 세트, 성향 판정, 매칭 알고리즘, zod 스키마 (서버·웹 공용)
e2e/            Playwright 전체 흐름 테스트
scripts/        purge(데이터 삭제), loadtest(동시 접속 시뮬레이션)
```

DB가 유일한 진실의 원천이고(서버를 재시작해도 잃는 것이 없음), 쓰기는 REST, 알림은 Socket.IO로만 보냅니다. 소켓이 끊기면 10초 뒤부터 5초마다 REST로 다시 조회합니다.

## 로컬 개발

Node.js 22.12+ (24 권장), pnpm 11.

```bash
pnpm install
```

`.env`를 저장소 루트에 만듭니다(`.env.example` 참고). Docker 없이 바로 돌려 보려면 PGlite(내장 Postgres)를 쓰면 됩니다.

```bash
# .env (로컬)
NODE_ENV=development
DB_DRIVER=pglite
PGLITE_DIR=.pglite          # 비우면 메모리(서버를 끄면 사라짐)
ADMIN_PASSWORD=아무거나
SESSION_SECRET=32자-이상-무작위-문자열-openssl-rand-hex-32
ENABLE_FAKE_PARTICIPANTS=true
```

Postgres로 개발하려면 `DB_DRIVER=postgres`, `DATABASE_URL=postgres://om:om@localhost:5432/om`으로 두고:

```bash
docker compose up -d db
```

```bash
pnpm db:migrate
```

```bash
pnpm dev        # server :3000 (tsx watch) + web :5173 (vite, /api·/socket.io 프록시)
```

http://localhost:5173/admin 에서 로그인하세요. 같은 Wi-Fi의 휴대폰으로 시험할 때는 `pnpm --filter @om/web dev --host`로 띄우고 노트북 IP로 접속합니다.

빌드된 상태로 한 번에 실행하려면:

```bash
pnpm build && pnpm start      # http://localhost:3000
```

## 테스트

```bash
pnpm lint && pnpm typecheck && pnpm test   # 단위 + API 통합 + 실시간 (PGlite)
```

```bash
pnpm build && pnpm e2e                       # Playwright (처음이면 pnpm exec playwright install chromium)
```

```bash
PW_CHANNEL=chrome pnpm e2e                   # 설치된 Google Chrome으로 실행
```

```bash
pnpm loadtest --base http://localhost:3000 --password <관리자 비밀번호> --n 60
```

부하 기준: 60명이 10초 안에 참여·제출 + 소켓 연결, API p95 < 300ms, 오류 0, 공개 후 2초 안에 전원 알림.

## 운영 배포: Render (웹 서비스 + 무료 Postgres)

`render.yaml` 하나로 Docker 웹 서비스와 무료 Postgres가 함께 만들어지고, `DATABASE_URL`도 자동으로 연결됩니다.

1. 이 저장소를 GitHub에 올립니다(`main` 브랜치).
2. https://dashboard.render.com → **New → Blueprint** → GitHub 저장소를 연결하고 이 저장소를 고릅니다.
3. 만들어질 리소스를 확인합니다: 웹 서비스 `opposite-match`(무료, singapore)와 Postgres `opposite-match-db`(무료, singapore, Postgres 16).
4. 입력을 요구하는 값은 `ADMIN_PASSWORD` 하나입니다(8자 이상). 나머지는 자동으로 채워집니다.
   - `DATABASE_URL`: 새 Postgres의 내부망 주소
   - `SESSION_SECRET`: Render가 무작위로 생성
   - 참여 주소: Render가 넣어 주는 `RENDER_EXTERNAL_URL`(예: `https://opposite-match.onrender.com`)을 씁니다. 커스텀 도메인을 쓸 때만 `PUBLIC_BASE_URL`을 추가하세요.
5. 첫 배포가 끝나면(5~10분) `https://<주소>/healthz`가 `{"ok":true}`를 돌려주는지 확인합니다. 마이그레이션은 시작할 때 자동으로 실행됩니다.
6. 이후 `main` 브랜치에 푸시하면 자동으로 다시 배포됩니다.

**무료 Postgres 주의**

- **만든 날부터 30일 뒤 만료**되고, 14일 유예 뒤 데이터와 함께 삭제됩니다. 발표가 만료 전에 있어야 합니다(Render가 만료 전에 메일을 보냅니다).
- 워크스페이스당 하나만 만들 수 있고, 백업이 없습니다.
- `ipAllowList: []`라서 이 웹 서비스에서만 접속할 수 있습니다(외부에서 직접 접속 불가).
- Render가 점검을 위해 DB를 잠깐 재시작할 수 있습니다. 서버는 연결 오류를 최대 3회 재시도하고, 참여자 화면은 다시 연결되면 서버 데이터로 복구됩니다.

**무료 웹 서비스 주의**

- 15분 동안 요청이 없으면 잠들고, 깨어나는 데 약 1분 걸립니다. **발표 10분 전에 관리자 화면을 열어 두세요.** 진행 중에는 관리자 화면의 소켓이 오가므로 잠들지 않습니다.
- 무료 플랜에는 Shell 접속이 없습니다. 데이터 삭제는 아래 체크리스트대로 관리자 화면이나 Render 대시보드에서 합니다.

### 대체 배포: 노트북 + Cloudflare Quick Tunnel

Render에 문제가 있을 때 노트북에서 띄웁니다(계정·도메인 불필요, 참여자 60명 이하).

```bash
cloudflared tunnel --url http://localhost:3000
```

출력된 `https://xxxx.trycloudflare.com` 주소로 앱을 띄웁니다(`.env`에 `ADMIN_PASSWORD`, `SESSION_SECRET` 필요).

```bash
PUBLIC_BASE_URL=https://xxxx.trycloudflare.com docker compose up -d --build
```

관리자 화면도 터널 주소(`https://xxxx.trycloudflare.com/admin`)로 여세요. 가동 보장이 없으니 리허설 때 먼저 확인합니다.

## 운영 체크리스트

**하루 전**

- [ ] 운영 주소에서 리허설 세션을 만들고 휴대폰 3대(iOS·Android 포함)로 전체 흐름 확인
- [ ] 관리자 화면의 '가상 참여자 5명'으로 40명 정도 채워 매칭 확인
- [ ] Render 대시보드 → `opposite-match` → **Environment**에서 `ENABLE_FAKE_PARTICIPANTS`를 `false`로 바꾸고 저장(자동 재배포, 몇 분 걸림). 발표 직전이 아니라 미리 해 두세요
- [ ] 대체 배포 명령을 노트북에서 한 번 실행

**당일**

- [ ] 시작 10분 전 관리자 화면 접속(서버 깨우기), 새 세션 생성
- [ ] 프로젝터에 '참여 번호' 화면(`screen?view=join`): 사이트 주소와 번호 4자리가 크게 보입니다
- [ ] '3분 타이머 시작' → 시간이 끝나면 자동 공개 (직접 하려면 전원 제출 확인 → 미리보기 → 결과 공개) → '짝 목록'(`screen?view=pairs`)
- [ ] 늦게 온 사람은 '추가 매칭'

**끝난 뒤**

- [ ] 관리자 화면에서 '세션 종료'
- [ ] 참여자 데이터 삭제: 관리자 화면의 '새로 시작' → '모두 지우기'(이름·특징·답이 모두 지워짐). 만든 지 7일 지난 세션은 서버가 자동으로 지웁니다(`PURGE_AFTER_DAYS`).
- [ ] 더 쓸 일이 없으면 Render 대시보드에서 `opposite-match-db`와 `opposite-match`를 삭제합니다(DB는 어차피 30일 뒤 만료돼요).
- [ ] 로컬·Docker DB는 `pnpm purge --session <코드>`로 지울 수 있습니다.

## 환경 변수

| 이름                       | 설명                                                                                                             |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                 | `production`이면 참여 주소 필수, 비밀번호 8자 이상                                                               |
| `PORT`                     | 기본 3000                                                                                                        |
| `DB_DRIVER`                | `postgres`(기본) 또는 `pglite`                                                                                   |
| `DATABASE_URL`             | Postgres 연결 문자열                                                                                             |
| `PGLITE_DIR`               | pglite 데이터 폴더(비우면 메모리)                                                                                |
| `ADMIN_PASSWORD`           | 관리자 비밀번호                                                                                                  |
| `SESSION_SECRET`           | 관리자 쿠키 서명 키(32자 이상)                                                                                   |
| `PUBLIC_BASE_URL`          | 참여 주소(관리자·프로젝터 화면에 표시). 비우면 Render의 `RENDER_EXTERNAL_URL`. https면 쿠키 `Secure`·HSTS가 켜짐 |
| `ENABLE_FAKE_PARTICIPANTS` | 리허설용 가상 참여자 버튼                                                                                        |
| `PURGE_AFTER_DAYS`         | 자동 삭제 기준 일수(기본 7, 0이면 끔)                                                                            |
| `TRUST_PROXY`              | 프록시 뒤에서 실제 IP로 요청 제한(기본 true)                                                                     |

## 문항 바꾸기

`packages/shared/src/questions.ts`에 `v2` 세트를 **새로 추가**하고 `DEFAULT_QUESTION_SET_ID`를 바꿉니다. 기존 세트를 고치면 이미 만든 세션의 답 해석이 바뀌므로 고치지 않습니다. 축당 문항 수는 홀수로 유지하세요.
