# 프로젝트: trizon-estate

도쿄 23구의 중고 맨션 매매가격 수준과 추이를 한국어 지도·차트로 탐색하는 공개 웹서비스.
지도·차트·구 탐색 화면과 집계/수집기·서버 조회가 합성 자료로 구현·검증되어 있다(`0-offline-mvp` 완료). 실제 API 샘플·데이터 기준·DB·배포는 `1-live-data`에 남아 있다. 개인용 임대는 수집기(`2-rental-collector`)와 필터 화면을 합성 자료로 구현·검증했고, 조건을 좁힌 이전 검색으로 2026-12-20에 실제 수집 1회(27페이지, 거부 없음)를 마쳤다. 조건 없는 신주쿠구 전체 수집은 아직 실행하지 않았다.

## 문서와 작업 흐름

- CRITICAL: 요구사항은 `docs/PRD.md`, 구조는 `docs/ARCHITECTURE.md`, 기술 결정과 확정 여부는 `docs/ADR.md`를 기준으로 한다.
- CRITICAL: 이 저장소에서는 superpowers 스킬과 별도 스펙·계획 폴더를 사용하지 않는다. 사용자가 기존 하네스 워크플로우를 지정했다.
- 계획은 `prompts/harness.md`, 프로젝트 리뷰는 `prompts/review.md`를 따른다. 구현 단계는 `phases/`에 정의한다.
- `scripts/execute.py`는 이 파일과 루트 `docs/*.md`만 자동 주입한다. 필수 규칙을 하위 문서나 과거 대화에만 두지 않는다.
- 이 파일의 단수 이름 `AGENT.md`를 보존한다. `AGENTS.md`는 프로젝트 진입 안내 역할이다.
- 사용자 확인 사항과 작성자 제안을 구분한다. 중요한 기술 선택이나 기능 범위를 조용히 확정·확장하지 않는다.

## 기술 구성

- 언어·런타임: TypeScript strict mode, **Node.js 26 이상 최신 안정판** 중 공식 릴리스·Vercel 공통 최신 메이저의 최신 패치. 사전 확인은 26.13.0 LTS이며 초기화 때 재확인한다. `.nvmrc`는 패치, `engines.node`·Vercel은 같은 메이저(현재 26.x)로 고정한다. Alpha 제외. 기존 하네스는 Python 3.10+.
- 프레임워크: **Next.js (App Router)** 로 사용자 확정(ADR-001).
- UI: 공식 **`shadcn/ui`** 와 Tailwind CSS를 사용한다(ADR-003).
- 지도·차트: MapLibre GL JS, TradingView Lightweight Charts.
- DB: Supabase PostgreSQL에 비공개 매매 원본과 공개 구·분기별 집계·메타데이터를 저장하며 `@supabase/supabase-js` 단일 RPC로 읽기·쓰기 원자성을 보장한다.
- 배포: Vercel. 배포·상태·로그 확인은 Vercel MCP를 우선 사용한다.
- 구체 패키지 버전은 앱 초기화 시 공식 호환성을 확인하여 lockfile로 고정한다. 버전 확인을 이유로 스택 자체를 변경하지 않는다.

## 제품과 데이터 규칙

