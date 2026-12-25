# Step 2: domain-aggregation

## 읽어야 할 파일

- `AGENT.md`
- `docs/PRD.md`
- `docs/ARCHITECTURE.md`
- `docs/ADR.md`
- `docs/UI.md`
- `src/types/market.ts`
- `src/lib/domain/quarters.ts`
- `src/lib/domain/market-schema.ts`
- `src/lib/domain/wards.ts`

먼저 관련 파일과 앞 step의 실제 산출물을 읽는다. 경로가 아직 없으면 해당 이전 step 완료 여부를 확인한다. 지정한 인터페이스와 정식 계약을 따르고 필요 없는 모듈은 추가하지 않는다.

## 작업

src/lib/domain/normalize.ts, aggregate.ts와 대응 실패 테스트부터 작성한다. normalizeTransactions(rows: unknown[], quarter: Quarter, housingRule: HousingRule): NormalizationResult, aggregateMarket(partitions: QuarterPartition[], metadata: AggregationMetadata, samplePolicy: SamplePolicy): MarketData, median(values: readonly number[]): number | null 계약을 구현한다.

주택 허용 목록·표본 기준은 호출자가 반드시 제공한다. 합성 테스트의 10/30건은 테스트 매개변수일 뿐 운영 확정값이 아니다. Use와 Purpose를 대체하지 않는다. 응답 거래가격 구분·Type·구·Period를 검증한다. 숫자는 앞뒤공백/지수/상한/단위/부분파싱을 금지하고 총액/면적 및 결과가 유한한 양수여야 한다. 숫자·면적이 같은 독립 거래를 제거하지 않는다. 제외 사유별 건수는 남기되 원본을 로그에 출력하지 않는다.

20분기·23구 전체를 채우고 거래별 비율 중앙값·상태·4분기 전 비교·실제0%를 계산한다. 결측은 null로 보존한다. 원본의 출처/분기 교체용 payload 타입을 src/types/market.ts 또는 별도 types/ingest.ts에 정의하여 후속 CLI와 DB가 공유하게 한다. 원본을 클라이언트 계약에 포함하지 않는다. 홀짝 중앙값·표본경계·다른주택/성약가격/잘못된분기 제외·6개연도범위·YoY 불가를 테스트한다.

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
3. `phases/0-offline-mvp/index.json`의 step 2만 갱신한다. 성공은 completed와 산출물/인터페이스/검증 한 줄 summary. 3회 수정 후 실패는 error와 구체 error_message. 필수 외부 인증·권한은 blocked와 구체 blocked_reason 후 즉시 중단한다.
4. 0-offline-mvp에서는 MLIT 키·클라우드·Docker 없음 자체가 차단 사유가 아니다. 해당 step은 모의/순수 경로로 검증한다. 패키지·자산 다운로드 등 샌드박스 권한은 우회하지 않는다.

## 금지사항

- .env·.env.*·*.env를 열람·검색·소싱·복사·도구 입력으로 전달하지 않는다. 이유: 사용자 보호 파일이다.
- 미정 필터·표본 기준을 생산 기본값으로 확정하지 않는다. 이유: 실제 분포 확인 전이다.
- 합성을 운영 빈/오류 폴백이나 실제 통계로 제공하지 않는다. 이유: 데이터 의미가 바뀐다.
- 기존 테스트를 깨뜨리거나 삭제해 AC를 통과시키지 않는다.
- superpowers·별도 계획/worktree/위임/커밋 워크플로우·새 스택을 사용하지 않는다.
- git commit/push·중첩 execute.py를 실행하지 않는다. 커밋은 harness가 담당한다.
