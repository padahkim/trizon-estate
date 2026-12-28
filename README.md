# trizon-estate

Codex CLI로 phase → step 단위의 개발 작업을 순차 실행하는 하네스입니다.
프로젝트 규칙 주입, 이전 단계 요약 전달, 실패 재시도, 결과 저장과 Git 커밋을 처리합니다.

## 요구사항

- Python 3.10+ (테스트에는 pytest 필요)
- Node.js 26.13.0 (`.nvmrc`), npm. `engines.node`는 Vercel과 같은 `26.x`
- Codex CLI 0.167.0 이상과 로그인된 계정: `codex login`
- Git

제품은 도쿄 23구 중고 맨션 가격 지도입니다. 확정 요구·구조·결정은
`docs/PRD.md`, `docs/ARCHITECTURE.md`, `docs/ADR.md`, 시각 기준은 `docs/UI.md`에 있습니다.
Node 26 이상 안정판·Next.js·shadcn/ui·MapLibre·Lightweight Charts·Supabase를 사용합니다.
제품 앱 구현을 위한 0-offline-mvp 11개 step과 실제 데이터 검증용 1-live-data 4개 step을 작성·검증했습니다. API 발급 대기 중 키 없이 앱 구현을 먼저 진행합니다.

## 앱 셸 실행

step 0에서 Next.js App Router·TypeScript strict·Tailwind와 공식 shadcn/ui Button을 초기화했습니다.
현재 `/`에서 23구 지도·구 선택창·구 요약·1/3/5년 차트·자료 설명을 제공합니다. 실제 DB가 연결되지 않으면 가격을 만들지 않고 오류 또는 빈 상태를 표시합니다.

```bash
nvm use
npm ci --cache .runtime/npm-cache
npm run dev
```

`npm run dev:demo`는 합성 자료를 예시 고지와 함께 표시합니다. build/start에서 demo 옵션을 거부하며 운영 빈/오류 결과의 대체물로 사용하지 않습니다.

모든 Next 명령은 `scripts/run-next.ts`가 준비한 `.runtime/app`에서 실행합니다.
저장소 루트는 열거하지 않고 `src/`, `public/`, `package.json`, `package-lock.json`, `tsconfig.json`,
`next.config.ts`, `postcss.config.mjs`, `components.json`과 선택적인 `next-env.d.ts`만 허용합니다.
이름·확장자 검사 뒤 복사하며 환경 파일·숨김 설정·소스 링크를 따라가지 않습니다.
로컬 `node_modules`만 연결하고 `.next`는 같은 runtime 안에서 보존합니다.
dev는 소스·공개 자산·명시 설정의 편집과 삭제를 동기화합니다. 종료 시 watcher와 자식 프로세스를 정리합니다.
Next는 공식 `--webpack` 모드로 실행하며 환경 파일 로드 내부 플래그는 변경하지 않습니다.
운영자 키·`NEXT_PUBLIC_` 변수는 Next에 전달하지 않고, Vitest도 `envDir: false`로 환경 파일 자동 로드를 막습니다.
루트에서 `next dev/build/start`를 직접 호출하지 마세요.

```bash
PLAYWRIGHT_BROWSERS_PATH=.runtime/browsers npm exec -- playwright install chromium
npm run check
npm run lint
npm test
npm run build
npm run test:e2e
npm run start -- --hostname 127.0.0.1 --port 3000
```

`test`는 비대화형 Node 실행기·수집기(매매·임대) 테스트와 Vitest domain·컴포넌트 테스트입니다.
E2E는 기존 서버를 재사용하지 않고 production build/start 후 Chromium에서 앱 셸과 탐색 화면, 공개판 임대 차단·로컬 임대 화면(`tests/e2e/rental.spec.ts`)을 확인합니다. 로컬 전용 임대 화면은 `npm run rental:app`(127.0.0.1)에서만 활성화됩니다.
탐색 E2E는 합성 RPC 서버로 키보드·지도·터치, 모든 자료 상태, 결측 단절, 5초 제한, 지도·차트 실패, 외부 요청 0건을 검증합니다.
이는 실제 API·DB·배포 검증이 아닙니다. npm 캐시와 Chromium은 쓰기가 허용된 `.runtime/` 안에 둡니다.