- CRITICAL: 공개 매매 지도 MVP는 도쿄 23구 중고 맨션(주택 용도) 매매가격 시각화다. `/` 단일 화면에서 바로 23구 전체 지도를 보여주며 별도 랜딩·`/dashboard`·두 구 비교·비교표·임대료·크롤링·로그인·면적/거래량 필터는 제외한다.
- CRITICAL: 임대는 위 제외의 유일한 예외이며 **사용자 맥 전용**이다(PRD `개인용 임대 스크리너`, ADR-013~015). 임대용으로 만든 phase에서만 구현하고 `1-live-data` 등 매매 phase에는 추가하지 않는다. 공개 배포판에는 전환과 매물을 제공하지 않는다.
- CRITICAL: SUUMO는 신주쿠구 임대 목록(전체, 조건 없음)만 하루 1회 순차 수집한다. 거부 응답이 오면 중단하며 위장·IP 변경·CAPTCHA 우회를 하지 않는다. 실제 매물을 Git·Supabase·Vercel·`public/`·`src/`·`.runtime/`·로그·fixture에 넣지 않고, 자동 테스트는 합성 자료만 쓰며 SUUMO에 요청하지 않는다.
- 임대 화면은 2026-12-24 사용자 요청으로 관측 전에 구현했다(ADR-016). 인하 판정 규칙은 여전히 1~2주 관측 결과로 조정한다. 화면은 `npm run rental:app`에서만 켜진다.
- CRITICAL: 지도 색상은 최신 공표 분기의 구별 ㎡당 가격 수준을 나타낸다. 지도 클릭 또는 키보드용 구 선택창으로 한 번에 한 구만 탐색하고, 차트에서 최근 1·3·5년 추이를 확인한다.
- CRITICAL: 국토교통성 API 호출과 DB 접근은 서버(`server-only`) 또는 운영자 수집 CLI에서만 처리한다. 모든 환경변수에 `NEXT_PUBLIC_` 접두사를 쓰지 않으며 API 키·Supabase 키를 브라우저·번들·소스·로그에 노출하지 않는다.
- 공개 화면은 루트 서버 컴포넌트가 단일 조회 RPC로 읽은 집계 자료 한 묶음만 사용한다. 전체 거래 원본을 내려받거나 지도 이동·구 선택·기간 변경마다 외부 API 또는 DB를 호출하지 않는다.
- 지도와 차트는 클라이언트 컴포넌트 마운트 후 초기화하고 상태 변경 때 재생성하지 않으며 필요한 데이터·강조 상태만 갱신한다. 언마운트 시 자원·리스너를 정리하고, 보안 헤더 적용 시 MapLibre Web Worker용 `worker-src 'self' blob:`을 허용한다.
- 기준 분기·수집일·집계 건수·국토교통성(`XIT001`·`N03`) 출처 및 **원자료 집계·가공 명시**·Lightweight Charts 귀속 표시를 포함한다. 결측이나 표본 부족을 0원·0%로 바꾸거나 차트에서 직선으로 보간하지 않는다.
- 집계 가격 변화를 같은 집의 상승률, 품질 보정 지수, 물가 조정 실질가격이나 투자 판단으로 표현하지 않는다.
- 표본 표시 임계값 등 사전 샘플 확인 전 제안 항목은 PRD의 제안 항목으로 구분해 관리한다.
- CRITICAL: XIT001 `priceClassification=01`과 응답 `PriceCategory`·유형·구·요청 분기를 검증한다. `Use`(용도)와 `Purpose`(향후 이용목적)를 대체하지 않는다. API 발급을 기다리는 동안 앱·지도·차트·범용 집계/수집기·합성 테스트를 먼저 구현한다(사용자 후속 지시). 주택 조건·표본 기준·자릿수는 실제 샘플 후 확정하며 실제 수집·공개 반영 전에 정식 문서를 최종화한다. 미확정 기준을 생산 기본값으로 고정하지 않는다.
- 수집은 명시적 기준 포함 정확히 20분기. 총액·면적 전체 숫자 문자열만 허용하며 가격/면적 동일 거래를 합치지 않는다. 원천/분기 단위 교체와 집계·메타데이터 갱신은 반영 RPC 한 트랜잭션에서 수행한다.
- 웹은 읽기용 URL·anon 키만으로 5초 제한 조회. CLI는 scripts 아래에서 고권한 키를 쓰고 웹 server-only를 import하지 않는다. 보호된 `.env`·`.env.*`·`*.env`를 열람·검색·소싱·전달하지 않는다.
- UI는 `docs/UI.md`의 고정 다크 차콜·라일락 지도·라임 설명. 정적 N03·23개 HTML Marker를 사용하고 외부 타일·glyph 없음. 검색형 선택창·차트 이전/다음/방향키·모바일 차트 이동 지원.
- 개발용 합성 자료는 명시적인 demo 명령과 테스트에서만 사용하고 `개발용 예시 자료 · 실제 거래 통계가 아닙니다`를 화면에 표시한다. 정상 운영 경로는 실제 DB가 비어 있으면 빈/오류 상태를 표시하며 합성 자료로 자동 대체하지 않는다.
- Next.js 명령도 보호된 사용자 환경 파일을 자동 로드하지 않게 해야 한다. 허용된 소스·공개 자산·설정만 복사하는 격리 runtime을 사용할 수 있으며 환경 파일은 복사·읽지 않는다. 도구 내부의 자동 .env 로드를 이유로 보호 정책을 우회하지 않는다.

## 개발 프로세스

