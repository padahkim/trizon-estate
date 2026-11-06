# trizon-estate MVP 계획안

작성일: 2026-11-07. 상태: **API 발급 대기 중 키 없는 앱 구현 선행**. 사용자 후속 지시에 따라 0-offline-mvp(11 step)와 1-live-data(4 step)를 작성·검증했다. 제품 구현 실행 전 훅 신뢰와 기존 변경 처리 확인이 남았다.

이 문서는 Antigravity 리뷰 의견과 사용자의 프레임워크 결정(**Next.js**), **Node.js 26 이상 최신 안정 버전 사용** 지시를 반영한 최신 MVP 계획안이다. 이번 검토에서는 이전 버전인 `docs/PRD.md`, `docs/ARCHITECTURE.md`, `docs/ADR.md`는 문서 역할과 구조만 참고하며, 세부 내용 차이를 이유로 이 계획을 과거 요구로 되돌리지 않는다. 확정 요구는 `AGENT.md`와 정식 문서 3종에 동기화했다. API 발급 대기 중 키 없는 앱 구현을 선행하고, 실제 샘플 후 데이터 기준을 최종화해 수집·공개 반영을 검증한다.

현재 저장소에는 Python 하네스와 문서만 있다. 제품 코드·패키지 설정·Supabase 로컬 설정과 마이그레이션·배포 연결은 아직 준비되지 않았으며, 루트 `plan.md`는 하네스의 `docs/*.md` 자동 주입 대상이 아니다.

## 1. 목표와 사용자가 확정한 범위

**한국어 사용자가 도쿄 23구의 중고 맨션 가격 분포를 둘러보고, 구를 선택해 가격 수준과 추이를 확인하는 공개 웹앱을 만든다.** 첫 MVP는 이 경험을 검증하는 데 집중한다.

- `/`에 접속하면 바로 23구 전체 지도를 보여준다. 별도 랜딩과 `/dashboard` 이동은 없다.
- 지도 색상은 최신 공표 분기의 지역별 **㎡당 가격 수준**을 나타낸다.
- 한 번에 한 구만 탐색한다. 다른 구를 누르면 해당 구 정보로 바뀐다.
- 중고 맨션 중 주택 용도 거래를 대상으로 한다.
- 지도는 최신 분기로 고정하고, 차트에서 최근 1·3·5년을 탐색한다.
- 새로고침과 재방문은 항상 전체 지도에서 시작한다.
- 프레임워크는 **Next.js (App Router)** 로 확정하며, TypeScript, Supabase 저장, 공식 `shadcn/ui` + Tailwind CSS 기반 UI, Vercel 배포 요구를 사용한다.

**제외:** 두 구 동시 비교, 탐색 조건 저장·공유, 지도 지표 전환, 정렬 가능한 비교표, 자동 분석, 로그인, 임대료, 개별 매물, 면적·거래량 필터, 알림, 관리자 화면, 자동 수집 일정.

## 2. 화면과 사용자 흐름

| 영역 | 내용 |
| --- | --- |
| 지도 | 23구 경계·구 이름·가격 색상·범례. 구 이름은 한국어·일본어 병기 |
| 선택 구 정보 | 구 이름, ㎡당 가격 중앙값, 전년 대비 변화율, 집계 건수(표본 적음 여부 포함) |
| 가격 차트 | 선택한 구의 분기별 가격. 기본 최근 5년, 1·3·5년 전환 |
| 최소 조작 | 전체 보기, 키보드로 사용할 수 있는 구 선택창 |
| 자료 설명 | 기준 분기·수집일·집계 기준·해석의 한계·필수 출처 및 가공 표기 |

데스크톱은 지도 옆에 정보와 차트를, 모바일은 지도 아래에 배치한다. 처음에는 구 선택 안내를 표시하고 선택 후 정보와 차트를 보여준다. 가격 단위의 기본안은 `만 엔/㎡`다.

```mermaid
flowchart TD
    A["접속·새로고침"] --> B["23구 전체 가격 지도"]
    B -->|"지도 또는 구 선택창"| C["선택 구의 가격·전년 대비·차트"]
    C -->|"다른 구 선택"| C
    C -->|"1·3·5년 선택"| D["차트 표시 기간 변경"]
    D --> C
    C -->|"전체 보기"| B
```

동작의 기본값:

