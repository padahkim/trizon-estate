# 아키텍처

2026-11-07 `plan.md`·`docs/UI.md`의 확정 사항을 동기화한 구현 계약. 사용자 후속 지시에 따라 API 발급 대기 중 앱·지도·차트·범용 집계/수집기·합성 테스트를 먼저 구현한다. 샘플 미확정 기준은 PRD를 따르고 실제 수집·공개 반영 전에 최종화한다.

## 기술 구성

- Next.js App Router, TypeScript strict, 공식 shadcn/ui·Tailwind CSS, MapLibre GL JS, TradingView Lightweight Charts, Supabase PostgreSQL·supabase-js.
- Node.js 26 이상에서 공식 안정판·Vercel 지원이 겹치는 최신 메이저의 최신 패치. 확인한 로컬·공식 안정판은 26.13.0 LTS, Vercel은 26.x. 초기화 시 재확인해 `.nvmrc` 패치·`engines.node`/Vercel 메이저 고정. Alpha 제외.
- Next.js Vercel 기본 배포. 별도 어댑터·직접 SQL 드라이버·전역 상태 라이브러리 없음. 패키지·Supabase CLI는 설치 시 호환성을 확인해 lockfile 고정.
- Python 3.10+ 기존 harness 유지. 계획·실행은 `prompts/harness.md`와 `scripts/execute.py`.

## 예정 디렉터리

```text
src/
  app/                 # page/layout/loading, 고정 다크 CSS·메타데이터
  components/
    ui/                # 공식 shadcn/ui primitives
    market/            # 탐색 상태·선택창·요약·설명
    map/               # 지도 수명주기·마커·범례
    chart/             # 차트 수명주기·결측·상세 읽기
  types/               # Quarter, WardCode, MarketData
  lib/
    domain/            # 순수 분기·정제·집계·검증
    server/            # server-only 환경변수·조회
    geo/               # 구 이름·대표 좌표
public/
  geo/                 # 공식 N03 파생 23구 GeoJSON
  fonts/               # 필요 시 라이선스 포함 로컬 서체
scripts/
  sample-mlit.ts        # 사용자 전용 사전 확인
  ingest/              # 운영자 환경변수·XIT001·반영 CLI
supabase/
  config.toml
  migrations/
  tests/               # 역할 권한·무결성·원자성
tests/e2e/             # 프로덕션 빌드 Playwright
phases/                # 기존 harness 단계·상태
.runtime/              # 환경 파일 없는 격리 실행 작업공간 (git 제외)
```

예정 경로는 step 설계에서 구체화한다. CLI는 웹 `src/lib/server/`를 가져오지 않고 순수 domain만 공유한다. 일반 Node에서 예외를 내는 `server-only`를 CLI에 붙이지 않는다. 웹의 환경변수·DB 조회 모듈에는 `import 'server-only'`를 둔다.

## 데이터 흐름과 공개 계약

```text
운영자 --quarter → 20분기 XIT001 순차 수집·검증 → 정제·중앙값·전년 동기
 → service_role 반영 RPC 1회 → 원본 교체 + 집계/메타데이터 (한 트랜잭션)

/ 서버 컴포넌트 → server-only 조회 (5초 제한) → anon 읽기 RPC 1회
 → 검증한 공개 MarketData 또는 빈/오류 → 클라이언트 탐색 상태
```

지도 이동·구 선택·기간 변경은 전달받은 자료만 사용한다. 범용 REST API·브라우저 Supabase·공개 수집/재집계·임의 SQL/URL 라우트는 만들지 않는다.

