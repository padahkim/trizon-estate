# trizon-estate

Codex CLI로 phase → step 단위의 개발 작업을 순차 실행하는 하네스입니다.
프로젝트 규칙 주입, 이전 단계 요약 전달, 실패 재시도, 결과 저장과 Git 커밋을 처리합니다.

## 요구사항

- Python 3.10+ (테스트에는 pytest 필요)
- Codex CLI 0.167.0 이상과 로그인된 계정: `codex login`
- Git

제품은 도쿄 23구 중고 맨션 가격 지도입니다. 확정 요구·구조·결정은
`docs/PRD.md`, `docs/ARCHITECTURE.md`, `docs/ADR.md`, 시각 기준은 `docs/UI.md`에 있습니다.
Node 26 이상 안정판·Next.js·shadcn/ui·MapLibre·Lightweight Charts·Supabase를 사용합니다.
제품 앱 구현을 위한 0-offline-mvp 11개 step과 실제 데이터 검증용 1-live-data 4개 step을 작성·검증했습니다. API 발급 대기 중 키 없이 앱 구현을 먼저 진행합니다.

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
# 두 phase의 지시문·인덱스 검증
python3 scripts/validate_phase.py --all

# API 키 없이 앱 구현 (프로젝트 훅 신뢰와 기존 변경 처리 확인 후)
python3 scripts/execute.py 0-offline-mvp

# API 발급·실제 샘플·필수 권한 준비 후 별도로 실행
python3 scripts/execute.py 1-live-data
```

`execute.py`도 같은 프로젝트 가드 설정을 전달합니다. 먼저 프로젝트 실행기에서 훅을 신뢰하세요.
각 step은 다음 방식으로 Codex를 호출하며 프롬프트를 표준 입력으로 전달합니다.

```text
codex --cd <프로젝트 경로> -c features.hooks=true --ask-for-approval never exec --sandbox workspace-write --json --color never -
```

권한 확인이 필요한 작업은 자동 승인되지 않고 Codex에 실패로 반환됩니다.
Codex는 해결에 사용자 개입이 필요하면 해당 step을 `blocked`로 기록합니다.
모델과 인증은 기존 Codex 설정을 사용합니다.

## 구조

```text
AGENTS.md                    # Codex용 프로젝트 안내
AGENT.md                     # 프로젝트 규칙과 AC
prompts/harness.md           # 작업 설계 절차와 템플릿
prompts/review.md            # 프로젝트 리뷰 절차
docs/                        # PRD / ARCHITECTURE / ADR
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