- 같은 구를 다시 누르거나 지도 빈 공간을 눌러도 선택을 유지한다. 해제는 `전체 보기`로 한다.
- 차트 기간을 바꿔도 지도와 최신 통계의 기준 분기는 바뀌지 않는다.
- 모바일에서 구 선택 결과를 바로 확인하고 `차트 보기`로 차트에 이동할 수 있게 한다. 구 선택창은 지도 표시 실패 시에도 바로 조작할 수 있는 상단·접근 가능한 위치에 둔다.
- 자료 설명은 짧은 요약과 펼침 영역으로 제공하며 별도 설명 페이지는 만들지 않는다. 다음 필수 고지를 반드시 포함한다:
  - 국토교통성 부동산정보라이브러리(`XIT001`) 출처 URL 및 **원자료를 본 서비스가 집계·가공하여 작성한 통계임(국가가 직접 작성한 통계가 아님)** 명시.
  - 원자료의 개인정보 보호용 익명화 반올림(전유면적 5㎡ 단위 등) 및 분기별 공표 시차 안내.
  - 국토교통성 국토수치정보(`N03` 행정구역) 경계 자료 출처·가공 명시.
  - TradingView Lightweight Charts는 사용 버전의 `NOTICE`에 있는 귀속 문구를 자료 설명에 표시하고 TradingView 링크도 제공한다. 차트의 `attributionLogo: true`는 링크 조건을 충족하는 수단이며, 귀속 문구 표시도 함께 지킨다. [공식 귀속 안내](https://github.com/tradingview/lightweight-charts#license)
- 핵심 수치와 조작은 호버 없이 이용할 수 있게 한다.

## 3. 가장 작은 구현 구조

기술 구성은 **Next.js (App Router) + TypeScript strict mode + `shadcn/ui` + Tailwind CSS + MapLibre GL JS + Lightweight Charts + Supabase**로 고정한다.

- 런타임은 **Node.js 26 이상 최신 안정 버전**을 사용한다. 초기화 시 공식 릴리스와 Vercel 지원 목록을 확인해 양쪽에서 지원하는 최신 안정 메이저의 최신 패치를 선택한다(2026-11-07 확인 기준 **26.x LTS**, 27.x Alpha 제외). 로컬·검증 환경은 `.nvmrc`에 구체 버전을 고정하고, `package.json`의 `engines.node`와 Vercel 프로젝트 설정은 같은 메이저(현재 `26.x`)로 맞춘다. Vercel의 마이너·패치는 플랫폼이 자동 갱신하므로 로컬과의 패치 일치까지 요구하지 않는다. 패키지 버전은 lockfile로 고정한다. [Node.js 릴리스](https://nodejs.org/en/about/previous-releases), [Vercel 지원 버전](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions)
- Next.js는 Vercel 기본 지원으로 배포하므로 별도 프레임워크 어댑터를 두지 않는다.
- 루트 서버 컴포넌트(`src/app/page.tsx`)에서 `server-only` 경계가 적용된 단일 조회 함수를 5초 제한(`AbortSignal.timeout`)으로 `await`해 공개 집계 한 묶음을 전달한다. 별도 범용 REST API, Promise 스트리밍, 커스텀 캐시 저장소는 만들지 않는다.
- 서버 조회 실패·시간 초과는 `try/catch`로 잡아 전체 오류 페이지(`error.tsx`)로 보내지 않고 `{ marketData: null, error }` 형태로 화면에 전달한다. 오류·빈 자료 응답은 캐시하지 않으며, 정상 집계 응답에만 짧은 재검증 캐시를 허용한다.
- 선택 구와 기간은 클라이언트 컴포넌트 내부 상태로 관리한다. 전역 상태 라이브러리나 URL 동기화는 추가하지 않는다.
- 지도·차트는 `'use client'` 컴포넌트 마운트 후(`useEffect`) 초기화한다. 서버 렌더링 중 브라우저 전용 API를 호출하지 않으며, 인스턴스는 `ref`로 재사용해 데이터·선택 강조만 갱신하고 언마운트 시 자원과 리스너를 정리한다.
- 첫 지도는 외부 배경 타일과 외부 `.pbf` 폰트(glyph) 서버에 의존하지 않는다. 공식 `N03` 자료를 구 코드(`13101`~`13123`)별로 병합·단순화한 정적 GeoJSON과 구별 본토 내부 대표 좌표 1곳(임해부 매립지 섬 중복 라벨 방지)을 두고, 한·일 병기 구 이름은 **23개 HTML `Marker`** 로 렌더링한다.
- DB 접근은 별도 직접 SQL 드라이버(`pg` 등)를 추가하지 않고 `@supabase/supabase-js`의 **단일 Postgres RPC 호출**로 통일한다. [PostgREST 트랜잭션](https://docs.postgrest.org/en/stable/references/transactions.html)
  - **수집·반영(쓰기)**: 외부 API 수집과 검증을 모두 끝낸 뒤, `service_role` 전용 `SECURITY DEFINER` RPC 함수 1회 호출로 비공개 원본 교체와 공개 집계·메타데이터 갱신을 단일 트랜잭션에서 처리한다. 실패 시 기존 공개 자료가 그대로 유지된다.
  - **공개 조회(읽기)**: 웹 서버는 `anon` 키로 읽기 전용 조회 RPC 1회 호출을 수행해 메타데이터와 23구 집계를 단일 시점 스냅샷으로 읽는다.
- 별도 후보 버전·공개 포인터·버전 이력 시스템, 작업 대기열, 동시 수집 잠금은 만들지 않는다. 첫 운영은 수동 수집·반영 CLI 명령을 한 번씩 실행하는 방식으로 제한한다.
- 기존 Python 하네스를 유지하며 하네스의 Next.js 엔트리 예외 규칙(`scripts/tdd_guard.py`)과 맞춘다.

### DB와 화면 전달의 최소 계약

실제 API 샘플을 확인한 뒤 DB step에서 구체 스키마·RPC와 마이그레이션을 작성한다.

| 저장 대상 | 최소 계약 |
| --- | --- |
| 비공개 원본 | 원천 구분·분기(`YYYY-QN`)·수집일을 식별한다. **`(원천 구분, 분기)` 단위**로 교체해 같은 해 다른 분기를 덮어쓰거나 중복 누적하지 않는다. 가격·면적이 같다는 이유로 서로 다른 거래를 합치지 않는다 |
| 구·분기 집계 | `(구 코드, 분기)`는 유일하다. 구 코드는 23구 허용 목록(`13101`~`13123`), 건수는 0 이상의 정수, 유효 가격은 유한한 양수로 제한한다 |
| 현재 집계 메타데이터 | 단일 행으로 기준 분기·수집일·집계 대상·표본 기준을 저장하고 집계와 같은 RPC 트랜잭션에서 갱신·조회한다 |

서버는 다음 공개 자료만 직렬화해 화면에 전달한다. 원본이나 DB 클라이언트 객체는 전달하지 않는다.

| 자료 | 전달할 필드 |
| --- | --- |
| `MarketData` | `referenceQuarter`, `collectedAt`, 적용한 집계·표본 기준(`minSampleCount`, `lowSampleThreshold`), `wards` |
| 구별 자료 | `wardCode`, `points`, `latestYoyPct`, `yoyStatus` (`'ok' \| 'missing_current' \| 'missing_prior'`) |
| 분기별 자료 | `quarter`, `priceYenPerM2`, `sampleCount`, `status` (`'ok' \| 'low_sample' \| 'insufficient_sample' \| 'no_data'`) |

- 분기는 `YYYY-Q1`~`YYYY-Q4`, 수집일은 시간대가 포함된 ISO 8601 문자열로 통일한다. 각 구는 대상 20개 분기를 중복 없이 오름차순으로 모두 포함하며 결측 분기도 `priceYenPerM2: null`과 `status`로 채운다.
- 가격은 엔/㎡ 단위의 숫자 또는 `null`, 변화율은 퍼센트 단위의 숫자 또는 `null`로 전달한다. 단위 변환(`만 엔/㎡`)·표시 반올림은 화면에서만 한다.
- `insufficient_sample`·`no_data`는 서버에서부터 가격을 `null`로 만들고, `low_sample`(기본안 10~29건)은 가격을 유지한 채 `status: 'low_sample'`로 내려 화면이 표본 임계값을 다시 계산하지 않게 한다.
- 전년 대비(`latestYoyPct`)는 기준 분기와 4분기 전(`referenceQuarter - 4Q`) 가격이 모두 숫자(`ok` 또는 `low_sample`)일 때만 계산한다. 정상적인 `0%`를 자료 부족으로 취급하지 않는다.
- 차트 컴포넌트는 `'YYYY-QN'`을 분기 기준일(`'YYYY-MM-DD'`)로 매핑하고 축·크로스헤어 포매터로 다시 `'YYYY-QN'`을 표시한다. Lightweight Charts의 단일 `LineSeries`는 `WhitespaceData` 구간을 직선으로 이어 버리므로, **연속 유효 구간별로 `LineSeries`를 분리(전체 분기 시간축은 `WhitespaceData` 시리즈로 고정)하거나 `HistogramSeries`를 사용**해 결측 구간이 보간되지 않게 한다.

### 집계·정제 규칙과 사전 샘플 확인 항목

- 공식 API `XIT001`의 **거래가격 정보(`priceClassification=01`)** 한 종류만 요청하고, 응답에서도 거래가격 구분 및 `Type === "中古マンション等"`과 주택 용도 조건을 검증해 성약가격(`02`)이나 타 유형이 섞이지 않게 한다.
- 수집 CLI는 **기준 분기(`--quarter YYYY-QN`)를 명시 인자**로 받아 역산한 **정확히 20개 분기**(기준 분기가 Q1~Q3이면 6개 연도에 걸침)를 분기 단위로 순차 조회·교체한다. 최신 전년 비교 분기(`referenceQuarter - 4Q`)도 이 20개 분기 안에 포함된다.
- `TradePrice`(총액)와 `Area`(면적)는 앞뒤 공백 없는 전체 숫자 문자열 정규식을 통과한 양수 행만 계산에 포함한다. `"2000㎡以上"` 같은 상한 표기 문자열에 `parseFloat`를 써서 `2000`으로 오인하는 일이 없게 제외 건수로 분리한다.
- 구·분기 대표 가격은 거래별 `총액 / 면적`의 중앙값이다. 집계 건수는 정제 후 계산에 사용한 공개 자료 행 수이며 전체 시장 거래량으로 설명하지 않는다.
- 23구 전체 중앙값과 전분기 대비는 계산하지 않는다. 모든 구는 동일한 `referenceQuarter`를 사용한다.
- 표본 `10건 미만` 숨김(`insufficient_sample`), `10~29건` 표본 적음 표시(`low_sample`)는 기본 제안안이다. 사전 API 샘플 확인에서 실제 23구 분기별 건수 분포와 `Use`(용도) 실제 값 분포를 확인한 뒤 확정한다.

## 4. 필수 오류 처리와 보안

| 상황 | 최소 처리 |
| --- | --- |
| 서버 조회 시간 초과·실패 | 조회를 5초로 제한한다. 실패 시 전체 오류 페이지 대신 기본 지도 화면과 오류 안내·새로고침 재시도를 표시하며 오류 결과를 캐시하지 않는다 |
| 공개 자료 없음 | 조회 실패와 구분해 아직 반영된 공개 집계 자료가 없음을 표시한다 |
| 특정 구·분기의 자료 부족 | `status`에 따른 사유(`표본 부족`·`거래 자료 없음`)를 표시하고 유효한 과거 구간은 유지한다. 차트 결측 구간은 선을 끊어 보간하지 않는다 |
| 전년 비교 자료만 부족 | 최신 가격은 표시하고 전년 대비만 비교 불가 사유를 표시한다 |
| 지도 표시 실패 | 상단·접근 가능한 구 선택창으로 구 정보와 차트를 그대로 이용한다 |
| 차트 표시 실패 | 선택 구의 핵심 수치는 유지하고 차트 영역에 오류 안내·새로고침을 제공한다. 별도 대체 표는 만들지 않는다 |
| 수집·공개 집계 반영 실패 | 기존 공개 자료를 유지한다. `XIT001`의 무데이터 `404`와 인증·스키마 오류, 일시적 네트워크/5xx·429 오류(초회 포함 최대 3회 재시도)를 구분해 처리한다 |

보안 조건:

- 원본·수집 기록은 비공개 스키마(또는 RLS 전면 차단 테이블)에 두고, `anon` 역할에는 공개 집계 조회 RPC(및 필요한 읽기 권한)만 명시적으로 부여한다. 마이그레이션에서 기본 권한(`PUBLIC`)을 회수하고 공개 역할의 원본 조회·임의 쓰기·반영 RPC 실행 차단을 테스트로 검증한다. [Supabase API 보안](https://supabase.com/docs/guides/api/securing-your-api)
- 웹 서버 조회에는 읽기 전용 `SUPABASE_ANON_KEY`만 사용하고, 고권한 `SUPABASE_SERVICE_ROLE_KEY`와 `MLIT_API_KEY`는 운영자 로컬 수집 환경에만 둔다(Vercel 환경변수 미등록 권장).
- 모든 비밀·서버 환경변수에 **`NEXT_PUBLIC_` 접두사 사용을 금지**하고 Next.js 웹 서버의 DB 조회·환경변수 모듈에는 `import 'server-only'`를 선언해 클라이언트 번들 유입을 빌드 시점에 차단한다. 운영자 수집 CLI의 DB 쓰기·환경변수 모듈은 `scripts/` 아래에 분리하고 웹앱에서 가져오지 않는다. CLI는 `server-only`가 붙은 웹 모듈을 가져오지 않으며, 공용 정제·집계 순수 함수만 공유한다. 일반 Node 실행에서 `server-only`의 기본 진입점은 예외를 발생시키므로 CLI에 일괄 적용하지 않는다. [공식 패키지 진입점](https://github.com/vercel/next.js/blob/canary/packages/next/src/compiled/server-only/package.json), [기본 진입점 동작](https://github.com/vercel/next.js/blob/canary/packages/next/src/compiled/server-only/index.js)
- 공개 요청으로 수집·재집계·임의 SQL·외부 URL 요청을 실행하는 라우트를 만들지 않는다. 오류 원문·인증 헤더·환경변수·원본 거래를 응답이나 로그에 출력하지 않는다.
- 구 이름 등은 일반 텍스트로 렌더링한다. 보안 헤더(CSP) 적용 시 MapLibre Web Worker가 동작하도록 `worker-src 'self' blob:`을 반드시 포함해 프로덕션 빌드에서 검증한다.
- `.gitignore`에 `.env.*`(`!.env.example`), `.vercel/`, `coverage/`, `test-results/`, `playwright-report/` 제외를 반영했으며, 에이전트는 `.env`·`.env.*`·`*.env`를 열람·검색·소싱·전달하지 않고 합성 값과 비식별 결과만 사용한다.

## 5. 정식 문서 반영 상태와 구현 순서

사용자 후속 지시에 따라 **확정 요구 동기화 → 키 없는 구현 phase → 실제 샘플·데이터 기준 최종화 → DB·실데이터·배포 검증 phase** 순서로 진행한다. 미정 데이터 기준을 생산 기본값으로 확정하지 않으며 샘플 확인이 무관한 앱 구현을 막지 않는다.

### 5-1. 정식 문서 동기화 대상 및 남은 사전 확인

1. **정식 문서 4종 동기화 (확정 범위 반영 완료, 샘플 후 데이터 기준 최종화 필요)**:
   - `AGENT.md`: Node.js 26 이상 최신 안정 버전, Next.js + 공식 `shadcn/ui`, 단일 `/` 지도·단일 구 탐색, 단일 RPC 원자성, 웹 서버와 CLI의 모듈 경계, `NEXT_PUBLIC_` 금지, 출처·귀속 표기 및 `worker-src 'self' blob:`을 최신 계획에 맞춘다. 기존 Node 22+ 기준을 그대로 재주입하지 않는다.
   - `docs/PRD.md`: 최신 확정 범위와 화면 흐름, 사전 샘플 확인 후 확정한 집계·표본 기준, 오류·결측 처리와 출처·귀속 표시를 반영한다.
   - `docs/ARCHITECTURE.md`: Next.js App Router(`src/app/`, `public/`) 구조, 웹 서버와 CLI의 분리, 5초 제한 조회, 단일 RPC 읽기/쓰기, `N03` 정적 GeoJSON + 23개 HTML `Marker`, 차트 결측 단절 및 런타임·배포 조건을 반영한다.
   - `docs/ADR.md`: 기존 ADR의 틀을 유지하고 합의된 최신 결정과 미확정 제안을 구분해 갱신한다.
2. **공식 API 샘플 분포 확인 (미완료)**:
   - 사용자가 직접 실행한 `XIT001` 샘플의 비식별 요약 결과(`Type`·`Use`·`Area`·`TradePrice` 필드 형태 및 구별 건수 분포)로 주택 용도 필터와 표본 임계값(`10`·`29`건 기본안), 표시 소수점 자릿수만 최종 확정한다(에이전트는 `.env`를 직접 열거나 소싱하지 않음).
   - 사전 도구 `scripts/sample-mlit.ts`와 합성 테스트를 추가했다. Node 26 기본 기능만 사용하며 환경 파일을 직접 읽지 않는다. 사용자가 프로젝트 터미널에서 아래 명령을 실행한 후 완료 여부만 알려 주면 에이전트는 생성된 비식별 JSON을 확인할 수 있다. `.env`를 인자로 전달하는 아래 명령은 사용자 전용이며 에이전트가 실행하지 않는다.

     ```bash
     node --env-file=.env scripts/sample-mlit.ts --latest > /private/tmp/trizon-estate-mlit-sample.json
     ```

   - `--latest`는 완료된 분기부터 최대 8분기를 조회해 도쿄 거래가격이 있는 최신 후보를 찾는다. 공식 전국 공표일을 증명하는 기능은 아니므로 후보 분기는 공식 공표 안내와 대조한다. 그 후보 포함 20분기의 23구 건수·Use/Purpose 교차 분포·숫자 필드 형태만 저장하며 원본 행·주소·가격·키는 출력하지 않는다.
   - `--quarter YYYY-QN`으로 공표가 확인된 분기를 직접 지정할 수도 있다. 주택 필터·표본 기준은 도구가 자동 확정하지 않는다.

### 5-2. 하네스 구현 순서 (`prompts/harness.md` 기준)

전체 MVP 구현과 API 발급 대기 중 선행 작업은 사용자 지시로 승인되었다. 별도의 일반 계획 승인을 다시 요청하지 않는다. 모든 step은 필요한 파일·시그니처·제약·테스트·실행 AC를 자체 포함하며 실제 지시문은 phases에 둔다.

| Phase | Step | 이름 | 범위 |
| --- | --- | --- | --- |
| 0-offline-mvp | 0 | project-setup | Node/Next/Tailwind/shadcn, 보호 환경 파일 없는 실행 경계·스크립트·초기 smoke |
| 0-offline-mvp | 1 | market-contract | 23구·20분기 공개 타입/검증·미정 정책 인자·합성 fixture |
| 0-offline-mvp | 2 | domain-aggregation | 엄격 숫자·정제·중앙값·상태·YoY·정책 주입 |
| 0-offline-mvp | 3 | ingest-cli | 일반 Node CLI·20분기 transport·재시도·반영1회, 모의 검증 |
| 0-offline-mvp | 4 | server-market-data | server-only·anon RPC1회·5초·안전한 빈/오류·합성 RPC 테스트서버 |
| 0-offline-mvp | 5 | ward-geometry | 공식 N03 자산·23구 병합/단순화·본토 대표좌표 |
| 0-offline-mvp | 6 | ward-map | 실제 MapLibre·가격척도·23개 Marker·범례·오류·정리 |
| 0-offline-mvp | 7 | price-chart | 실제 차트·연속구간 결측 단절·1/3/5년·키보드 상세 읽기 |
| 0-offline-mvp | 8 | ward-panel | 요약/사유/0%·기간조작·자료설명/출처/귀속 |
| 0-offline-mvp | 9 | explorer-screen | 선택창·로컬상태·전체보기·반응형 화면 통합·명시적 demo |
| 0-offline-mvp | 10 | e2e-verification | production 합성RPC·데스크톱/모바일/키보드·CSP/비밀경계·시각검토 |
| 1-live-data | 0 | sample-criteria | 실제 샘플·공표분기·필터/표본/표시 기준 확정 |
| 1-live-data | 1 | db-schema-rpc | 실제 로컬 Supabase·권한/RLS·단일 RPC·원자성/멱등 테스트 |
| 1-live-data | 2 | ingest-publish | 검증된 전용 DB 대상·실제 수집/적재·익명 읽기 |
| 1-live-data | 3 | release-verification | Vercel 대상/권한 확인·실제 배포/브라우저·운영 문서 |

0-offline-mvp에는 MLIT 키·클라우드 프로젝트·Docker가 필요하지 않다. 합성 자료는 명시적 dev:demo 및 테스트에만 제공하고 개발 화면에 실제 통계가 아니라는 표시를 둔다. 정상 운영의 빈/오류를 합성으로 자동 대체하지 않는다. 주택/표본 기준은 명시 인자로 주입하고 실제 값은 1-live-data에서 확정한다.

공통 AC는 아래와 같다. step0이 실제 npm 스크립트와 실행 경계를 먼저 제공한다. UI 통합/최종 step에는 npm run test:e2e, DB step에는 npm run test:db를 추가한다.

```bash
python3 -m pytest scripts/ -q --confcutdir=scripts --rootdir=scripts -p no:cacheprovider
node --test scripts/sample-mlit.test.ts
npm run check
npm run lint
npm test
npm run build
```

```bash
python3 scripts/validate_phase.py --all
python3 scripts/execute.py 0-offline-mvp
```

실제 샘플·사용자 권한이 준비되기 전 1-live-data는 실행하지 않는다. step 안에서 직접 commit/push·중첩 execute·별도 workflow를 사용하지 않는다. push는 별도 요청이 없으므로 수행하지 않는다.

필수 검증:

1. 전체 지도 → 구 선택 → 기간 변경(1·3·5년) → 다른 구 선택 → 전체 보기가 데스크톱·모바일·키보드에서 모두 동작한다.
2. 상한 문자열(`"2000㎡以上"`) 제외, 중앙값, 전년 대비, 결측, 정상 `0%`, 표본 경계값(`no_data`·`insufficient_sample`·`low_sample`·`ok`)이 서버와 지도·차트에서 일치하며 차트 결측 구간이 직선으로 이어지지 않는다.
3. 같은 분기 재수집으로 건수가 누적되지 않고 다른 분기를 지우지 않으며, 반영 실패 시 기존 공개 자료가 보존되고 갱신 중 조회에서도 메타데이터와 집계가 섞이지 않는다.
4. `anon` 키로 정상 공개 집계만 읽을 수 있고 원본 조회·임의 쓰기·반영 RPC 호출이 차단되며, 클라이언트 번들·응답에 비밀키와 `SUPABASE_ANON_KEY`가 노출되지 않는다.
5. DB 조회 지연·실패나 지도 초기화 실패 시에도 전체 오류 페이지 없이 안내·재시도 또는 구 선택창 이용이 가능하며, 구·기간 조작 시 추가 외부 API·DB 요청이 발생하지 않는다.

## 6. 사용자 사전 준비사항 (빠른 진행을 위한 체크리스트)

MLIT API 신청은 진행하되 발급 대기 중에는 키 없이 앱 구현을 진행한다. 아래 값은 실제 샘플·DB 반영·배포에 도달할 때 준비한다.

> **주의 (파일 위치)**: 프로젝트 루트의 `.env` 파일(사용자 전용, 에이전트 접근 금지)에 각 키의 상세 발급 URL·메뉴 경로 주석이 정리되어 있다. 채팅창에 비밀키 원문을 붙여 넣지 않고 루트 `.env` 파일에만 직접 값을 채워 저장하면 된다(`.gitignore`에 `.env` 및 `.env.*` 제외 반영 완료).

### 6-1. 루트 `.env`에 준비할 키와 발급처 요약

| 환경변수 | 필수 여부 | 어디서 어떻게 얻는가 |
| --- | --- | --- |
| `MLIT_API_KEY` | **필수 (최우선)** | [국토교통성 API 이용신청 페이지](https://www.reinfolib.mlit.go.jp/api/request/)에서 약관 동의 → `個人`(또는 `法人`)·성명·이메일·소재지·이용목적(`データを活用したサービスの開発・提供`) 입력 후 신청. **약 5영업일** 후 이메일로 구독 키 수령(스팸함 확인 필수) |
| `SUPABASE_URL` | **필수** | [Supabase Dashboard](https://supabase.com/dashboard)에서 프로젝트 생성(리전: 도쿄 `ap-northeast-1` 권장) → `Project Settings` → `Data API` → `Project URL` |
| `SUPABASE_ANON_KEY` | **필수** | `Project Settings` → `API Keys` → `Publishable key`(`sb_publishable_...`) 또는 `Legacy API Keys` 탭의 `anon` 키 (`NEXT_PUBLIC_` 접두사 금지) |
| `SUPABASE_SERVICE_ROLE_KEY` | **필수 (로컬 CLI용)** | `Project Settings` → `API Keys` → `Secret keys`(`sb_secret_...`) 또는 `Legacy API Keys` 탭의 `service_role` 키 (Vercel에는 미등록) |
| `SUPABASE_PROJECT_ID` / `SUPABASE_ACCESS_TOKEN` | 선택 | `Project Settings` → `General` → `Reference ID` 및 [Account Tokens](https://supabase.com/dashboard/account/tokens) (`npx supabase login`으로 대체 가능) |

### 6-2. 도구·계정 연결 체크리스트 (필요 시점별)

| 준비 항목 | 필요한 시점 | 용도 및 확인 사항 |
| --- | --- | --- |
| **`MLIT_API_KEY`** | **실제 샘플·적재 단계** | 실제 `XIT001` 샘플 확인 및 실제 적재에 필요. 신청 후 대기 중에는 0-offline-mvp 구현을 진행 |
| **Docker 실행 환경** (Docker Desktop / OrbStack) | `db-schema-rpc` step | 로컬 `supabase start`로 클라우드 영향 없이 마이그레이션·RLS·RPC 권한 테스트 실행 |
| **Supabase 클라우드 프로젝트** (`URL`, `ANON_KEY`, `SERVICE_ROLE_KEY`) + `supabase login` | 클라우드 DB 적재 시 | Supabase CLI 버전을 개발 의존성·lockfile에 고정하고 해당 버전의 `--help`로 원격 대상 지정을 확인한다. CLI v3의 `db push` 기본 대상은 로컬이므로, 클라우드 반영은 대상 프로젝트를 확인한 `supabase db push --remote`로 수행한다. 비대화형 원격 변경의 `--yes`는 승인된 배포 절차에서만 사용한다. [공식 v3 변경 안내](https://supabase.com/changelog/supabase-cli-v3) |
| **Vercel 연결** (Vercel MCP 인증 또는 `vercel login`, 배포할 팀/프로젝트명) | 최종 프리뷰·프로덕션 배포 시 | Vercel 프로젝트에는 **`SUPABASE_URL`과 `SUPABASE_ANON_KEY` 2개만** 환경변수로 등록 (`MLIT_API_KEY`·`SUPABASE_SERVICE_ROLE_KEY`는 등록 불필요) |

### 6-3. 별도 발급·결제가 필요 없는 항목

- **지도 타일·폰트 API 키 불필요**: Mapbox·MapTiler·Google Maps 키를 쓰지 않고 자체 정적 23구 GeoJSON과 HTML 마커를 사용한다.
- **23구 행정구역 경계(`N03`) API 키 불필요**: 국토교통성 국토수치정보 공개 데이터로 별도 인증 키 없이 준비한다.
- **로그인·OAuth·외부 캐시(Redis 등) 키 불필요**: 인증과 별도 캐시 인프라를 사용하지 않는다.

## 7. 사전 확인 실행 기록 (2026-11-07)

아래는 관측 결과다. 제품 구현·실데이터 적재·배포 완료를 의미하지 않는다.

| 확인 | 결과 | 남은 조치 |
| --- | --- | --- |
| Node | 로컬 26.13.0, 공식 최신 안정 LTS·Vercel 26.x 지원 확인 | 초기화 시 재확인·설정 고정 |
| Codex 로그인 | ChatGPT 로그인 상태 확인 | 추가 로그인은 현재 불필요 |
| Codex CLI | PATH의 0.159.0은 README 최소 0.167.0보다 낮음. npm 레지스트리에서 0.167.0 확인 | 이후 프로젝트 CLI의 승인된 업데이트 경로로 0.167.0 설치 성공·버전 재확인 완료 |
| 프로젝트 훅 | .codex/hooks.json의 위험 명령·TDD 두 정의 확인, hooks 기능 활성화 확인 | 정의 확인과 신뢰는 다름. 사용자가 프로젝트 CLI /hooks에서 현재 두 훅 검토·신뢰 확인 필요 |
| 기존 변경 | 시작 시 AGENT.md 수정, plan.md·UI.md·docs/archive·.vscode 미추적 확인 | 입력 문서는 본 작업 범위. .vscode와 archive 처리 답변 대기. 임의 stash·삭제·커밋 없음 |
| MLIT 키 | 상속된 셸에 MLIT_API_KEY 없음. 환경 파일은 읽지 않음 | 사용자 실행 샘플 JSON 대기 |
| Supabase | 연결 계정에 trizon·trizon-42-qa만 조회됨 | 전용 trizon-estate 프로젝트 대상·권한 필요. 기존 DB 변경 없음 |
| Vercel | 연결된 도구에서 trizon-estate 이름 프로젝트 검색 결과 없음 | 최종 배포 시 팀/프로젝트 확인·연결 |
| Docker | PATH와 일반 Docker Desktop·OrbStack CLI 경로에서 찾지 못함 | 사용자 별도 Docker 경로/환경 확인 또는 설치·시작 |
| 하네스 테스트 | 범위 제한 명령으로 115개 통과 | 제품 검증과 구분 |
| 샘플 도구 | 의미 있는 실패 확인 후 구현, 합성 테스트 15개 통과 | 실제 API 결과 확인은 별도 |
| 문서 가드 | AGENT·루트 docs의 템플릿 검사 통과. UI 데이터 삽입 표기는 꺾쇠로 정리 | 샘플 후 PRD·ADR 미정 기준 최종화 |

최신 상태: 키 없는 0-offline-mvp 11개 step과 1-live-data 4개 step을 생성했고 validate_phase.py --all로 두 phase 검증을 통과했다. CLI 0.167.0 업데이트도 완료했다. 현재 세션에서 프로젝트 CLI는 사용자 세션/daemon 접근 권한 오류로 훅 화면을 열지 못해 사용자 /hooks 신뢰 확인과 기존 .vscode/archive 커밋 처리 답변을 기다린다. 두 확인 후 execute.py 0-offline-mvp로 진행하며, API 키는 앱 구현의 선행 조건이 아니다. 실행기는 아직 호출하지 않았다.