- PRD 공개 계약을 TypeScript와 런타임 스키마로 공유한다. 정확히 23구×20분기, 기준 분기 끝, 중복·누락 없음, 오름차순, 유한 값·상태/가격/건수 일관성·시간대 포함 수집일을 검증한다.
- `insufficient_sample`·`no_data` 가격과 비교 불가 변화율은 서버부터 null. 표본 기준은 메타데이터에 포함한다.
- `loadMarketData(): Promise<MarketResult>`는 환경변수 부족·조회·권한·타임아웃·스키마 오류를 `marketData: null, error: 'unavailable'`로 변환한다. 유효한 빈 응답은 `marketData: null, error: null`이다.
- 실제 조회 전체에 `AbortSignal.timeout(5000)`을 적용한다. 오류 원문·키·인증 헤더를 로그/응답에 넣지 않는다.
- MVP는 무캐시로 시작할 수 있다. 캐시를 도입하면 정상 집계에만 짧은 재검증, 오류·빈 결과 캐시 금지.
- `page.tsx`에서 한 번 await한다. Promise 스트리밍·범용 서버 상태 저장소를 만들지 않는다. 로딩·빈·실패 상태도 화면 크기와 다크 테마를 유지한다.

## DB 계약과 권한

- 원본·수집 기록은 비공개 스키마에 둔다. 공개 집계·메타데이터도 테이블 직접 접근보다 조회 RPC만 노출하는 구조를 우선한다.
- 원본은 원천/분기/행 순번으로 구분한다. 안정적 원천 ID 없이 가격·면적으로 중복 제거하지 않는다.
- 반영 입력에 정확히 20개 원천/분기(빈 분기 명시), 460개 구/분기 집계와 단일 기준 메타데이터를 검증한다.
- 구/분기 유일성·구 허용 목록·분기 형식·건수 비음수 정수·가격 양수/유한성·상태별 nullability를 DB에서도 강제한다.
- 단일 반영 RPC가 해당 원천/분기만 교체하고 공개 집계·메타데이터를 갱신한다. 오류를 삼키지 않고 전체 롤백한다. 수집·검증 완료 전 쓰지 않는다.
- 단일 조회 RPC는 메타데이터와 전체 집계를 같은 SQL 문/스냅샷으로 반환한다. HTTP 쿼리 여러 개를 조합하지 않는다.
- PUBLIC·anon·authenticated의 원본/수집 기록·직접 쓰기·반영 실행 권한을 회수한다. 공개 역할은 읽기 RPC만 실행한다. 노출 테이블에는 RLS, 비공개에도 방어적 RLS.
- 반영은 service_role 전용. 필요한 SECURITY DEFINER는 고정 search_path·스키마 한정명을 쓰고 PUBLIC EXECUTE를 명시 회수한다. 조회에는 불필요한 고권한을 추가하지 않는다.
- 후보 버전·포인터·이력·동시 수집 잠금·큐 없음. 운영자가 수동으로 한 번씩 수집한다.
- 로컬 Supabase에서 역할 전환·공개 조회·원본/반영/직접 쓰기 차단·부분 실패 롤백·재수집 멱등성·다른 분기 보존·읽기 일관성을 테스트한다. 기존 클라우드 프로젝트를 테스트 대상으로 쓰지 않는다.

## 지도

- 공식 N03를 구 코드별 병합·단순화해 정확히 23개 feature로 만든다. geometry·좌표계·중복·용량·출처를 검증한다.
- 각 구 본토 내부 대표 좌표 1개와 한·일 HTML Marker 23개. 섬 중복 라벨·외부 타일·glyph 서버 없음.
- client mount effect에서 MapLibre를 한 번 생성해 ref 재사용. 데이터·선택은 source/paint/feature state로 갱신하고 전체 보기는 fitBounds.
- 범례는 기준 분기 전체 유효 가격에서 계산한다. 구·기간 선택은 입력이 아니다. 동일값·전체 결측·반올림 경계 중복도 처리한다.
- 마커·맵·리스너·ResizeObserver 정리. 초기화·WebGL 오류는 지도 영역에서 처리하고 구 선택창 유지.

## 차트와 탐색 상태

