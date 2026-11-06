# Step 0: sample-criteria

## 읽어야 할 파일

- `AGENT.md`
- `docs/PRD.md`
- `docs/ARCHITECTURE.md`
- `docs/ADR.md`
- `docs/UI.md`
- `plan.md`
- `scripts/sample-mlit.ts`
- `src/types/market.ts`
- `src/lib/domain/normalize.ts`
- `src/lib/domain/aggregate.ts`

먼저 관련 파일과 앞 step의 실제 산출물을 읽는다. 경로가 아직 없으면 해당 이전 step 완료 여부를 확인한다. 지정한 인터페이스와 정식 계약을 따르고 필요 없는 모듈은 추가하지 않는다.

## 작업

이 phase는 실제 API 발급과 사용자 실행 비식별 샘플이 준비된 뒤에만 시작한다. 보호된환경파일은열지않는다. 사용자제공비식별보고서로23구×20분기Use/Purpose교차·숫자형태·주택조건후표본분포를확인한다. 공식공표안내로기준분기를확인한다. API키없음/보고서없음은이step만blocked이며0-offline앱완료상태를바꾸지않는다.

실제용도필터를정의하되Use와Purpose대체·혼합용도임의포함은하지않는다. 주택용도해석이목표를바꾸는경우필수사용자결정을요청한다. 표본10/30제안·가격/범례표시자릿수를실제분포로확정하고PRD·ADR·AGENT·UI·운영criteria JSON을동기화한다. 실제원본/주소/키를문서나로그에넣지않는다. criteria파일에는확정한공개집계정책과근거만둔다.

기존순수함수·UI의정책인자를확정criteria에연결하고새경계값이변했다면해당테스트를먼저실패시킨뒤수정한다. 생산경로에합성자료폴백을추가하지않는다.

## Acceptance Criteria

```bash
python3 -m pytest scripts/ -q --confcutdir=scripts --rootdir=scripts -p no:cacheprovider
node --test scripts/sample-mlit.test.ts
npm run check
npm run lint
npm test
npm run build
npm run test:e2e
```

step0은 위 npm 명령을 실제 제공한 뒤 실행한다. 이후에는 이미 제공된 명령을 사용한다. 합성 테스트를 실제 API·DB·배포 성공으로 보고하지 않는다.

## 검증 절차

1. 의미 있는 테스트를 먼저 작성하고 실패를 실행으로 확인한 뒤 구현한다.
2. AC를 직접 실행한다. AGENT CRITICAL·ARCHITECTURE 경계·ADR 스택·UI 기준을 검토한다.
3. `phases/1-live-data/index.json`의 step 0만 갱신한다. 성공은 completed와 산출물/인터페이스/검증 한 줄 summary. 3회 수정 후 실패는 error와 구체 error_message. 필수 외부 인증·권한은 blocked와 구체 blocked_reason 후 즉시 중단한다.
4. 0-offline-mvp에서는 MLIT 키·클라우드·Docker 없음 자체가 차단 사유가 아니다. 해당 step은 모의/순수 경로로 검증한다. 패키지·자산 다운로드 등 샌드박스 권한은 우회하지 않는다.

## 금지사항

- .env·.env.*·*.env를 열람·검색·소싱·복사·도구 입력으로 전달하지 않는다. 이유: 사용자 보호 파일이다.
- 미정 필터·표본 기준을 생산 기본값으로 확정하지 않는다. 이유: 실제 분포 확인 전이다.
- 합성을 운영 빈/오류 폴백이나 실제 통계로 제공하지 않는다. 이유: 데이터 의미가 바뀐다.
- 기존 테스트를 깨뜨리거나 삭제해 AC를 통과시키지 않는다.
- superpowers·별도 계획/worktree/위임/커밋 워크플로우·새 스택을 사용하지 않는다.
- git commit/push·중첩 execute.py를 실행하지 않는다. 커밋은 harness가 담당한다.