- CRITICAL: 새 기능 구현 시 의미 있는 테스트를 먼저 작성하고 실패를 확인한 뒤 통과하는 구현을 작성한다(TDD).
- 프로젝트 실행기는 `python3 scripts/codex_cli.py`, 준비된 phase 실행은 `python3 scripts/execute.py <phase-name>`이다.
- 샌드박스를 유지하고 Codex `/hooks`에서 프로젝트 훅을 직접 확인·신뢰한다. 스킬이나 실행 편의를 이유로 가드를 우회하지 않는다.
- 실행 환경의 알려진 실패와 재개 전 점검은 `README.md`의 `실행 환경 실패 기록 (2026-11-07)`을 먼저 읽는다. 채팅 연결이나 CLI의 텍스트 응답 성공만으로 하네스 실행 가능을 판단하지 않는다. 별도 CLI의 네트워크와 자식 workspace-write 샌드박스에서의 실제 명령 실행을 각각 확인한다.
- 2026-11-07 사용자가 모든 프로젝트 훅의 Trusted 상태를 확인했다. 훅이 변경되지 않았다면 같은 확인을 다시 요구하지 않는다. 네트워크·OS 샌드박스 실패를 훅 신뢰나 MLIT 키 문제로 오인하지 않는다.
- 기본 로그인 셸에서 Node 26.13.0·Codex 0.167.0을 사용한다. 이번 환경에서 `login:false`는 Node 24·Codex 0.159.0을 선택했으므로 실행 전 실제 버전을 확인한다.
- 공통 런처는 workspace-write 파일시스템 샌드박스·훅을 유지하면서 `sandbox_workspace_write.network_access=true`를 명시한다. 부모 모델 연결과 자식 명령 네트워크는 별개이며, 실행 전 자식의 실제 npm 레지스트리 접근까지 점검한다.
- offline step 6 이상 재개 시 사전 점검은 같은 자식 workspace-write 안에서 `scripts/check-browser.mjs`의 실제 Chromium 성공도 확인한다. 일반 Terminal에서 브라우저만 성공한 결과는 충분하지 않다. `--recover-environment`는 이 점검 성공 후 step 6의 알려진 MachPort 권한 차단도 복구하며, 다른 차단은 해제하지 않는다.
- Codex 0.179.0(2026-12-20)도 macOS workspace-write에서 Chromium 실행을 거부한다. 사용자 승인에 따라 `0-offline-mvp` step 6~10에 한해 브라우저 검증·상태 기록·커밋을 하네스 밖에서 수행했다. 이후 phase에 자동 적용되는 예외가 아니다.
- `2-rental-collector`는 step 0~1까지 Codex 하네스로, step 2~6은 Codex 사용량 부족에 따른 사용자 요청으로 Claude가 하네스 밖에서 이어서 구현했다.
- phase의 각 step은 필요한 문서·인터페이스·AC를 자체적으로 포함한다. 이전 대화만 참조하지 않는다.
- 하네스가 실행한 step에서는 에이전트가 git commit·push를 하지 않는다. 커밋은 하네스가 담당한다.
- 검증용 dev/demo/fixture 서버는 Playwright webServer 또는 실행 시간 제한이 있는 Node/Python 검증 코드가 직접 시작하고 `finally`에서 자신이 시작한 자식만 종료한다. 종료 입력에 별도 승인이 필요한 대화형 도구 세션을 장시간 열어 두지 않는다. 이미 통과한 실제 검증은 관련 변경이 없으면 반복하지 않는다. 도구 세션 종료 실패만으로 서버가 남아 있다고 단정하지 말고 해당 로컬 포트 종료 여부를 확인한다. 승인 거부를 우회하지 않는다.
- 커밋 메시지는 conventional commits 형식(feat:, fix:, docs:, refactor:)을 따른다.

## 현재 실행 가능한 Acceptance Criteria

```bash
python3 -m pytest scripts/ -q --confcutdir=scripts --rootdir=scripts -p no:cacheprovider
node --test scripts/sample-mlit.test.ts
npm run check
npm run lint
npm test
npm run build
npm run test:e2e
```

임대 수집기만 검증할 때는 `npm run test:rental`(합성 자료, 요청 없음)을 쓴다. `npm run rental:collect`는 SUUMO에 실제로 요청하므로 검증용으로 실행하지 않는다. `npm run rental:schedule -- --on`은 사용자의 맥에 매일 수집을 등록하므로 사용자가 직접 실행한다. `rental:report`는 로컬 기록만 읽고, `rental:resume -- --confirm`은 사용자가 중단 이유를 확인한 뒤에만 쓴다.

첫 명령은 보호된 환경 파일이 있는 루트를 수집 탐색하지 않는 하네스 검증이다. 둘째는 외부 의존성 없는 사용자 샘플 도구의 합성 테스트다. E2E는 production build에 합성 RPC 서버를 연결해 지도·차트·키보드·모바일·오류 상태를 검증하며 실제 API·DB·배포 검증이 아니다.

## 제품 실행 명령과 경계

- `npm run dev`, `npm run dev:demo`, `npm run build`, `npm run start`는 `scripts/run-next.ts`를 통해 `.runtime/app`에서만 Next를 실행한다. Next를 저장소 루트에서 직접 실행하지 않는다.
- `prepareRuntime(root, target)`는 src·public·명시한 설정만 이름/확장자 검사 후 복사하고 심볼릭 링크·환경 파일·숨김 개인 경로를 따라가지 않는다. `.runtime/` 조상과 `.next`의 링크도 거부한다. node_modules만 설치된 로컬 의존성으로 연결한다.
- dev는 허용된 파일의 변경·삭제를 동기화한다. build/start는 같은 runtime·빌드를 사용한다. 공식 `--webpack` 모드로 링크된 의존성을 사용하며 Next 환경 로드 내부 플래그는 변경하지 않는다.
- 운영자 키·`NEXT_PUBLIC_` 변수는 Next 자식 환경에서 제외한다. demo는 dev에서만 명시적으로 허용하며 합성 자료에 필수 예시 고지를 표시한다.
- Vitest의 `envDir: false`로 환경 파일 자동 로드를 막는다. check/lint는 명시한 소스·설정만 검사한다.
- 최초 E2E 브라우저 설치는 `PLAYWRIGHT_BROWSERS_PATH=.runtime/browsers npm exec -- playwright install chromium`이다. E2E는 매번 격리 production build/start를 실행한다.
- 이후 제품 구현 step AC에는 `npm run check`, `npm run lint`, `npm test`, `npm run build`와 해당 기능의 E2E를 포함한다.
