# Step 0: rental-types

## 읽어야 할 파일

- `AGENT.md`
- `docs/PRD.md`
- `docs/ARCHITECTURE.md`
- `docs/ADR.md`
- `package.json`
- `tsconfig.json`
- `scripts/ingest/cli.ts`

PRD의 `개인용 임대 스크리너`, ARCHITECTURE의 `로컬 전용 임대`, ADR-013~015가 기준이다. 앞 step의 실제 코드를 읽고 인터페이스를 맞춘 뒤 작업한다.

## 작업

개인용 임대 수집기의 자료형, 값 해석, 조건 판정을 순수 함수로 만든다. 네트워크·DB·HTML은 다루지 않는다.

1. 연결: `tsconfig.json` include에 `scripts/rental/**/*.ts`, `package.json` lint 대상에 `scripts/rental`, `test`의 node --test 대상에 `scripts/rental/*.test.ts`를 추가하고 `test:rental`(`node --test scripts/rental/*.test.ts`)을 만든다. 의존성은 추가하지 않는다. scripts 안 import는 `scripts/ingest`처럼 `.ts` 확장자를 쓰고 Node의 타입 제거 실행과 호환되는 문법만 쓴다(enum·parameter property 금지).
2. `scripts/rental/types.ts`:

```ts
export interface Money { raw: string; yen: number | null }        // 해석 불가는 null. 0으로 바꾸지 않는다.
export interface StationAccess { raw: string; line: string | null; station: string | null; walkMinutes: number | null }
export interface RentalRow {
  id: string;                 // "jnc_" + 숫자 12자리
  sourceIds: string[];        // 같은 행의 bc 값(숫자 12자리). ID 유지율 비교용
  building: string; address: string; kind: string;
  floor: string; layout: string; areaM2: number;
  access: StationAccess[]; ageRaw: string; storiesRaw: string;
  rent: Money; fee: Money; deposit: Money; keyMoney: Money;
  detailUrl: string;          // https://suumo.jp/chintai/jnc_숫자/
}
```

3. `scripts/rental/values.ts`: `parseYen(raw): Money`, `parseArea(raw): number | null`, `parseAccess(raw): StationAccess`, `normalizeText(raw): string`, `monthlyTotal(rent, fee): number | null`.
   - 실제 표기: 임대료·보증금·사례금은 `20.5万円`·`43万円`·`-`, 관리비는 `15000円`·`-`, 면적은 `40.01m2`(sup 태그 때문에 `40.01m 2`일 수 있음), 역은 `都営大江戸線/牛込柳町駅 歩4分`.
   - `-`는 0엔이며 raw를 보존한다. 그 밖의 해석 불가·빈 문자열은 null이다. 만 엔 소수는 부동소수 오차 없이 정수 엔으로 바꾼다(20.7万円 = 207000). 천 단위 쉼표와 전각 숫자를 허용한다.
   - 버스(`バス`)가 들어간 역 접근은 도보 분으로 취급하지 않고 null로 둔다.
   - normalizeText는 NFKC와 공백 정리만 한다. 건물명을 유사하게 맞추는 추측은 하지 않는다.
   - rent나 fee가 null이면 monthlyTotal도 null이다.
4. `scripts/rental/conditions.ts`: `inCollectionScope(row): "in" | "out" | "unknown"`, `matchesDesired(row, options?: { includeStudio?: boolean }): boolean`, `nearestWalkMinutes(row): number | null`.
   - 수집 범위: 종류 `賃貸マンション`, 월 합계 207000 이하, 31.5㎡ 이상, 구조는 ワンルーム·1K·1DK·1LDK·1SK·1SDK·1SLDK. 역 도보는 제한하지 않는다. 합계만 null이면 unknown.
   - 희망 조건: 월 합계 180000 이하, 35㎡ 이상, 1K·1DK·1LDK와 **1SK·1SDK·1SLDK를 기본 포함(사용자 확정)**, 가장 가까운 역 도보 10분 이내. ワンルーム만 includeStudio일 때 포함한다. 합계나 도보가 null이면 false.
   - 경계값(정확히 207000·180000·31.5·35·10분)은 포함이며 각각 테스트한다.

## Acceptance Criteria

```bash
python3 -m pytest scripts/ -q --confcutdir=scripts --rootdir=scripts -p no:cacheprovider
node --test scripts/sample-mlit.test.ts
npm run check
npm run lint
npm run test:rental
node --test scripts/run-next.test.ts scripts/check-browser.test.mjs scripts/ingest/*.test.ts scripts/geo/*.test.mjs
npm exec -- vitest run --exclude tests/server/ward-map-browser.test.ts
npm run build
```

`ward-map-browser.test.ts`는 실제 Chromium이 필요해 이 샌드박스에서 실행할 수 없다. 이 phase는 웹 화면을 바꾸지 않으므로 여기서만 제외하며, 전체 `npm test`와 E2E는 phase가 끝난 뒤 하네스 밖에서 실행한다. 그 파일이나 `npm test`에서 해당 테스트를 빼지 않는다.

## 검증 절차

1. 의미 있는 테스트를 먼저 작성하고 실패를 실행으로 확인한 뒤 구현한다.
2. 위 AC를 직접 실행하고 AGENT CRITICAL·ARCHITECTURE 경계·ADR 스택 위반이 없는지 확인한다.
3. `phases/2-rental-collector/index.json`의 step 0만 갱신한다. 성공은 completed와 산출물·인터페이스·검증을 담은 한 줄 summary, 3회 수정 후 실패는 error와 구체 error_message, 사용자 개입이 필요하면 blocked와 구체 blocked_reason을 적고 즉시 중단한다.

## 금지사항

- suumo.jp에 요청하지 마라(fetch·curl·npm 스크립트 모두). 이유: 실제 수집은 하루 1회로 제한하며 첫 실행은 사용자에게 알린 뒤 한다.
- 실제 매물·건물명·매물 ID를 코드·fixture·문서·로그에 넣지 마라. 이유: 개인용 자료이며 Git에 남으면 안 된다.
- `src/`·`public/`·`tests/e2e/`를 수정하거나 임대 화면·읽기 경로·알림을 만들지 마라. 이유: 1~2주 관측 결과를 사용자와 확인한 뒤에만 구현한다.
- 의존성을 추가하지 마라. 이유: 필요한 기능은 Node 내장과 이미 설치된 jsdom으로 충분하다.
- `.env`·`.env.*`·`*.env`를 열람·검색·소싱·복사하지 마라. 이유: 사용자 보호 파일이다.
- 기존 테스트를 깨뜨리거나 삭제하지 마라.
- superpowers·별도 계획/worktree/위임 워크플로우를 쓰지 마라. 이유: 사용자가 이 하네스를 지정했다.
- git commit과 git push는 실행하지 마라. 커밋은 하네스가 담당한다.
