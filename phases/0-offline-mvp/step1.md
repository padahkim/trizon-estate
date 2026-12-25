# Step 1: market-contract

## 읽어야 할 파일

- `AGENT.md`
- `docs/PRD.md`
- `docs/ARCHITECTURE.md`
- `docs/ADR.md`
- `docs/UI.md`
- `package.json`
- `tsconfig.json`
- `src/app/page.tsx`
- `scripts/run-next.ts`

먼저 관련 파일과 앞 step의 실제 산출물을 읽는다. 경로가 아직 없으면 해당 이전 step 완료 여부를 확인한다. 지정한 인터페이스와 정식 계약을 따르고 필요 없는 모듈은 추가하지 않는다.

## 작업

src/types/market.ts, src/lib/domain/quarters.ts, wards.ts, market-schema.ts와 대응 테스트를 작성한다. 계약은 Quarter, WardCode, PointStatus, YoyStatus, QuarterPoint, WardMarket, MarketData, MarketResult, SamplePolicy, HousingRule이다. 공개 MarketData 필드/단위는 PRD를 그대로 따른다. SamplePolicy의 minSampleCount/lowSampleThreshold와 HousingRule의 허용 Use 값은 명시 인자이며 생산 기본값을 두지 않는다.

quartersEndingAt(referenceQuarter: Quarter, count = 20): Quarter[], quarterStartDate(quarter): YYYY-MM-DD, parseMarketData(input: unknown): MarketData를 제공한다. 정확한 23구·20분기·기준 분기 끝·오름차순·유일성, 상태/가격/건수·표본 메타데이터의 일관성, 유한한 수치, 시간대 포함 날짜, latestYoyPct/yoyStatus를 검증한다. no_data는 건수0·가격null, insufficient는 기준미만양수건수·가격null, low_sample은 공개가격 유지다. 0%는 유효하다. 한·일 구명을 코드13101~13123과 정확히 대응시킨다.

src/lib/dev/market-fixture.ts의 createSyntheticMarketData(): MarketData를 별도 개발용 함수로 제공하고 '합성'임을 명확히 기록한다. 데이터는 고정·재현 가능하며 23구/20분기, low_sample/insufficient/no_data/정상0%/전년만결측/유효한한점/동일가격/전체빈 기간 사례를 포함한다. 가상의 가격을 실제 수치라고 기록하지 않는다. fixture는 테스트와 명시적 dev:demo에서만 사용하며 정상 서버 조회 폴백으로 연결하지 않는다.

## Acceptance Criteria

```bash
python3 -m pytest scripts/ -q --confcutdir=scripts --rootdir=scripts -p no:cacheprovider
node --test scripts/sample-mlit.test.ts
npm run check
npm run lint
npm test
npm run build
```

step0은 위 npm 명령을 실제 제공한 뒤 실행한다. 이후에는 이미 제공된 명령을 사용한다. 합성 테스트를 실제 API·DB·배포 성공으로 보고하지 않는다.

## 검증 절차

1. 의미 있는 테스트를 먼저 작성하고 실패를 실행으로 확인한 뒤 구현한다.
2. AC를 직접 실행한다. AGENT CRITICAL·ARCHITECTURE 경계·ADR 스택·UI 기준을 검토한다.
3. `phases/0-offline-mvp/index.json`의 step 1만 갱신한다. 성공은 completed와 산출물/인터페이스/검증 한 줄 summary. 3회 수정 후 실패는 error와 구체 error_message. 필수 외부 인증·권한은 blocked와 구체 blocked_reason 후 즉시 중단한다.
4. 0-offline-mvp에서는 MLIT 키·클라우드·Docker 없음 자체가 차단 사유가 아니다. 해당 step은 모의/순수 경로로 검증한다. 패키지·자산 다운로드 등 샌드박스 권한은 우회하지 않는다.

## 금지사항

- .env·.env.*·*.env를 열람·검색·소싱·복사·도구 입력으로 전달하지 않는다. 이유: 사용자 보호 파일이다.
- 미정 필터·표본 기준을 생산 기본값으로 확정하지 않는다. 이유: 실제 분포 확인 전이다.
- 합성을 운영 빈/오류 폴백이나 실제 통계로 제공하지 않는다. 이유: 데이터 의미가 바뀐다.
- 기존 테스트를 깨뜨리거나 삭제해 AC를 통과시키지 않는다.
- superpowers·별도 계획/worktree/위임/커밋 워크플로우·새 스택을 사용하지 않는다.
- git commit/push·중첩 execute.py를 실행하지 않는다. 커밋은 harness가 담당한다.
