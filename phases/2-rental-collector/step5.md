# Step 5: collect-command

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
- `scripts/rental/fetch.ts`
- `scripts/rental/robots.ts`

PRD의 `개인용 임대 스크리너`, ARCHITECTURE의 `로컬 전용 임대`, ADR-013~015가 기준이다. 앞 step의 실제 코드를 읽고 인터페이스를 맞춘 뒤 작업한다.

## 작업

앞 step을 연결해 하루 1회 실행하는 명령을 만든다. 테스트는 가짜 client·임시 DB만 쓰며 **실제 suumo.jp에 요청하지 않는다. `npm run rental:collect`를 `--help` 외의 인자로 실행하지 않는다.**

`scripts/rental/collect.ts`: `collect(deps: { store; client; now: () => Date }): Promise<CollectResult>`
`scripts/rental/cli.ts`와 `package.json`의 `rental:collect`(`node scripts/rental/cli.ts collect`), `rental:resume`(`node scripts/rental/cli.ts resume`).

순서와 규칙:

1. 중단 표시가 있으면 요청 없이 끝낸다(종료 코드 3). `rental:resume -- --confirm`으로 사용자가 직접 해제해야만 재개된다. 자동 해제하지 않는다.
2. 일본 시간 기준 같은 날 이미 요청을 보낸 실행이 있으면 성공·실패와 관계없이 요청 없이 끝낸다(종료 코드 0, 이유 출력). 우회 옵션을 만들지 않는다.
3. DB 옆 잠금 파일로 중복 실행을 막는다. 배타적으로 만들고 PID를 기록한다. 남은 잠금의 PID가 살아 있지 않을 때만 회수한다. 정상·오류·SIGINT·SIGTERM에서 자신의 잠금만 지운다. 비정상 종료로 남은 running 실행은 다음 시작 때 incomplete로 정리한다.
4. 첫 요청 직전에 markRequested로 기록한 뒤 robots.txt → 1페이지 → 마지막 페이지까지 순차로 읽는다. 마지막 페이지는 각 응답에서 갱신한다. 상한은 120페이지이며 1페이지에서 상한을 넘는 것이 확인되면 나머지를 요청하지 않고 incomplete로 끝낸다.
5. 다음이면 incomplete다: 응답의 currentPage가 요청과 다름, 2페이지 이상인데 빈 페이지, problems가 하나라도 있음, lastPage가 처음보다 10%와 2페이지 중 큰 값을 넘게 변함, 전체 매물 0건, 주소가 `東京都新宿区`로 시작하지 않는 행이 있음. 마지막 두 조건은 검색 조건이 적용되지 않았거나 구조가 바뀌었음을 뜻할 수 있다.
6. 실행 중 순위 변동으로 같은 ID가 여러 페이지에 나오면 마지막 값 하나만 쓴다. 중복 수는 결과에 센다.
7. 저장할 행 = 수집 범위가 in 또는 unknown인 행 + 이미 아는 ID의 행. 범위를 벗어난 기존 매물을 사라진 것으로 오인하지 않기 위해서다.
8. 전부 성공했을 때만 judgeCuts → commitRun을 한다. HaltError는 failRun(halted)+setHalt, IncompleteError와 예상 밖 오류는 failRun(incomplete)이다.

CLI: `--help`, `--db <절대경로>`(기본 defaultDatabasePath). 모르는 인자는 종료 코드 2. 완료 0, 불완전 1, 중단 3. 출력은 한국어로 실행 상태·페이지 수·행 수·판정 건수·이유 코드만 담고 건물명·주소·URL·매물 ID는 출력하지 않는다. 환경 파일을 읽지 않는다. 예약 실행(launchd) 등록은 만들지 않는다. 사용자가 첫 실제 수집 뒤 따로 결정한다.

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
3. `phases/2-rental-collector/index.json`의 step 5만 갱신한다. 성공은 completed와 산출물·인터페이스·검증을 담은 한 줄 summary, 3회 수정 후 실패는 error와 구체 error_message, 사용자 개입이 필요하면 blocked와 구체 blocked_reason을 적고 즉시 중단한다.

## 금지사항

- suumo.jp에 요청하지 마라(fetch·curl·npm 스크립트 모두). 이유: 실제 수집은 하루 1회로 제한하며 첫 실행은 사용자에게 알린 뒤 한다.
- 실제 매물·건물명·매물 ID를 코드·fixture·문서·로그에 넣지 마라. 이유: 개인용 자료이며 Git에 남으면 안 된다.
- `src/`·`public/`·`tests/e2e/`를 수정하거나 임대 화면·읽기 경로·알림을 만들지 마라. 이유: 1~2주 관측 결과를 사용자와 확인한 뒤에만 구현한다.
- 의존성을 추가하지 마라. 이유: 필요한 기능은 Node 내장과 이미 설치된 jsdom으로 충분하다.
- `.env`·`.env.*`·`*.env`를 열람·검색·소싱·복사하지 마라. 이유: 사용자 보호 파일이다.
- 기존 테스트를 깨뜨리거나 삭제하지 마라.
- superpowers·별도 계획/worktree/위임 워크플로우를 쓰지 마라. 이유: 사용자가 이 하네스를 지정했다.
- git commit과 git push는 실행하지 마라. 커밋은 하네스가 담당한다.
