# Step 1: list-parser

## 읽어야 할 파일

- `AGENT.md`
- `docs/PRD.md`
- `docs/ARCHITECTURE.md`
- `docs/ADR.md`
- `package.json`
- `scripts/rental/types.ts`
- `scripts/rental/values.ts`
- `scripts/rental/conditions.ts`

PRD의 `개인용 임대 스크리너`, ARCHITECTURE의 `로컬 전용 임대`, ADR-013~015가 기준이다. 앞 step의 실제 코드를 읽고 인터페이스를 맞춘 뒤 작업한다.

## 작업

SUUMO 임대 목록 HTML을 `RentalRow[]`로 바꾸는 순수 함수를 만든다. 이미 설치된 `jsdom`을 사용하며 스크립트 실행·하위 자원 로드를 켜지 않고 사용 후 window를 닫는다. 이미지·담당자·문의 정보는 읽거나 반환하지 않는다.

`scripts/rental/list-parser.ts`:

```ts
export interface ListPage { currentPage: number; lastPage: number; advertisedCount: number | null; rows: RentalRow[]; problems: string[] }
export class ListPageError extends Error { code: "NOT_A_LIST" | "CHALLENGE" | "LOGIN" }
export function parseListPage(html: string): ListPage
```

2026-12-20에 확인한 실제 구조(값은 바꾸어 합성 fixture로 쓴다):

- 건물: `div.cassetteitem`. 종류 `.cassetteitem_content-label`, 이름 `.cassetteitem_content-title`, 주소 `.cassetteitem_detail-col1`, 역 `.cassetteitem_detail-col2 .cassetteitem_detail-text`(여러 개), `.cassetteitem_detail-col3`의 첫 div는 `築6年`(`新築` 가능), 둘째 div는 층수 설명.
- 호실: 건물 안 `tr.js-cassette_link`(건물마다 tbody가 여러 개). 층은 클래스 없는 td의 `7階`다. 표 머리의 `cassetteitem_other-col03`에 대응하는 셋째 td이며 `B1階`·`1-2階`·`-`도 올 수 있다.
- 금액: `.cassetteitem_price--rent`, `--administration`, `--deposit`, `--gratuity`. 구조 `.cassetteitem_madori`, 면적 `.cassetteitem_menseki`(`40.01m<sup>2</sup>`).
- ID: `a.js-cassette_link_href`의 href `/chintai/jnc_000000000000/`. bc: 행 안 `input[name="bc"]`의 value. 상세 URL은 ID로 다시 만들고 href를 그대로 쓰지 않는다.
- 페이지: `ol.pagination-parts` 안 `li.pagination-current`가 현재, 링크들의 page 값 중 최대가 마지막. 페이지 이동이 없으면 1/1. 현재가 마지막이면 현재 번호가 lastPage다.
- 광고 총수: `.paginate_set-hit`의 `125069件`. **행 수와 비교하지 않는다.** 중개사 광고 총수이고 목록은 중복을 묶기 때문이다.
- 목록 아래 `希望の条件に近い物件`은 PR 영역이므로 행에 섞지 않는다.

규칙:

- ID·건물명·주소·종류·구조·면적 중 하나라도 없거나 해석되지 않는 행은 버리고 problems에 `필드명:행 순번`만 넣는다. 매물 내용이나 HTML 조각을 problems·오류 메시지에 넣지 않는다.
- 금액이 해석되지 않는 행은 버리지 않고 yen null로 남긴다.
- 목록 표지(`.paginate_set-hit`)도 건물도 없으면 ListPageError다. CAPTCHA·접근 확인 화면은 CHALLENGE, 로그인 화면은 LOGIN, 나머지는 NOT_A_LIST다. 정상 페이지에도 로그인 링크와 폼이 있으므로 목록 표지가 있으면 CHALLENGE·LOGIN으로 보지 않는다.
- 조건에 맞는 매물 0건(표지는 있고 건물 없음)은 정상 빈 결과다.
- fixture는 `scripts/rental/fixtures.ts`의 HTML 생성 함수로 만들고 건물명·주소·ID는 명백한 합성 값(`합성맨션A`, `jnc_900000000001`)만 쓴다. `fixtures.ts`도 대응하는 작은 테스트를 먼저 둔다(훅 요구).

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
3. `phases/2-rental-collector/index.json`의 step 1만 갱신한다. 성공은 completed와 산출물·인터페이스·검증을 담은 한 줄 summary, 3회 수정 후 실패는 error와 구체 error_message, 사용자 개입이 필요하면 blocked와 구체 blocked_reason을 적고 즉시 중단한다.

## 금지사항

- suumo.jp에 요청하지 마라(fetch·curl·npm 스크립트 모두). 이유: 실제 수집은 하루 1회로 제한하며 첫 실행은 사용자에게 알린 뒤 한다.
- 실제 매물·건물명·매물 ID를 코드·fixture·문서·로그에 넣지 마라. 이유: 개인용 자료이며 Git에 남으면 안 된다.
- `src/`·`public/`·`tests/e2e/`를 수정하거나 임대 화면·읽기 경로·알림을 만들지 마라. 이유: 1~2주 관측 결과를 사용자와 확인한 뒤에만 구현한다.
- 의존성을 추가하지 마라. 이유: 필요한 기능은 Node 내장과 이미 설치된 jsdom으로 충분하다.
- `.env`·`.env.*`·`*.env`를 열람·검색·소싱·복사하지 마라. 이유: 사용자 보호 파일이다.
- 기존 테스트를 깨뜨리거나 삭제하지 마라.
- superpowers·별도 계획/worktree/위임 워크플로우를 쓰지 마라. 이유: 사용자가 이 하네스를 지정했다.
- git commit과 git push는 실행하지 마라. 커밋은 하네스가 담당한다.
