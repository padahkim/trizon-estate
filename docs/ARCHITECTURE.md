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

지도 이동·구 선택·기간 변경은 전달받은 자료만 사용한다. 범용 REST API·브라우저 Supabase·공개 수집/재집계·임의 SQL/URL 라우트는 만들지 않는다. 유일한 예외는 아래 `로컬 전용 임대`의 읽기 경로이며 공개 배포판에서는 동작하지 않는다.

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

### N03 정적 경계 자산 (step 5, 2026-11-08 확인)

- 공식 [2026년 N03 안내](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html)의 **도쿄 배포본만** 사용한다. [공식 ZIP](https://nlftp.mlit.go.jp/ksj/gml/data/N03/N03-2026/N03-20260101_13_GML.zip)은 인증 없이 내려받으며 기준일은 **2026-01-01**이다. GeoJSON 항목은 `N03-20260101_13.geojson`, 구 코드는 `N03_007`이다.
- 이용조건은 **CC BY 4.0**이다. [국토수치정보 이용약관](https://nlftp.mlit.go.jp/ksj/other/agreement_01.html)에 따라 국토교통성 출처와 본 서비스의 병합·단순화·좌표 변환 가공 사실을 표시한다. 원전의 국토지리원 복제 승인 표기도 출처 파일에 보존한다. 경계 미확정 지역의 잠정 경계는 공식 원자료의 한계다.
- 원본은 **JGD2011 경위도(EPSG:6668, GRS80)**이며 GeoJSON 배열은 경도·위도 순이다. Mapshaper의 `-proj wgs84 from=EPSG:6668`로 WGS84 경위도에 맞춘다. 이 경로는 datum 이동을 0으로 근사하며 시점·보정 격자를 적용하지 않는다. 단순화한 탐색 지도용이고 측량 정밀도의 변환을 주장하지 않는다. 출력은 **RFC 7946 / EPSG:4326**, 경도·위도 순서이며 이전 `crs` 속성을 제거하고 소수점 6자리로 출력한다.
- `scripts/geo/build-wards.mjs`는 원본 SHA-256을 먼저 검사하고 `13101`~`13123`의 118개 feature만 선택한다. 도쿄·구명·유효 도형·좌표 범위를 검사한 뒤 **한 레이어의 공유 arc topology**에서 `-clean -dissolve N03_007`을 적용한다. 좌표 정밀도 축소 때 생길 수 있는 미세한 겹침을 피하도록 공유 경계를 정리한다. 각 구를 따로 단순화하지 않는다.
- `-explode -simplify weighted interval=20m keep-shapes -clean -dissolve N03_007`로 작은 섬 component도 보호하며 20m 간격의 weighted Visvalingam 단순화를 적용한다. 20m는 알고리즘의 거리 매개변수이며 위치 오차 상한은 아니다. 실제 118개 polygon component를 유지하며 31,242개 좌표를 5,596개로 줄였다. 최종 파일은 **131,612바이트**이고 500KB 미만으로 제한한다.
- JSTS로 원본·결과 Polygon/MultiPolygon 유효성, 내부 면적 겹침 없음, 단순화 전후 동일한 56쌍의 공유 경계 인접 관계, 도쿄 23구 범위(경도 139.5~140, 위도 35.5~35.95), 구별 유일성을 검사한다. 각 구 최대 면적의 본토 polygon 내부점을 한 개만 생성하며 결과와 단순화 전 본토 모두의 내부인지 확인한다. 섬마다 라벨을 만들지 않는다.
- 공개 계약: `/geo/tokyo-wards.geojson`은 정확히 23개 feature를 구 코드 오름차순으로 담는다. `id`와 `properties.wardCode`는 5자리 `WardCode`이며 `nameKo`·`nameJa`는 기존 `WARDS`와 같다. `src/lib/geo/ward-labels.ts`의 `WARD_LABELS`는 같은 순서의 `{wardCode, nameKo, nameJa, coordinates: readonly [longitude, latitude]}` 23개다. 마커·지도 UI는 후속 step에서 연결한다.
- `public/geo/tokyo-wards.source.json`에 출처 URL·자료일·확인일·이용조건·좌표계/근사 변환·가공 명령·도구 버전·원본/결과/라벨 SHA-256·크기를 기록한다. 도구는 개발 의존성인 Mapshaper 0.7.101·JSTS 2.12.1로 lockfile에 고정한다. 원자료·ZIP·임시파일은 저장소에 넣지 않는다. 평소 테스트는 커밋된 자산과 작은 합성 가공 입력만 사용하며 네트워크를 요구하지 않는다.

재현 명령(환경 파일을 읽거나 전달하지 않음):

```bash
npm ci --ignore-scripts --cache .runtime/npm-cache
curl --fail --location --max-time 60 \
  https://nlftp.mlit.go.jp/ksj/gml/data/N03/N03-2026/N03-20260101_13_GML.zip \
  -o /tmp/trizon-N03-20260101_13_GML.zip
python3 - <<'PYCODE'
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile
archive = Path('/tmp/trizon-N03-20260101_13_GML.zip')
assert sha256(archive.read_bytes()).hexdigest() == '94f10b26256566db970dd74b09d614f059c1e8a432f9244ac9c4add76c32ff16'
with ZipFile(archive) as source:
    content = source.read('N03-20260101_13.geojson')
assert sha256(content).hexdigest() == '4a26ebbc6e8fbdbe3042780e4ed4577c0bdb0fa6b50114353b595f06d55e48ca'
Path('/tmp/N03-20260101_13.geojson').write_bytes(content)
PYCODE
npm run geo:build -- /tmp/N03-20260101_13.geojson
```

원본 해시가 다르면 즉시 중단한다. 공식 자료가 갱신되면 출처·기준일·해시를 검토하고 테스트와 자산을 함께 갱신하며 검사를 끄지 않는다. `npm test`는 가공·홀/섬 대표점·공유 경계·출처/결과 해시 테스트도 실행한다.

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

## 로컬 전용 임대

2026-12-20 추가. 수집기·판정·보고서는 `scripts/rental/`에 구현했고 합성 자료로 검증했다. 2026-12-24에 읽기 경로(`src/app/api/rental/`, `src/lib/server/rental.ts`)와 화면(`src/components/rental/`)을 추가했다. 2026-12-20에 조건을 좁힌 이전 검색으로 실제 수집 1회를 정상 완료했다(27페이지, 거부·중단 없음). 조건 없는 전체 검색(약 96페이지)의 실제 실행과 ID 유지 여부는 아직 확인하지 않았다. 제품 규칙은 PRD의 `개인용 임대 스크리너`를 따른다. 명령은 `rental:collect`·`rental:schedule`(launchd 자동 수집, ADR-017)·`rental:app`·`rental:report`·`rental:resume`이다. 수집기와 화면이 함께 쓰는 스키마 버전·필터 계약은 `src/lib/rental/contract.ts`에 둔다.

```text
맥의 하루 1회 실행 → scripts/rental/ 수집기 (웹과 별도 프로세스)
 → 목록 순차 요청·파싱·검증 → 인하 판정 → 로컬 SQLite (저장소 밖, 실행 단위 트랜잭션)

임대 전환 클릭 → 임대 화면 코드 지연 로드 → 로컬 전용 읽기 경로 → SQLite 읽기 전용
```

### 공개 차단

- 임대는 전용 로컬 실행 명령에서만 켠다. 실행기가 매번 상속된 임대 설정을 지우고, 그 명령에서만 다시 설정한다. 기본 dev·build·start와 Vercel에서는 꺼진다.
- 꺼져 있으면 서버가 전환 표시 여부를 false로 내리고 읽기 경로는 404를 반환한다. 화면에서 숨기는 것만으로 차단했다고 보지 않는다.
- 켜져 있으면 `127.0.0.1`에만 바인딩하고 요청의 Host도 로컬 주소인지 확인한다. Vercel 환경에서는 설정이 있어도 거부한다.
- 매물은 Supabase·Vercel·Git·`public/`·`src/`·`.runtime/`·로그·테스트 fixture에 넣지 않는다. 공개판에는 자료가 없어 설정을 실수해도 보여줄 매물이 없어야 한다. 테스트는 합성 매물만 쓴다.
- DB 기본 위치는 저장소 밖의 사용자 데이터 폴더다. 환경 파일은 쓰지 않는다.

### 수집기

- 동시 요청 없이 순차 실행한다. 간격 10초 이상, 하루 1회, 실행 잠금으로 중복 실행을 막는다. 시작할 때 robots.txt를 다시 확인하고 대상 경로가 금지되면 중단한다.
- 403·429·CAPTCHA·로그인 요구·예상 밖 리다이렉트는 즉시 중단하며 재시도하지 않는다. 브라우저 위장·IP 변경·CAPTCHA 우회를 하지 않는다. 다음 실행은 사용자가 확인할 때까지 멈춘다. 일시적인 네트워크·5xx만 초회 포함 최대 3회 시도한다.
- 페이지 누락, 응답 페이지 번호 불일치, 빈 페이지, 필수 항목 파싱 실패, 실행 중 마지막 페이지 번호의 큰 변동이 있으면 불완전 실행으로 기록한다. 화면의 `N件`은 중개사 광고 총수이고 목록은 같은 매물을 묶으므로 행 수와 비교하지 않는다(2026-12-20 확인: 125,069건, 243페이지, 첫 페이지 141행). 불완전 실행은 관측 이력·사라짐 횟수·인하 판정을 바꾸지 않는다.
- 저장: 실행 기록, 매물(원천 ID·건물·동네·층·구조·면적·역/도보·건축 연수·원문 링크), 관측(임대료·관리비·보증금·사례금의 원문과 엔 환산), 판정(종류·이전/현재 관측·근거).
- 파싱과 판정은 네트워크·DB 없는 순수 함수로 분리하고 합성 HTML과 관측 순서로 테스트한다. 자동 테스트는 SUUMO에 요청하지 않는다.

### 화면과 성능

- 지도 인스턴스 하나를 유지하고 모드에 따라 색·범례·선택 가능 구만 바꾼다. 전환할 때 지도를 다시 만들지 않는다.
- 첫 화면은 매매 조회 1회만 수행하며 임대 DB를 열지 않는다. 임대 화면 코드와 자료는 처음 전환할 때 읽는다.
- 읽기 경로는 허용한 필터·정렬만 받고 필요한 열을 50행씩 반환한다. 임의 SQL·URL 입력은 받지 않는다. 인하 판정은 수집 때 끝내고 조회 때 다시 계산하지 않는다.
- 임대 DB 없음·수집 전·조회 실패는 임대 영역 안에서 안내하며 매매 화면에 영향을 주지 않는다.
- 검증: 기본 production 실행에 전환·임대 응답이 없음, 임대 자료가 많아도 첫 화면의 요청이 늘지 않음, 전환 전후 지도 인스턴스가 같음을 E2E로 확인한다.