2026-11-08 공식 [Node 배포 목록](https://nodejs.org/download/release/latest-v26.x/SHASUMS256.txt)과
[Vercel 지원 버전](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions)을 재확인해 Node 26.13.0/26.x로 고정했습니다.
[Next 설치 문서](https://nextjs.org/docs/app/getting-started/installation)와 npm peer/engine 메타데이터를 확인해
Next 16.4.5·React 19.3.1·Tailwind 4.3.5를 exact dependency와 lockfile로 고정했습니다.
Next 린트 플러그인의 공통 지원 범위에 맞춰 ESLint 9.39.5·TypeScript 6.0.3을 사용합니다.
Button은 [공식 new-york registry 소스](https://ui.shadcn.com/r/styles/new-york/button.json)를
[수동 설치 방식](https://ui.shadcn.com/docs/installation/manual)으로 도입하고 다크 토큰·pill·44px 조작 영역을 적용했습니다.
MIT 고지는 소스에 보존했습니다. 서체는 UI 문서의 시스템 산세리프 폴백을 사용하며 외부 폰트를 요청하지 않습니다.

2026-11-08 step 0 재개에서는 기존 산출물과 exact lockfile을 보존하고, 이전 실행 기록에서
실행기·primitive·app-shell의 구현 전 실패와 실제 dev 동기화 성공을 확인했습니다.
지정 AC 7개를 다시 실행해 Python 131개·샘플 합성 15개·실행기 9개·컴포넌트 3개·production Chromium 1개와
check/lint/build가 모두 통과했습니다. Playwright가 시작한 서버의 종료와 기존 3102 포트의 연결 거부도 확인해
step 0을 completed로 기록했습니다. 실제 API·DB·배포는 검증하지 않았습니다.

## MVP 사전 확인

`plan.md`와 `phases/index.json`에 전체 진행 순서를 기록했습니다. 일반 구현은 사용자에게 승인받았습니다.
0-offline-mvp는 앱·지도·차트·집계/수집기·서버 조회·합성 E2E를 구현합니다.
실제 API 샘플·데이터 기준 확정·DB 통합·실제 적재·배포는 1-live-data에서 검증합니다.
개발용 합성 자료는 명시적 demo 명령에서만 표시하고 실제 통계가 아니라는 안내를 둡니다.

샘플 도구는 Node 26에서 외부 패키지 없이 동작합니다. 환경 파일을 직접 읽지 않고
상속된 `MLIT_API_KEY`만 사용하며 거래 원문·주소·실제 가격·키를 출력하지 않습니다.
23구×20분기의 후보 주택 조건별 건수, Use/Purpose 분포와 숫자 필드 형태만 JSON으로 출력합니다.

아래는 **사용자가 자신의 터미널에서 실행하는 명령**입니다. 에이전트는 `.env` 파일을
열람·검색·소싱하거나 이 명령을 대신 실행하지 않습니다. 생성된 비식별 JSON은 에이전트가 확인할 수 있습니다.

```bash
node --env-file=.env scripts/sample-mlit.ts --latest > /private/tmp/trizon-estate-mlit-sample.json
```

`--latest`는 완료된 분기부터 데이터가 있는 후보를 찾으며 공식 공표 안내와 대조해야 합니다.
공표가 확인된 분기를 직접 지정하려면 `--latest` 대신 `--quarter YYYY-QN`을 사용합니다.
인증 오류·키 누락·스키마 오류는 안전한 오류 코드로 종료하고 원본 응답은 출력하지 않습니다.
주택 조건·표본 임계값은 도구가 확정하지 않습니다. 실제 API 결과와 합성 테스트는 구분합니다.

DB 검증에는 Docker가 동작하는 로컬 Supabase가 필요합니다. 클라우드 반영에는 전용 프로젝트를
지정해야 하며 기존 다른 앱의 프로젝트를 임의로 사용하지 않습니다. 웹 배포 변수는
`SUPABASE_URL`, `SUPABASE_ANON_KEY` 두 개이고 MLIT·service_role 키는 운영자 환경에만 둡니다.

## 운영자 수집 CLI (step 3, 모의 검증)

```bash
npm run ingest -- --help
```

도움말은 키 없이 실행됩니다. 실제 실행에는 `--quarter YYYY-QN`과 `--criteria` JSON 파일 경로를
모두 지정해야 합니다. 자동 최신 분기 탐색이나 주택·표본 기본값은 없습니다. criteria 구조는 다음과 같습니다.

| 필드 | 필수 값 |
| --- | --- |
| `housingRule.allowedUses` | 실제 샘플 확인 후 확정한 `Use` 값의 비어 있지 않은 문자열 배열. 중복·앞뒤 공백 불허 |
| `samplePolicy.minSampleCount` | 공개 하한인 양의 안전 정수 |
| `samplePolicy.lowSampleThreshold` | 표본 적음 경계인 안전 정수, 공개 하한 이상 |

최상위 필드는 `housingRule`, `samplePolicy`만 허용합니다. 하위 필드도 위 계약과 정확히 일치해야 합니다.
`Purpose`를 `Use`로 대신하거나 혼합 용도를 부분 문자열로 허용하지 않습니다. 실제 샘플로 기준을 확정하고
PRD·ADR에 기록한 뒤 사용자가 준비한 JSON을 전달합니다. 테스트의 합성 허용목록·숫자는 운영 기준이 아닙니다.
파일은 일반 `.json`만 허용하며 경로의 심볼릭 링크와 보호된 환경 파일 이름을 거부합니다.
macOS의 `/tmp` 같은 링크 경로 대신 실제 디렉터리 경로를 사용하세요.

```bash
npm run ingest -- --quarter YYYY-QN --criteria /absolute/path/approved-criteria.json
```

위 명령의 분기와 경로는 사용자가 확정한 값으로 바꿉니다. 인증·쓰기 대상은 상속된
`MLIT_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`만 사용하며 파일에서 불러오지 않습니다.
키를 명령 인자로 전달하지 마세요. CLI는 `.env` 계열을 읽거나 자동 로드하지 않으며 웹의 server-only 모듈도
가져오지 않습니다. 원격 URL은 HTTPS만, 로컬 모의/통합 대상은 loopback HTTP도 허용합니다.
웹에는 service_role 키를 전달하지 않습니다.

공식 [XIT001 계약](https://www.reinfolib.mlit.go.jp/help/apiManual/xit001)을 확인해
고정 host/path에 `language=ja`, `priceClassification=01`, `area=13`, 연도와 분기를 명시합니다.
일본어 `PriceCategory`와 요청 분기를 검증하고, 다른 유형·23구 밖 자료·용도·숫자 내용은 기존 domain에서 정제합니다.
기준을 포함한 20분기를 오래된 순으로 한 번에 하나씩 수집하며 분기 사이에 2초 간격을 둡니다.
이전 분기의 404와 정상 빈 배열은 명시적인 빈 분기입니다. 단, 기준 분기에 원자료가 한 건도 없으면 아직 공표 전으로 보고 `INGEST_REFERENCE_EMPTY`로 중단하며 기존 공개 가격을 덮어쓰지 않습니다. 인증·스키마·그 외 영구 HTTP 오류와 리다이렉트는 즉시 중단합니다.
네트워크/타임아웃·429·5xx만 초회 포함 최대 3회 시도하고 재시도 전 2초·4초 대기합니다.
각 요청에는 본문 수신까지 20초 제한을 적용합니다.

`fetchQuarter(quarter, key, dependencies)`와 `ingest(options, dependencies)`는 fetch·sleep을,
ingest는 clock(`now`)·`publishSnapshot(snapshot)`도 주입받습니다. 20분기의 수집·검증·집계가 끝나야
supabase-js로 **`apply_market_snapshot(snapshot jsonb)` RPC를 POST 1회** 호출합니다. JSON 인자는
`{ snapshot: { replacements, marketData } }`이며, replacements는 빈 분기를 포함한 20개
`{ source: "XIT001", quarter, rows: [{ rowOrdinal, payload }] }`, marketData는 23구×20분기 공개 계약입니다.
원본 행은 비공개 반영 인자 안에만 보존하고 동일 가격·면적 거래도 서로 다른 행 순번을 유지합니다.
단일 RPC의 원천/분기 교체·집계/메타데이터 갱신 트랜잭션과 DB 권한은 다음 live phase에서 구현·검증합니다.

현재 검증은 합성 자료·spy·자동 종료되는 로컬 모의 HTTP 서버만 사용했습니다. **실제 API 수집·DB 적재·배포 성공을
의미하지 않습니다.** DB 함수가 아직 없으므로 지금 실제 적재를 실행하지 마세요. 실제 기준 확정·전용 대상/권한 확인·
live phase의 DB 검증을 마친 뒤 실행합니다. 출력은 단계·건수 또는 안전한 오류 코드이며 키·헤더·원문·경로를 출력하지 않습니다.
성공 종료는 0, 실패는 1입니다. 오류 코드는 `INGEST_ARGUMENTS`, `INGEST_CRITERIA`, `INGEST_ENV`,
`INGEST_MLIT_AUTH/SCHEMA/HTTP/REDIRECT/RATE_LIMIT/SERVER/NETWORK`, `INGEST_REFERENCE_EMPTY`, `INGEST_VALIDATION`,
`INGEST_PUBLISH`, 예기치 않은 실패의 `INGEST_FAILED`입니다(슬래시 표기는 접미사별 개별 코드).
수집·검증 도중 실패하면 쓰기는 0회입니다. 반영 요청은 자동 재시도하지 않으며, 응답 단절 시에는 DB 반영 여부를
확인한 뒤 재실행합니다. DB 롤백 보장은 live phase의 실제 트랜잭션 테스트가 남아 있습니다.

## Codex에서 시작하기

```bash
python3 scripts/codex_cli.py
```

훅 목록과 실행 설정은 `.codex/hooks.json` 한 곳에서 관리합니다.
여기에는 `PreToolUse` 훅 두 개가 있습니다.

| 훅 | 대상 | 실행 스크립트 |
| --- | --- | --- |
| 위험 명령 검사 | `Bash` 셸 명령 | `scripts/guard.py` |
| TDD 가드 검사 | `apply_patch` / `Edit` / `Write` | `scripts/tdd_guard.py` |

실행기는 프로젝트 디렉터리를 지정하고 훅 기능을 활성화하며, Codex가 이 파일을 기본 방식으로 읽습니다.
별도 인자로 같은 훅을 다시 등록하지 않으며 사용자 설정 파일은 수정하지 않습니다.
프로젝트를 신뢰한 뒤 Codex의 `/hooks`에서 각 훅을 확인하고 신뢰해야 활성화됩니다.
훅이 변경되면 다시 검토해야 합니다. 훅 신뢰나 샌드박스를 자동으로 우회하지 않습니다.
프로젝트 안에서 일반 `codex`로 시작해도 훅 기능이 활성화되어 있고 프로젝트와 훅이 신뢰된 경우 같은 파일을 읽습니다.

프로젝트 규칙은 요청한 이름인 `AGENT.md`에 있습니다. Codex가 자동으로 읽는
`AGENTS.md`가 이 파일과 작업별 프롬프트를 안내합니다.

- 계획: Codex에 `prompts/harness.md를 읽고 첫 작업을 설계해줘`라고 요청합니다.
- 리뷰: Codex에 `prompts/review.md에 따라 변경 사항을 리뷰해줘`라고 요청합니다.

### Harness 전용 명령

저장소의 `.agents/skills/harness/`에 프로젝트 전용 스킬을 제공합니다.
앱에서는 `/` 메뉴에서 `harness`를 선택하고, Codex CLI에서는 `$harness` 또는
`/skills`에서 `harness`를 선택합니다. 목록에 보이지 않으면 프로젝트 세션을 다시 시작하세요.

CLI용 슬래시 별칭은 `/prompts:harness`입니다. 한 번 등록한 뒤 새 CLI 세션에서 사용합니다.

```bash
mkdir -p ~/.codex/prompts
# 같은 이름의 기존 명령이 있으면 덮어쓰지 않고 내용을 먼저 확인합니다.
cp -n prompts/harness-command.md ~/.codex/prompts/harness.md
```

```text
/prompts:harness
/prompts:harness MVP 구현을 위한 첫 phase를 설계해줘
/prompts:harness 0-offline-mvp 실행해줘
```

Codex의 사용자 정의 슬래시 명령은 `/prompts:<이름>` 형식을 사용합니다.
이 별칭은 스킬을 읽는 진입점이며, 실제 작업 절차는 프로젝트 스킬 한 곳에서 관리합니다.

아래 예시는 Codex 입력창에 입력합니다.

```text
$harness
$harness MVP 구현을 위한 첫 phase를 설계해줘
$harness 0-offline-mvp 실행해줘
$harness 진행 현황 알려줘
$harness 변경 사항 리뷰해줘
```

인자 없이 호출하면 현재 상태와 다음 할 일을 안내합니다. 계획은 기존
`prompts/harness.md`, 실행은 `scripts/execute.py`, 리뷰는 `prompts/review.md`를 사용합니다.
계획 승인과 훅 신뢰 절차도 그대로 적용합니다.

앱의 스킬 슬래시 메뉴와 CLI의 호출 방식은
[공식 슬래시 명령 문서](https://learn.chatgpt.com/docs/app/slash-commands)와
[스킬 문서](https://learn.chatgpt.com/docs/build-skills)를 참고하세요.
사용자 정의 프롬프트는 [기존 슬래시 별칭 호환용](https://learn.chatgpt.com/docs/custom-prompts)으로만 사용합니다.

## 초기화와 실행

문서가 이미 작성되어 있으므로 `scripts/init.py`로 정식 문서를 덮어쓰지 않습니다.
실행용 phase가 이미 있으므로 다시 생성하지 않고 검증 후 실행합니다.

```bash
# 모든 phase의 지시문·인덱스 검증
python3 scripts/validate_phase.py --all

# API 키 없이 앱 구현 (프로젝트 훅 신뢰와 기존 변경 처리 확인 후)
python3 scripts/execute.py 0-offline-mvp

# API 발급·실제 샘플·필수 권한 준비 후 별도로 실행
python3 scripts/execute.py 1-live-data
```

`execute.py`도 같은 프로젝트 가드 설정을 전달합니다. 먼저 프로젝트 실행기에서 훅을 신뢰하세요.
각 step은 다음 방식으로 Codex를 호출하며 프롬프트를 표준 입력으로 전달합니다.

```text
codex --cd <프로젝트 경로> -c features.hooks=true -c sandbox_workspace_write.network_access=true --ask-for-approval never exec --sandbox workspace-write --json --color never -
```

권한 확인이 필요한 작업은 자동 승인되지 않고 Codex에 실패로 반환됩니다.
Codex는 해결에 사용자 개입이 필요하면 해당 step을 `blocked`로 기록합니다.
모델과 인증은 기존 Codex 설정을 사용합니다.
자식 workspace-write 도구에는 패키지 설치·공식 자료 조회를 위한 네트워크를 명시적으로 허용합니다.
이는 파일시스템 샌드박스나 훅을 해제하지 않습니다. 사용자 전역 설정은 수정하지 않습니다.

## 구조

```text
AGENTS.md                    # Codex용 프로젝트 안내
AGENT.md                     # 프로젝트 규칙과 AC
prompts/harness.md           # 작업 설계 절차와 템플릿
prompts/review.md            # 프로젝트 리뷰 절차
docs/                        # PRD / ARCHITECTURE / ADR / UI
.codex/hooks.json            # 프로젝트 훅 목록과 실행 설정
scripts/codex_cli.py         # 프로젝트 경로와 훅 기능을 지정하는 Codex 실행기
scripts/execute.py           # phase 실행, 재시도, 결과 기록, 커밋
scripts/guard.py             # Codex 셸 명령 훅
scripts/tdd_guard.py         # 구현 편집 전 대응 테스트 파일 확인
scripts/init.py              # 프로젝트 초기화
scripts/new_phase.py         # phase 생성
scripts/validate_phase.py    # phase 정합성 검사
phases/<phase>/index.json    # step 상태
phases/<phase>/stepN.md      # step 지시문
```

## 완료 판정과 기록

Codex가 AC를 직접 실행하고 `index.json`의 해당 step 상태와 요약을 갱신합니다.
하네스는 정상 종료와 JSONL의 `turn.completed`를 모두 확인한 뒤 `completed` 상태를 인정합니다.
별도의 테스트 실행기가 AC를 다시 실행하는 구조는 아니므로 AC와 리뷰 절차를 구체적으로 작성하세요.
커밋과 선택적인 push는 하네스가 담당합니다.

`stepN-output.json`에는 종료 코드, 타임아웃 여부, JSONL 이벤트, 최종 메시지와 토큰 사용량을 저장합니다.
실패한 실행은 최대 3회 시도하며 이전 오류를 다음 프롬프트에 전달합니다. 타임아웃은 30분입니다.
결과 파일에는 프롬프트 관련 내용과 명령 출력이 포함될 수 있으며 `.gitignore`로 제외합니다.

## 복구

- `error`: 원인을 해결한 뒤 해당 step을 `pending`으로 변경하고 `error_message`를 지운 후 재실행합니다.
- `blocked`: 기록된 사유를 해결한 뒤 해당 step을 `pending`으로 변경하고 `blocked_reason`을 지운 후 재실행합니다.

작업 브랜치는 `feat-<phase>`입니다. 하네스가 `git add -A`로 커밋하므로 실행 전 작업 트리를 정리하세요.

실행기는 먼저 Node·Codex 버전, 네이티브 샌드박스의 `pwd`, 모델 연결 진단,
프로젝트 런처의 workspace-write 자식에서 실제 명령 실행을 확인합니다.
이 자식 명령에는 npm 공식 레지스트리의 DNS/HTTPS를 확인하는 `npm ping`도 포함합니다.
`0-offline-mvp`의 첫 미완료 step이 6 이상이면 같은 자식 workspace-write 샌드박스에서
`node scripts/check-browser.mjs`도 실행합니다. 실제 Chromium 실행·로컬 HTML 확인·종료가
성공한 명령 출력의 `HARNESS_BROWSER_OK`를 확인해야 통과합니다.
자식의 텍스트 성공 응답만으로 통과시키지 않고 JSONL의 명령·종료 코드·실제 출력을 확인합니다.
검증 실패 시 step 재시도·상태 변경·Git 작업 전에 종료합니다.
실행 중에는 `.harness-execute.lock`의 OS 잠금으로 새 실행기 간 중복 실행도 차단합니다.
이 파일은 종료 후에도 남지만 OS 잠금은 해제되므로 직접 삭제하지 않아도 됩니다.
이 잠금은 변경 전 실행기로 이미 시작한 프로세스까지 감지하지는 않습니다.

확인만 하려면:

```bash
python3 scripts/execute.py 0-offline-mvp --preflight-only
```

아래 옵션은 **0-offline-mvp step 0의 알려진 네트워크/샌드박스 환경 오류 또는
step 6의 알려진 Chromium MachPort 권한 오류만** 복구합니다.
현재 앱의 도구 셸에서 `sandbox_apply` 오류가 나면 사용자의 일반 Terminal에서 실행합니다.
환경 검증 성공 후에만 해당 step을 `pending`으로 복구하고 `validate_phase.py`를 실행한 뒤
기존 step 실행·AC·커밋 절차를 이어갑니다. 검증 실패 시 인덱스를 원래 내용으로 복원합니다.
step 6 복구에는 같은 자식 샌드박스의 실제 Chromium 성공도 필요합니다. 일반 Terminal의
샌드박스 밖에서 Chromium만 성공한 결과로는 차단을 해제하지 않습니다.
다른 API 키·권한·사용자 결정 차단을 자동 해제하지 않으며 push나 다음 phase도 실행하지 않습니다.

```bash
cd /Users/padahkim/pdk/projects/trizon-estate
nvm use 26.13.0
python3 scripts/execute.py 0-offline-mvp --recover-environment
```

이는 현재 앱 셸의 OS 권한을 바꾸거나 샌드박스를 해제하는 옵션이 아닙니다.
일반 Terminal에서의 실제 성공은 그 환경에서 점검을 실행해야 확인할 수 있습니다.
프로젝트 훅과 자식 `--sandbox workspace-write`는 그대로 유지합니다.

이미 열려 있던 Terminal은 설치된 최신 Node 대신 이전 nvm 버전을 유지할 수 있습니다.
2026-11-07 로컬에는 nvm Node 26.13.0/Codex 0.167.0과 이전 버전이 함께 있고,
Homebrew의 별도 Node는 25.9.0이다. nvm 기본 `lts/*`는 26.13.0을 가리키지만
현재 Terminal까지 자동 전환하지 않으므로 위 `nvm use 26.13.0`을 먼저 실행한다.
실행기는 버전 부족 시 실제 Node·Codex 버전과 선택된 실행 파일 경로를 먼저 표시한다.
이 버전 오류는 샌드박스 검사보다 앞에서 중단된 결과이므로 OS 오류의 해결 여부를 뜻하지 않는다.

### 실행 환경 실패 기록 (2026-11-07)

아래는 초기화 전 중단 이력입니다. 이번 step 0 재개에서는 허용된 runtime 캐시로 npm 설치와
격리 Next production/Chromium 실행에 성공했습니다. 이전 실패 기록은 재발 진단용으로 보존합니다.

이번 재개의 앱 셸 AC는 모두 통과했습니다(Python 131개, 샘플 합성 15개, 실행기 9개,
컴포넌트 3개, production app-shell E2E 1개, check/lint/build).
추가 dev 확인에서도 소스·공개 자산·Next 설정 변경 동기화를 확인하고 임시 변경을 복원했습니다.
다만 확인용 `127.0.0.1:3102` 개발 서버(도구 세션 94728)의 종료 입력이 자동 승인 검토에서
`approval required by policy, but AskForApproval is set to Never`로 거부됐습니다.
이 권한을 우회하지 않고 step 0을 blocked로 기록했습니다. 사용자 수동 종료 후 완료 처리가 필요하며,
이 차단을 기존 npm DNS·OS 샌드박스 실패와 혼동하지 않습니다. 커밋·push는 하지 않았습니다.

`0-offline-mvp` 실행이 step 0에서 중단됐다. **제품 구현·패키지 설치·제품 AC 검증은 진행되지 않았고 완료 step은 0/11개다.** 하네스가 만든 `feat(0-offline-mvp): step 0` 커밋에는 기존 문서 등이 포함됐으며, 이름만으로 제품 초기화 성공을 판단하면 안 된다. `.vscode/`는 보존하고 `.gitignore`로 커밋에서 제외했다. push와 `1-live-data` 실행은 하지 않았다.

확인한 실패는 두 가지다.

1. **별도 CLI 프로세스의 네트워크 차단.** `workspace routing discovery failed`로 3회 실패했다. 당시 셸은 `CODEX_SANDBOX_NETWORK_DISABLED=1`이었고 `chatgpt.com`·npm 레지스트리 DNS 조회도 실패했다. 채팅 연결과 셸에서 띄운 CLI의 네트워크 권한은 별개였다. 권한 변경 뒤 해당 값은 unset이 되었고, DNS·HTTPS·`codex doctor --network-only --json` 및 같은 프로젝트 런처의 실제 `CONNECTION_OK` 응답이 모두 성공했다. 이 연결 문제는 복구됐다. Codex 재설치나 MLIT 키 발급으로 해결할 문제가 아니었다.
2. **자식 step의 OS 샌드박스 적용 실패 — 미해결.** 연결 복구 후 재실행한 step은 `sandbox-exec: sandbox_apply: Operation not permitted` 때문에 일부 파일 접근·명령 실행·상태 기록이 실패했다고 보고했다. 단순 CLI 응답은 성공해도 실제 구현 도구가 동작한다는 보장은 없다. 상위 셸에는 여전히 `CODEX_SANDBOX=seatbelt`가 있었지만, 중첩 샌드박스가 직접 원인인지는 추가 확인이 필요하다. 하네스는 상태 미갱신으로 재시도했고, 사용자의 새 세션 요청에 따라 실행을 중단했다. step 0은 이 미해결 사유로 `blocked`에 기록한다.

재개 전에는 다음 순서로 확인한다.

1. `AGENT.md`·이 기록·phase 인덱스와 최신 `step0-output.json`을 읽고, 기존 하네스 프로세스가 중단됐는지 확인한다. 중복 실행하지 않는다.
2. 기본 로그인 셸에서 `node --version`, `codex --version`을 확인한다. 이번 환경은 Node 26.13.0·Codex 0.167.0이다. `login:false`에서는 오래된 Node 24·Codex 0.159.0이 선택됐다.
3. `codex doctor --network-only --json`으로 모델 연결을 확인한다. 그다음 `scripts/codex_cli.py`를 통해 **workspace-write 샌드박스를 유지한 자식 Codex가 `pwd`와 `git status --short` 같은 실제 명령을 성공시키는지** 별도로 검증한다. 텍스트 응답만 받는 점검으로 끝내지 않는다.
4. 샌드박스 적용 실패가 재현되면 실행 환경을 해결한다. 샌드박스·훅을 끄거나 `danger-full-access`·trust 우회로 통과시키지 않는다. 같은 환경 오류로 전체 phase를 반복 재시도하지 않는다. 필수 환경 조치가 필요하면 정확한 오류와 필요한 조치를 사용자에게 알린다.
5. 원인이 해결된 뒤에만 위 복구 절차대로 step 0을 `pending`으로 바꾸고 `blocked_reason`을 지운다. `python3 scripts/validate_phase.py 0-offline-mvp` 후 `python3 scripts/execute.py 0-offline-mvp`를 실행한다. 커밋은 하네스에 맡기고 push하지 않는다.

사용자는 모든 프로젝트 훅의 Trusted 상태를 이미 확인했다. 훅 변경이 없다면 다시 확인을 요구하지 않는다. 이 과정에서도 보호된 `.env`·`.env.*`·`*.env`를 직접 읽거나 자동 로드하지 않는다. 제품 테스트와 실제 API·DB·배포 검증을 구분한다.

재개 전 재검증에서도 OS 샌드박스 실패를 재현했다.

- 기본 로그인 셸의 실제 버전은 Node `v26.13.0`, Codex `0.167.0`이다. `codex doctor --network-only --json`은 HTTP 접근과 Responses WebSocket handshake를 포함해 `overallStatus: ok`로 끝났다.
- `scripts/codex_cli.py --ask-for-approval never exec --sandbox workspace-write --json --color never -`로 읽기 전용 진단 자식을 실행했다. 모델의 `turn.completed`는 수신했지만 `pwd`, `node --version`, `codex --version`, 지침 파일 읽기는 `sandbox-exec: sandbox_apply: Operation not permitted` / 종료 코드 `71`로 실패했다. `git status --short` 한 명령의 성공을 전체 정상으로 판정하지 않았다. 자식 최종 메시지에 성공 표식이 섞여 있어도 실제 명령별 실패가 우선이다.
- 모델을 거치지 않는 최소 재현인 `codex sandbox -- /bin/pwd`도 같은 오류와 종료 코드 `71`로 실패했다. 설치된 0.167.0의 `codex sandbox --help` 기준으로 별도 `macos` 하위 명령은 쓰지 않는다. 상위 도구 셸에는 `CODEX_SANDBOX=seatbelt`가 있고 `CODEX_SANDBOX_NETWORK_DISABLED`는 unset이다. 현재 셸 아래에서 자식 Seatbelt 적용이 거부되는 것은 확인했으나, 일반 Terminal과의 대조 없이 시스템 전체 고장이나 특정 설정을 원인으로 단정하지 않는다.
- 현재 셸의 `ps`도 `operation not permitted`로 거절돼 실행 프로세스 목록은 확인하지 못했다. 이전 실행을 중단했다는 사용자 지시를 유지하고 새 `execute.py`는 시작하지 않았다. step 0은 `blocked`로 유지하며 복구 조건 충족 전 `pending`으로 바꾸지 않는다.
- 다음 필수 환경 점검은 사용자의 일반 Terminal에서 동일한 버전과 `codex sandbox -- /bin/pwd`를 확인하는 것이다. 그 환경에서 성공하면 해당 환경에서 프로젝트 런처의 실제 자식 명령도 확인한 뒤 복구·검증·기존 하네스 실행 순서를 따른다. 샌드박스·훅 비활성화, trust 우회, 환경 표시 변수 제거로 해결하지 않는다.
- 이 재검증에서 하네스 Python 테스트 `115 passed`, 샘플 도구 합성 테스트 `15 passed`, `validate_phase.py 0-offline-mvp` 성공을 확인했다. 제품 구현은 여전히 `0/11`이며 제품 npm AC·실제 API·DB·배포를 검증한 결과가 아니다.

후속 실행기 보완: 실패 테스트를 먼저 확인한 뒤 위의 사전 점검·환경 복구 옵션·중복 실행 잠금을 추가했다.
현재 앱 셸의 `--preflight-only` 실실행은 네이티브 샌드박스에서 종료 코드 71을 감지하고,
phase 상태 변경이나 자식 모델 호출 전에 안전하게 종료하는 것을 확인했다.
`--recover-environment`도 같은 환경에서 실행해 종료 코드 2로 중단하고 두 phase 인덱스의 SHA-256과 Git HEAD가 그대로인 것을 확인했다.
보완 후 하네스 Python 테스트는 `128 passed`, 샘플 합성 테스트는 `15 passed`이며 phase 검증도 통과했다.
이 보완 자체가 OS 샌드박스 오류를 해결했다는 뜻은 아니며, 일반 Terminal 대조는 아직 필요하다.

일반 Terminal 대조 결과: `nvm use 26.13.0` 후 모델 연결·네이티브 Seatbelt·자식 workspace-write 명령 실행이 모두 통과했다.
앱 도구 셸 아래에서 발생했던 `sandbox_apply` 오류는 이 실행 경로에서 재현되지 않았다.
step 0은 테스트 4개를 작성하고 미구현 실행기의 실패를 확인했지만,
자식 도구의 npm 조회에서 `getaddrinfo ENOTFOUND registry.npmjs.org`가 발생해 다시 blocked로 종료했다.
부모 Codex의 모델 연결과 자식 명령의 네트워크는 별개다. 실행기에 자식 네트워크 허용 설정이 빠져 있던 것을 확인했다.
[공식 설정 안내](https://learn.chatgpt.com/docs/agent-approvals-security)에 따라 공통 런처에
`-c sandbox_workspace_write.network_access=true`를 추가하고, 사전 점검도 자식의 실제 `npm ping`까지 확인하도록 보완했다.
이 변경은 훅 정의·신뢰·workspace-write 파일시스템 보호를 유지한다. 실제 npm 접근 성공은 보완한 실행기를 일반 Terminal에서 재검증해야 한다.
런처 보완 후 하네스 Python 테스트 `131 passed`, phase 검증 통과를 확인했고,
`codex --strict-config -c sandbox_workspace_write.network_access=true doctor --network-only --json`도 config/overall `ok`였다.
재검증이 통과하면 동일한 `--recover-environment` 명령이 이 npm DNS 차단도 복구하고 기존 step 0 테스트 파일을 보존한 채 재개한다.

자식 npm 점검을 추가한 일반 Terminal 재개는 통과했고 실제 패키지 설치·제품 초기화가 진행됐다.
step 0의 지정 AC는 Python 131·샘플 합성 15·격리 실행기 9·컴포넌트 3·production Chromium app-shell 1개와 check/lint/build가 모두 통과했다.
그 뒤 실제 dev 동기화 검증도 성공했으나 도구 세션의 종료 입력(write_stdin)이 자동 승인 검토에서
`approval required by policy, but AskForApproval is set to Never`로 거부돼 step 0이 blocked로 종료됐다.
하네스가 끝난 뒤 3102 포트에 리스너가 없고 TCP 연결이 ECONNREFUSED인 것을 확인했으므로 사용자의 수동 서버 종료는 필요하지 않다.
실행기 잠금이 풀린 상태에서 이 정리 차단만 pending으로 복구한다. 제품 초기화와 통과한 dev 검증은 불필요하게 반복하지 않는다.
후속 서버 검증은 제한 시간과 finally 정리가 있는 코드 또는 Playwright webServer가 자신이 시작한 자식만 관리한다.
승인 정책·샌드박스·훅은 변경하지 않는다. step 0 완료 상태와 커밋은 다음 기존 하네스 실행에서 처리한다.

진단 당시 하네스 로그는 `/private/tmp/trizon-offline-harness.log`, 진행 출력은 `/private/tmp/trizon-offline-harness-progress.log`에 있다. 임시 파일은 사라질 수 있으므로 이 기록과 `phases/0-offline-mvp/index.json`을 재개 기준으로 삼는다.

### 지도 단계 실행 환경 점검 (2026-11-12)

현재 중단 지점은 step 6 `ward-map`이다. 지도 구현·단위 테스트 19개·check/lint와
지도 fixture 빌드는 통과했지만 실제 Chromium 시작 시
`bootstrap_check_in org.chromium.Chromium.MachPortRendezvousServer ... Permission denied (1100)`와
`SIGTRAP`으로 종료됐다. step 0~5는 완료됐고, step 6 산출물은 작업 트리에 보존돼 있다.

이번 앱 실행 경로에서는 하네스·Next 없이 Chromium만 실행해도 같은 오류가 났고,
`codex sandbox -- /bin/pwd`도 `sandbox_apply: Operation not permitted` / exit 71로 실패했다.
승인된 비교 실행에서도 재현됐다. 사용자가 일반 Terminal에서 실행한 독립 Chromium 진단은
`CHROMIUM_PROBE_OK` (158.0.8127.18)로 성공했다. 브라우저 설치는 동작하지만,
일반 Terminal의 Codex workspace-write 안에서도 Chromium이 동작하는지는 별도 확인이 필요하다.
이 두 결과만으로 시스템 전체 고장이나 특정 Codex 정책을 원인으로 단정하지 않는다.

임시 진단 파일이 없어도 저장소의 점검 명령을 사용할 수 있다. 아래 명령은 환경 파일을
읽지 않고, 외부 사이트·웹서버 없이 프로젝트의 Chromium으로 로컬 HTML만 확인한 뒤 종료한다.

```bash
cd /Users/padahkim/pdk/projects/trizon-estate
nvm use 26.13.0
npm run check:browser
codex -c 'sandbox_mode="workspace-write"' -c sandbox_workspace_write.network_access=true sandbox -- node scripts/check-browser.mjs
```

앞 명령만 성공하면 재개 조건을 충족하지 않는다. 같은 자식 workspace-write에서의 성공까지
확인하려면 일반 Terminal에서 다음 순서로 실행한다. preflight 실패 시 상태를 직접 바꾸지 않는다.

```bash
python3 scripts/execute.py 0-offline-mvp --preflight-only
python3 scripts/execute.py 0-offline-mvp --recover-environment
```

복구 명령은 환경 검증을 다시 수행하고, 해당 Chromium 권한 사유만 pending으로 복구한 뒤
기존 step 6부터 실행한다. 기존 완료 step과 부분 구현을 보존하며 커밋은 하네스가 담당한다.
이 실행기 보완 자체가 macOS의 Mach IPC 권한 문제를 해결했다는 뜻은 아니다.

보완 검증은 Python 테스트 141개·브라우저 점검 도구 합성 테스트 4개·check/lint·phase 검증이
통과했다. 현재 앱에서 실행한 `--preflight-only`는 네이티브 샌드박스 적용 거부를 감지해
exit 2로 종료했고, 두 phase 인덱스의 SHA-256이 그대로인 것을 확인했다.
실제 지도 브라우저 검증·전체 제품 AC·실제 API/DB/배포 완료를 뜻하지 않는다.

### 지도 단계 해결 기록 (2026-12-20)

Codex 0.179.0의 workspace-write에서도 같은 Chromium Mach IPC 거부(1100)를 재현했습니다. 샌드박스나 훅을 끄지 않고,
사용자 승인에 따라 step 6~10의 검증·상태 기록·커밋만 하네스 밖에서 수행했습니다.
새 E2E로 선택창의 접근성 연결, 지도 높이·구 이름 겹침, 차트 캔버스 실패 안내의 결함을 찾아 수정했습니다.
Python 141개·샘플 15개·Node 87개·Vitest 373개·E2E 11개와 check/lint/build가 통과했습니다.
모두 합성 자료 검증이며 실제 API·DB·배포는 검증하지 않았습니다. 아래는 당시의 진단 기록입니다.

### 지도 단계 재개 점검 (2026-11-16)

Node `26.13.0`·Codex `0.169.0`에서 phase 검증은 통과했고, 기존 실행기의 OS 잠금은
비어 있었다. 잠금 파일은 삭제하지 않았다. 기존 변경은 보존했으며 step 0~5는 완료,
step 6은 blocked, step 7~10과 `1-live-data`는 pending을 유지했다.

`--preflight-only`는 기본 실행과 승인된 부모 실행기 비교 모두 자식 workspace-write의
Chromium Mach IPC 등록에서 실패했다(exit 2). 복구·phase 실행·커밋·push는 시작하지 않았다.
모델 연결·기본 네이티브 `pwd` 성공만으로 브라우저 실행 가능을 판단하지 않았다.
명시적인 workspace-write 최소 진단은 앱 도구 셸에서 `sandbox_apply: Operation not permitted`
(exit 71), 승인된 비교 실행에서는 Chromium의 `Permission denied (1100)` (exit 1)이었다.
`codex sandbox --log-denials`는 다음 거부를 확인했다.

```text
(chrome-headless-shell) mach-register org.chromium.Chromium.MachPortRendezvousServer.<pid>
```

두 preflight 사이와 최소 진단 뒤 phase 인덱스 해시·Git HEAD가 동일함을 확인했다.
훅 정의·신뢰는 변경하지 않았으며 2026-11-13의 기존 신뢰 승인을 다시 요구하지 않았다.
후속 사용자 Terminal 대조에서도 같은 Node·Codex 버전의 `--preflight-only`가 Chromium
Mach IPC 등록 거부로 실패했다. 따라서 앱 도구 셸에만 생기는 중첩 실행 문제로 설명할 수 없다.
`&&` 뒤의 복구 명령은 실행되지 않았다. 같은 환경에서 이 명령을 반복하지 않는다.

공식 Codex 저장소에 [동일 오류 보고 #21292](https://github.com/openai/codex/issues/21292)가 있다.
0.169.0의 [Seatbelt 기본 정책](https://github.com/openai/codex/blob/rust-v0.169.0/codex-rs/sandboxing/src/seatbelt_base_policy.sbpl)은
기본 거부 방식이며 Chromium Mach 등록 허용 규칙이 없다.
[플랫폼 기본 정책](https://github.com/openai/codex/blob/rust-v0.169.0/codex-rs/sandboxing/src/seatbelt_read_only_platform_defaults.sbpl)에서도
해당 허용을 확인하지 못했다.
[권한 프로필 정의](https://github.com/openai/codex/blob/rust-v0.169.0/codex-rs/config/src/permissions_toml.rs)는
파일시스템·네트워크 등을 제공하지만 추가 Mach 규칙 설정은 제공하지 않는다.
[사용자 Seatbelt 규칙 지원 #24742](https://github.com/openai/codex/issues/24742)는 기능 제안이며
현재 사용할 수 있는 설정으로 취급하지 않는다. 조회 당시 공식 최신 안정 릴리스도 0.169.0이었다.

관측된 거부와 공식 정책 소스는 Codex의 macOS 샌드박스 정책 제한에 부합한다.
현재 버전에서 샌드박스를 유지한 설정만으로 해결하는 경로는 확인하지 못했다.
실행 환경을 바꾸려면 먼저 사용자와 방향을 정한다. 대안은 Linux 격리 환경에서 같은 하네스·
훅·workspace-write·브라우저 점검을 검증하거나, macOS의 해당 정책을 지원하는 공식 수정을
기다리는 것이다. 어느 대안도 성공을 미리 가정해 step 6 차단을 해제하지 않는다.

아래 명령은 실행 환경 문제가 해결된 뒤의 조건부 재개용이다. 사전 점검 실패 시
복구 명령은 실행되지 않는다.

```bash
cd /Users/padahkim/pdk/projects/trizon-estate
nvm use 26.13.0
python3 scripts/execute.py 0-offline-mvp --preflight-only && \
  python3 scripts/execute.py 0-offline-mvp --recover-environment
```

## 가드 훅

신뢰된 훅은 `Bash`로 전달되는 Codex 셸 명령을 검사합니다.
기존 정책에 따라 루트·홈 삭제, 강제 push, hard reset, 위험한 SQL 등의 일부 패턴을 차단합니다.
이는 전체 명령을 이해하는 보안 경계가 아니며 Codex 샌드박스와 함께 사용합니다.

TDD 가드는 `apply_patch`(`Edit`·`Write` 별칭 포함)로 Python·JS·TS 소스를
추가·수정·삭제하거나 이동할 때 대응 테스트 파일이 이미 있는지 확인합니다.
예를 들어 `scripts/service.py`를 편집하려면 `scripts/test_service.py`를,
`src/service.ts`를 편집하려면 `src/service.test.ts` 또는 `src/service.spec.ts`를 먼저 만듭니다.
같은 폴더 외에 인접 `__tests__/`, `src/__tests__/`, 루트 `tests/`와
소스 디렉터리 구조를 따르는 `tests/` 경로도 확인합니다.
여러 파일을 한 번에 편집하면 모든 구현 파일을 검사하고, 테스트가 없는 파일이 있으면 전체 호출을 차단합니다.
테스트와 구현을 한 패치에 추가하면 차단되므로 테스트 파일을 별도 편집으로 먼저 저장하세요.

테스트 파일, 문서·설정·스타일, `types/`, `.d.ts`, `types.ts`, Python `__init__.py`,
Next.js 진입 파일(`page`·`layout`·`loading`·`error`·`not-found`)은 제외합니다.
`.codex/`·`.claude/`·`workflows/`의 인프라 파일도 제외합니다.
파일명 중간에 `test`나 `spec`이 들어간다는 이유만으로 구현 파일을 제외하지 않습니다.

이 훅은 **테스트 파일의 존재**를 검사합니다. 테스트 실행·실패 여부나 커버리지는 확인하지 않으므로
`AGENT.md`의 테스트 우선 작성과 실행 절차를 함께 따르세요.
셸·다른 도구로 쓰는 파일은 이 TDD 훅의 검사 대상이 아닙니다.
현재 열려 있는 세션에 자동 적용되지 않으므로,
`python3 scripts/codex_cli.py`로 새 세션을 시작하고 프로젝트와 `/hooks`의 `TDD 가드 검사`를 검토·신뢰하세요.
이후 `execute.py`도 `.codex/hooks.json`의 같은 훅 구성을 사용합니다.

참고 구현: [finsight의 Codex TDD 어댑터](https://github.com/jha0313/finsight/blob/main/scripts/hooks/codex-tdd-guard.sh),
[테스트 파일 검사 규칙](https://github.com/jha0313/finsight/blob/main/scripts/hooks/tdd-guard.sh).

## 검증

```bash
python3 -m pip install pytest
python3 -m pytest scripts/ -q --confcutdir=scripts --rootdir=scripts -p no:cacheprovider
node --test scripts/sample-mlit.test.ts
```

Python 테스트는 실제 모델을 호출하지 않습니다. CLI 호출·이벤트 처리·실패 복구는 모의 응답과 임시 실행 파일로 검증합니다.
탐색 범위를 scripts로 제한해 보호된 환경 파일을 검사하지 않습니다. Node 테스트는 합성 API 응답으로 사전 샘플 도구를 검증하며 실제 API·제품 빌드·DB 검증은 아닙니다.

참고: [Codex 비대화형 실행](https://learn.chatgpt.com/docs/non-interactive-mode),
[Codex 훅 설정과 신뢰](https://learn.chatgpt.com/docs/hooks).

## 개인용 임대 수집기

신주쿠구 임대 목록 전체를 이 컴퓨터에만 저장하고, 원하는 조건으로 찾는 개인용 도구다. 공개 웹사이트·Supabase·Vercel과 연결되지 않는다.

```bash
npm run rental:collect               # 하루 1회 신주쿠구 전체 수집. 요청 간격 10초 이상, 약 20분
npm run rental:app                   # http://127.0.0.1:3100 에서 조건 필터 화면. 이 컴퓨터에서만 열림
npm run rental:schedule -- --on      # 매일 10:20 자동 수집 켜기. 시각은 --on 21:00처럼 지정, 끄기는 --off
npm run rental:report -- --details   # 관측 결과와 최근 인하. 요청 없음
npm run rental:resume -- --confirm   # 중단 이유를 확인한 뒤에만 사용
```

- 실패한 실행도 그날의 1회로 센다. 같은 날 다시 실행하면 요청하지 않는다.
- SUUMO가 거부하거나 접근 확인을 요구하면 중단 상태가 되고, 직접 해제할 때까지 요청하지 않는다. `npm run rental:report`에서 이유를 확인하고 브라우저로 사이트 상태를 본 뒤 재개 여부를 정한다.
- 자동 수집은 이 맥의 launchd에 등록된다. 잠자는 중이었으면 깨어난 뒤 실행하고, 꺼져 있거나 인터넷이 안 되면 4시간, 8시간 뒤에 다시 시도한다. 수집 중에 덮개를 닫으면 실패할 수 있고, 실패도 그날의 1회로 센다.
- 자동 수집은 그 시각에 저장소에 체크아웃된 코드를 실행한다. 저장소를 옮기거나 Node 버전을 바꾸면 `--on`을 다시 실행한다. 기록은 `~/Library/Logs/personal-rental/collect.log`에 남으며 매물 정보는 적지 않는다.
- 자료는 `~/Library/Application Support/personal-rental/rental.sqlite`에 있다. 수집이 실행 중이 아닐 때 `personal-rental` 폴더를 지우면 이력이 모두 삭제되며 복구할 수 없다.
- 이력은 첫 수집일부터만 쌓인다. 사라진 광고가 계약됐다는 뜻은 아니다.
