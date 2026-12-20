# Step 4: polite-fetch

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
- `scripts/rental/store.ts`
- `scripts/rental/judge.ts`

PRD의 `개인용 임대 스크리너`, ARCHITECTURE의 `로컬 전용 임대`, ADR-013~015가 기준이다. 앞 step의 실제 코드를 읽고 인터페이스를 맞춘 뒤 작업한다.

## 작업

SUUMO에 예의 있게 요청하는 계층을 만든다. fetch·대기·시계는 인자로 주입하며 **이 step에서 실제 suumo.jp에 요청하지 않는다.** 테스트는 주입한 가짜 fetch만 쓴다.

`scripts/rental/robots.ts`: `isAllowed(robotsText: string, userAgent: string, pathWithQuery: string): boolean`

- 가장 구체적으로 일치하는 User-agent 그룹(없으면 `*`)의 규칙을 쓰고, `*`와 끝의 `$`를 지원하며 가장 긴 일치가 이긴다. 길이가 같으면 Allow. 그룹의 Crawl-delay도 `crawlDelaySeconds(robotsText, userAgent): number | null`로 읽는다.

`scripts/rental/fetch.ts`:

```ts
export const USER_AGENT = "personal-rental-checker/1.0";
export class HaltError extends Error { reason: string }        // 즉시 중단 + 사용자 확인 전 재개 금지
export class IncompleteError extends Error { reason: string }  // 이번 실행만 실패
export function listUrl(page: number): string
export function createPoliteClient(deps: { fetch: typeof fetch; sleep: (ms: number) => Promise<void>; now: () => number; random: () => number }): { robots(): Promise<string>; listPage(page: number): Promise<string> }
```

- listUrl은 고정된 `https://suumo.jp/jj/chintai/ichiran/FR301FC001/`에 다음 매개변수만 넣는다: ar=030, bs=040, ta=13, sc=13104(신주쿠구), cb=0.0, ct=21.0(21만 엔 이하. 20.7만 바로 바깥 단위), co=1(관리비 포함), et=9999999, mb=30(31.5㎡ 바로 바깥 단위), mt=9999999, cn=9999999, ts=1(맨션), po1=12(합계 낮은 순), pc=50, page. page는 1~200 정수만 받는다. 구조(md) 필터는 넣지 않는다. S 유형이 md=04에 포함되는지 확인되지 않았고 빠지면 안 되기 때문이다.
- 이 값은 2026-12-20 목록 페이지의 검색 폼에서 읽었으며 결과에 실제 적용되는지는 첫 실제 수집에서 확인한다. summary에 검증됐다고 쓰지 않는다.
- 모든 요청(robots·재시도 포함)의 시작 간격은 10초 + 무작위 0~5초 이상이며 Crawl-delay가 더 크면 그것을 쓴다. 동시에 호출돼도 순차 처리한다.
- User-Agent는 위 값 그대로 쓴다. 브라우저로 위장하지 않고 쿠키·Referer·프록시를 쓰지 않는다. 이메일·사용자·프로젝트 이름을 넣지 않는다.
- redirect는 manual이다. 3xx, 401·403·407·429·451, 파서의 CHALLENGE·LOGIN은 HaltError이며 재시도하지 않는다. 그 밖의 4xx와 NOT_A_LIST는 재시도 없이 IncompleteError다.
- 네트워크 오류·30초 시간 초과·5xx만 같은 요청을 초회 포함 최대 3회 시도하고 실패하면 IncompleteError다. 단 503에 Retry-After가 있으면 HaltError다.
- robots.txt가 200이 아니면 목록을 요청하지 않는다(거부 상태는 HaltError, 나머지는 IncompleteError). 목록 경로가 금지되면 HaltError다.
- HTML content-type이 아니거나 본문이 5MB를 넘으면 IncompleteError다. 본문을 오류·로그에 넣지 않는다.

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
3. `phases/2-rental-collector/index.json`의 step 4만 갱신한다. 성공은 completed와 산출물·인터페이스·검증을 담은 한 줄 summary, 3회 수정 후 실패는 error와 구체 error_message, 사용자 개입이 필요하면 blocked와 구체 blocked_reason을 적고 즉시 중단한다.

## 금지사항

- suumo.jp에 요청하지 마라(fetch·curl·npm 스크립트 모두). 이유: 실제 수집은 하루 1회로 제한하며 첫 실행은 사용자에게 알린 뒤 한다.
- 실제 매물·건물명·매물 ID를 코드·fixture·문서·로그에 넣지 마라. 이유: 개인용 자료이며 Git에 남으면 안 된다.
- `src/`·`public/`·`tests/e2e/`를 수정하거나 임대 화면·읽기 경로·알림을 만들지 마라. 이유: 1~2주 관측 결과를 사용자와 확인한 뒤에만 구현한다.
- 의존성을 추가하지 마라. 이유: 필요한 기능은 Node 내장과 이미 설치된 jsdom으로 충분하다.
- `.env`·`.env.*`·`*.env`를 열람·검색·소싱·복사하지 마라. 이유: 사용자 보호 파일이다.
- 기존 테스트를 깨뜨리거나 삭제하지 마라.
- superpowers·별도 계획/worktree/위임 워크플로우를 쓰지 마라. 이유: 사용자가 이 하네스를 지정했다.
- git commit과 git push는 실행하지 마라. 커밋은 하네스가 담당한다.