- 페이지 client component의 `selectedWardCode`, `rangeYears`로 관리한다. URL·localStorage·복원 없음.
- 차트는 mount 후 한 인스턴스를 유지하고 series data·visible range만 갱신한다. unmount 시 구독·observer·chart 자원 정리.
- 분기 문자열을 분기 시작일로 매핑하고 축·크로스헤어를 분기로 포맷한다.
- 단일 LineSeries의 whitespace만으로 결측 단절을 보장하지 않는다. 전체 분기 시간축은 whitespace 시리즈로 고정하고 **연속 유효 구간별 LineSeries**로 나눈다. 한 점은 marker 표시, 빈 축 시리즈는 가격 척도에 영향 없음.
- 상세 읽기·이전/다음·방향키·크로스헤어가 같은 선택 분기 상태를 공유한다. 기간 변경 시 선택 분기를 범위 안으로 조정한다. 빈 기간도 기간 조작 유지.
- 구 요약·지도는 항상 기준 분기이며 차트 상세와 독립이다. 차트 실패 시 구 요약 유지. notice·링크·attributionLogo 유지.

## 비밀·CSP·검증

- NEXT_PUBLIC_ 금지. 웹은 SUPABASE_URL·SUPABASE_ANON_KEY만, MLIT_API_KEY·SUPABASE_SERVICE_ROLE_KEY는 운영자 환경만 사용한다.
- 에이전트는 보호된 `.env`·`.env.*`·`*.env`를 읽거나 검색·소싱·전달하지 않는다. 합성 값·사용자 제공 비식별 결과만 사용한다.
- CSP에 `worker-src 'self' blob:`을 포함하고 Next.js·로컬 서체·지도·차트가 함께 동작하는지 프로덕션 브라우저로 확인한다.
- 번들·RSC 응답에 키·원본·DB 객체가 없는지 합성 식별자로 검증한다. 실제 비밀을 테스트 인자로 넘기지 않는다.
- 초기화 step에서 실제 dev/check/lint/test/build/test:e2e, DB·수집 step에서 test:db/ingest를 제공하고 AGENT에 기록한다.
- 정제·집계·0%·경계·색상·차트 단절·오류 단위 테스트, DB 권한/원자성 테스트, 프로덕션 데스크톱·모바일·키보드 E2E를 수행한다.
- E2E는 사용자 환경 파일 없이 합성 RPC fixture를 쓴다. 실제 API 수집·클라우드 적재·배포 검증과 구분한다.
- 보호된 환경 파일을 자동 로드하는 Next.js 명령은 허용된 소스·자산·설정을 명시적으로 복사한 `.runtime/` 작업공간에서 실행할 수 있다. 환경 파일·.git·개인 설정은 복사하지 않는다. dev 소스 변경 동기화와 build/start의 같은 runtime 사용을 검증한다.
- 별도 dev:demo 명령에서만 합성 자료를 사용하고 예시 표시를 붙인다. production에서는 demo를 허용하지 않으며 정상 빈/오류 응답을 합성으로 대체하지 않는다. E2E는 합성 RPC 서버를 통해 실제 서버 조회 경로를 검증한다.
- Supabase CLI v3는 로컬 기본. 공식 --help 확인 후 원격은 확인된 프로젝트에 --remote 명시. 로컬 검증과 대상·권한 확인 후 원격 변경·배포한다.
- 배포·상태·로그는 Vercel MCP 우선. 웹용 두 변수와 Node 메이저를 확인한다. push는 별도 요청이 있을 때만 한다.

공식 참고: [Node](https://nodejs.org/en/about/previous-releases), [Vercel](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions), [Next.js](https://nextjs.org/docs/app/getting-started/installation), [Supabase 보안](https://supabase.com/docs/guides/api/securing-your-api), [CLI v3](https://supabase.com/changelog/supabase-cli-v3), [차트 귀속](https://github.com/tradingview/lightweight-charts#license).
