# Step 6: observation-report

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
- `scripts/rental/collect.ts`
- `scripts/rental/cli.ts`

PRD의 `개인용 임대 스크리너`, ARCHITECTURE의 `로컬 전용 임대`, ADR-013~015가 기준이다. 앞 step의 실제 코드를 읽고 인터페이스를 맞춘 뒤 작업한다.

## 작업

관측 결과를 사용자와 검토할 보고서 명령을 만든다. 읽기 전용이며 요청을 보내지 않는다. 테스트는 합성 자료와 임시 DB만 쓴다.

`scripts/rental/report.ts`: `buildReport(store): ObservationReport`, `formatReport(report): string`. `cli.ts`에 `report`, `package.json`에 `rental:report`(`node scripts/rental/cli.ts report`)를 추가한다.

보고서 내용(한국어, 터미널):

1. 실행: 정상·불완전·중단 횟수와 이유별 건수, 마지막 정상 수집 시각, 정상 수집이 있던 날짜 수, 현재 중단 표시 여부.
2. ID 유지율: 연속한 정상 실행 쌍마다 같은 식별 정보(건물·주소·층·구조·면적)를 양쪽에서 각각 한 건만 가진 매물 중 jnc ID가 같은 비율과, bc 값이 하나라도 겹치는 비율을 각각 분자·분모와 함께 보여준다. 분모 0은 `비교 불가`이며 0%로 쓰지 않는다. 이 비율은 **양쪽에 남아 있는 매물만** 비교한 값이고 사라진 매물은 포함하지 않음을 출력에 적는다.
3. 최근 정상 실행의 매물 수: 수집 범위, 희망 조건(S 유형 포함), 그중 S 유형, 원룸을 켰을 때 추가되는 수, 합계 해석 불가 수. 구조별 건수도 보여준다.
4. 판정: 확정 인하·재등록 추정·초기비용 인하 건수와 희망 조건에 맞는 건수. `--details`일 때만 최근 판정 20건의 건물명·이전/현재 금액·SUUMO 링크를 보여준다. 재등록 추정에는 `추정`을 반드시 붙인다.
5. 정상 실행이 2회 미만이면 유지율·판정을 `아직 판단할 수 없음`으로 표시한다. 결과가 좋다/나쁘다를 자동으로 결론 내지 않는다.

DB가 없으면 만들지 않고 `수집 기록이 없습니다`로 종료 코드 0. 집계는 저장소의 메서드를 확장해 읽되 기존 쓰기 동작을 바꾸지 않는다.

문서: `README.md`에 임대 수집 명령, 중단 시 확인·재개 방법, DB 위치와 삭제 방법, 공개 배포와 무관함을 짧게 추가한다. `AGENT.md`에는 `npm run test:rental`과 rental 명령을, `docs/ARCHITECTURE.md` `로컬 전용 임대`에는 수집기 구현 완료·화면 미구현·실제 수집 미검증 상태를 적는다. 실제 매물 수치를 문서에 쓰지 않는다.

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
3. `phases/2-rental-collector/index.json`의 step 6만 갱신한다. 성공은 completed와 산출물·인터페이스·검증을 담은 한 줄 summary, 3회 수정 후 실패는 error와 구체 error_message, 사용자 개입이 필요하면 blocked와 구체 blocked_reason을 적고 즉시 중단한다.

## 금지사항

- suumo.jp에 요청하지 마라(fetch·curl·npm 스크립트 모두). 이유: 실제 수집은 하루 1회로 제한하며 첫 실행은 사용자에게 알린 뒤 한다.
- 실제 매물·건물명·매물 ID를 코드·fixture·문서·로그에 넣지 마라. 이유: 개인용 자료이며 Git에 남으면 안 된다.
- `src/`·`public/`·`tests/e2e/`를 수정하거나 임대 화면·읽기 경로·알림을 만들지 마라. 이유: 1~2주 관측 결과를 사용자와 확인한 뒤에만 구현한다.
- 의존성을 추가하지 마라. 이유: 필요한 기능은 Node 내장과 이미 설치된 jsdom으로 충분하다.
- `.env`·`.env.*`·`*.env`를 열람·검색·소싱·복사하지 마라. 이유: 사용자 보호 파일이다.
- 기존 테스트를 깨뜨리거나 삭제하지 마라.
- superpowers·별도 계획/worktree/위임 워크플로우를 쓰지 마라. 이유: 사용자가 이 하네스를 지정했다.
- git commit과 git push는 실행하지 마라. 커밋은 하네스가 담당한다.
