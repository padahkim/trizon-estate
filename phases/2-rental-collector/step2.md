# Step 2: rental-store

## 읽어야 할 파일

- `AGENT.md`
- `docs/PRD.md`
- `docs/ARCHITECTURE.md`
- `docs/ADR.md`
- `package.json`
- `scripts/rental/types.ts`
- `scripts/rental/values.ts`
- `scripts/rental/conditions.ts`
- `scripts/rental/list-parser.ts`

PRD의 `개인용 임대 스크리너`, ARCHITECTURE의 `로컬 전용 임대`, ADR-013~015가 기준이다. 앞 step의 실제 코드를 읽고 인터페이스를 맞춘 뒤 작업한다.

## 작업

로컬 SQLite 저장소를 만든다. 판정 로직은 넣지 않는다. Node 내장 `node:sqlite`의 `DatabaseSync`를 쓴다. 시작 전에 nodejs.org의 설치된 메이저 버전 공식 문서에서 안정성 표기를 확인하고 `docs/ADR.md` ADR-013에 결과 한 줄을 기록한다. 문서를 확인하지 못하면 미확인이라고 적는다.

`scripts/rental/store.ts`:

```ts
export type RunStatus = "running" | "complete" | "incomplete" | "halted";
export interface RunRecord { id: number; startedAt: string; finishedAt: string | null; dayJst: string; status: RunStatus; pagesFetched: number; pagesExpected: number | null; rowsSeen: number; reason: string | null }
export interface Observation { runId: number; listingId: string; rent: Money; fee: Money; deposit: Money; keyMoney: Money; total: number | null }
export interface ListingHistory { row: RentalRow; firstSeenRun: number; lastSeenRun: number; missedRuns: number; observations: Observation[] }
export type CutKind = "confirmed" | "relisted" | "initial-cost";
export interface CutEvent { kind: CutKind; runId: number; listingId: string; previousListingId: string | null; before: number | null; after: number | null; detail: string }
export function defaultDatabasePath(home: string): string   // <home>/Library/Application Support/personal-rental/rental.sqlite
export function openStore(path: string, options?: { readOnly?: boolean }): RentalStore
```

RentalStore 메서드: `beginRun(now)`, `markRequested(runId)`, `lastRequestedDay()`, `failRun(runId, status, reason, counts)`, `loadHistory()`, `commitRun(runId, rows, events, counts)`, `getHalt()`, `setHalt(reason, at)`, `clearHalt(at)`, `listRuns()`, `listEvents()`, `close()`. 시각은 인자로 받고 내부에서 현재 시각을 읽지 않는다.

규칙:

- 경로는 절대 경로만 받고, 심볼릭 링크를 해석한 실제 위치가 저장소 안이면 거부한다. `:memory:`는 테스트용으로 허용한다. 폴더는 0700, DB 파일은 0600으로 만든다.
- 외래 키를 켜고 스키마 버전을 `user_version`에 기록한다. 모르는 버전은 변경 없이 오류로 끝낸다.
- `commitRun`은 매물·관측·판정·missedRuns·실행 상태를 한 트랜잭션으로 바꾼다. 도중 오류면 전부 되돌린다. 본 매물은 missedRuns 0, 기존에 알던 매물 중 안 보인 것은 +1이다.
- `failRun`은 실행 기록만 바꾼다. 관측·missedRuns·판정에는 손대지 않는다.
- 동일한 판정(kind+listingId+previousListingId+runId, relisted는 kind+listingId+previousListingId)은 한 번만 저장한다.
- 매물의 최초 식별 정보(건물·주소·층·구조·면적)가 관측마다 달라질 수 있으므로 관측별로도 식별 정보를 저장해 판정이 직전 관측과 비교할 수 있게 한다. `Observation`에 필요한 필드를 추가한다.
- SQL 값은 바인딩만 쓴다. 이미지·담당자·HTML 원문은 저장하지 않는다.
- 테스트는 임시 폴더와 `:memory:`만 쓰고 실제 사용자 데이터 폴더를 만들거나 열지 않는다.

## Acceptance Criteria

```bash
python3 -m pytest scripts/ -q --confcutdir=scripts --rootdir=scripts -p no:cacheprovider
node --test scripts/sample-mlit.test.ts
npm run check
npm run lint
npm run test:rental
node --test scripts/run-next.test.ts scripts/check-browser.test.mjs scripts/ingest/*.test.ts scripts/geo/*.test.mjs
npm exec -- vitest run --exclude tests/server/ward-map-browser.test.ts
```

`ward-map-browser.test.ts`는 실제 Chromium이 필요해 이 샌드박스에서 실행할 수 없다. 이 phase는 웹 화면을 바꾸지 않으므로 여기서만 제외하며, 전체 `npm test`와 E2E는 phase가 끝난 뒤 하네스 밖에서 실행한다. 그 파일이나 `npm test`에서 해당 테스트를 빼지 않는다.

## 검증 절차

1. 의미 있는 테스트를 먼저 작성하고 실패를 실행으로 확인한 뒤 구현한다.
2. 위 AC를 직접 실행하고 AGENT CRITICAL·ARCHITECTURE 경계·ADR 스택 위반이 없는지 확인한다.
3. `phases/2-rental-collector/index.json`의 step 2만 갱신한다. 성공은 completed와 산출물·인터페이스·검증을 담은 한 줄 summary, 3회 수정 후 실패는 error와 구체 error_message, 사용자 개입이 필요하면 blocked와 구체 blocked_reason을 적고 즉시 중단한다.

## 금지사항

- suumo.jp에 요청하지 마라(fetch·curl·npm 스크립트 모두). 이유: 실제 수집은 하루 1회로 제한하며 첫 실행은 사용자에게 알린 뒤 한다.
- 실제 매물·건물명·매물 ID를 코드·fixture·문서·로그에 넣지 마라. 이유: 개인용 자료이며 Git에 남으면 안 된다.
- `src/`·`public/`·`tests/e2e/`를 수정하거나 임대 화면·읽기 경로·알림을 만들지 마라. 이유: 1~2주 관측 결과를 사용자와 확인한 뒤에만 구현한다.
- 의존성을 추가하지 마라. 이유: 필요한 기능은 Node 내장과 이미 설치된 jsdom으로 충분하다.
- `.env`·`.env.*`·`*.env`를 열람·검색·소싱·복사하지 마라. 이유: 사용자 보호 파일이다.
- 기존 테스트를 깨뜨리거나 삭제하지 마라.
- superpowers·별도 계획/worktree/위임 워크플로우를 쓰지 마라. 이유: 사용자가 이 하네스를 지정했다.
- git commit과 git push는 실행하지 마라. 커밋은 하네스가 담당한다.
