# Step 3: cut-judge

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

PRD의 `개인용 임대 스크리너`, ARCHITECTURE의 `로컬 전용 임대`, ADR-013~015가 기준이다. 앞 step의 실제 코드를 읽고 인터페이스를 맞춘 뒤 작업한다.

## 작업

가격 인하 판정을 순수 함수로 만든다. 네트워크·DB·현재 시각을 쓰지 않는다.

`scripts/rental/judge.ts`:

```ts
export function judgeCuts(input: { runId: number; history: ListingHistory[]; rows: RentalRow[] }): CutEvent[]
```

history는 이번 실행 반영 전의 **정상 실행만** 담고 있다. rows는 이번 정상 실행에서 저장할 행이다.

- 식별 정보 = 정규화한 건물·주소·층·구조·면적이 모두 같음. 유사 일치는 하지 않는다. 층이 `-`이거나 비어 있으면 재등록 추정에 쓰지 않는다.
- confirmed: 같은 ID, 직전 관측과 식별 정보가 같고 월 합계가 내려감. 임대료가 내려도 관리비가 올라 합계가 같거나 오르면 인하가 아니다. 어느 쪽 합계든 null이면 판정하지 않는다. null이던 관측을 건너뛰어 더 과거와 비교하지 않는다.
- initial-cost: 같은 ID·같은 식별 정보에서 보증금 또는 사례금이 직전 관측보다 내려감. 실행·매물당 한 건으로 합치고 detail에 어떤 항목이 얼마에서 얼마로 바뀌었는지 적는다. before·after에는 두 항목의 합을 넣되 하나라도 null이면 null로 둔다. 월 합계 인하와 동시에 생길 수 있다.
- relisted: ID가 다르고 식별 정보가 같으며, 이전 ID가 이번 실행까지 포함해 정상 실행에서 2회 연속 보이지 않고, 새 ID의 최초 관측 실행이 이전 ID의 마지막 관측 실행보다 뒤이며, 새 ID의 최초 합계가 이전 ID의 마지막 합계보다 낮음.
  - 새 광고가 이전 광고 소멸 다음 날 바로 올라오는 경우가 많다. 그때는 이전 ID의 미관측이 1회뿐이므로 보류하고, 이전 ID가 2회째 보이지 않는 실행에서 판정한다. 이때 새 ID는 이미 history에 있을 수 있다.
  - 같은 식별 정보의 ID가 한 번이라도 같은 실행에 둘 이상 함께 보였으면 다른 호실일 수 있으므로 그 식별 정보 전체를 재등록 추정에서 제외한다.
  - 이전 후보가 여럿이면 마지막 관측이 가장 최근인 하나만 쓴다.
  - 새 ID가 이번 실행에 보이지 않으면 판정을 보류한다.
- 첫 관측은 인하가 아니다. 사라짐을 계약 완료로 표현하지 않는다.
- 입력 순서와 무관하게 결과 순서가 같아야 한다.

위 규칙마다 여러 실행을 이어 붙인 시나리오 테스트를 작성한다: 하락·상승·동일, 관리비 상쇄, 식별 정보 변경, null, 1회 미관측 후 복귀, 다음 날 재등록 보류 후 판정, 동시 중복, 더 비싼 재등록, 초기비용만 하락, 동시 하락. 저장소와 함께 쓰는 통합 테스트 하나로 같은 판정이 다음 실행에서 중복 저장되지 않음도 확인한다.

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
3. `phases/2-rental-collector/index.json`의 step 3만 갱신한다. 성공은 completed와 산출물·인터페이스·검증을 담은 한 줄 summary, 3회 수정 후 실패는 error와 구체 error_message, 사용자 개입이 필요하면 blocked와 구체 blocked_reason을 적고 즉시 중단한다.

## 금지사항

- suumo.jp에 요청하지 마라(fetch·curl·npm 스크립트 모두). 이유: 실제 수집은 하루 1회로 제한하며 첫 실행은 사용자에게 알린 뒤 한다.
- 실제 매물·건물명·매물 ID를 코드·fixture·문서·로그에 넣지 마라. 이유: 개인용 자료이며 Git에 남으면 안 된다.
- `src/`·`public/`·`tests/e2e/`를 수정하거나 임대 화면·읽기 경로·알림을 만들지 마라. 이유: 1~2주 관측 결과를 사용자와 확인한 뒤에만 구현한다.
- 의존성을 추가하지 마라. 이유: 필요한 기능은 Node 내장과 이미 설치된 jsdom으로 충분하다.
- `.env`·`.env.*`·`*.env`를 열람·검색·소싱·복사하지 마라. 이유: 사용자 보호 파일이다.
- 기존 테스트를 깨뜨리거나 삭제하지 마라.
- superpowers·별도 계획/worktree/위임 워크플로우를 쓰지 마라. 이유: 사용자가 이 하네스를 지정했다.
- git commit과 git push는 실행하지 마라. 커밋은 하네스가 담당한다.
