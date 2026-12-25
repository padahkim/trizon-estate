# Step 7: price-chart

## 읽어야 할 파일

- `AGENT.md`
- `docs/PRD.md`
- `docs/ARCHITECTURE.md`
- `docs/ADR.md`
- `docs/UI.md`
- `src/types/market.ts`
- `src/lib/domain/quarters.ts`
- `src/lib/dev/market-fixture.ts`
- `docs/UI.md`

먼저 관련 파일과 앞 step의 실제 산출물을 읽는다. 경로가 아직 없으면 해당 이전 step 완료 여부를 확인한다. 지정한 인터페이스와 정식 계약을 따르고 필요 없는 모듈은 추가하지 않는다.

## 작업

src/components/chart/price-chart.tsx, quarter-reader.tsx, src/lib/domain/chart-segments.ts와 대응 테스트를 작성한다. PriceChart({points, rangeYears}), buildContinuousSegments(points), QuarterReader({points,selectedQuarter,onChange}) 계약을 따른다. 공식 설치 버전 API/NOTICE를 읽고 기록한다.

Lightweight Charts는 mount 후 한 인스턴스, 데이터/visible range 갱신, unmount 정리. 분기는 시작일로 매핑하되 축·크로스헤어는 YYYY-QN. 전체 시간축 whitespace시리즈와 연속 유효구간별 LineSeries를 사용해 결측을 절대로 직선으로 이어주지 않는다. 유효한 한 점은 marker, 전체 결측기간은 크기 유지 안내. 최근1/3/5년은4/12/20분기이며 계산기준은 reference 끝이다.

상세읽기 기본 최신분기·이전/다음버튼·좌우키·마우스·터치가 같은 분기 상태를 사용하고 가격/건수/결측사유를 표시한다. 기간전환 시 선택분기는 표시범위 안에 유지한다. 차트제목에 이동 가능한 ref/id와 tabindex=-1을 제공한다. 실패영역에서 새로고침 안내를 제공하고 부모요약을 무너뜨리지 않는다. 차트배경/축/CSS는 UI dark팔레트이며 13px축, 차트높이280/240, actual NOTICE문구와 TradingView 링크·attributionLogo 유지. 타임라인·구간·정리 테스트와 실제 브라우저의 결측선 단절을 검증한다.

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
3. `phases/0-offline-mvp/index.json`의 step 7만 갱신한다. 성공은 completed와 산출물/인터페이스/검증 한 줄 summary. 3회 수정 후 실패는 error와 구체 error_message. 필수 외부 인증·권한은 blocked와 구체 blocked_reason 후 즉시 중단한다.
4. 0-offline-mvp에서는 MLIT 키·클라우드·Docker 없음 자체가 차단 사유가 아니다. 해당 step은 모의/순수 경로로 검증한다. 패키지·자산 다운로드 등 샌드박스 권한은 우회하지 않는다.

## 금지사항

- .env·.env.*·*.env를 열람·검색·소싱·복사·도구 입력으로 전달하지 않는다. 이유: 사용자 보호 파일이다.
- 미정 필터·표본 기준을 생산 기본값으로 확정하지 않는다. 이유: 실제 분포 확인 전이다.
- 합성을 운영 빈/오류 폴백이나 실제 통계로 제공하지 않는다. 이유: 데이터 의미가 바뀐다.
- 기존 테스트를 깨뜨리거나 삭제해 AC를 통과시키지 않는다.
- superpowers·별도 계획/worktree/위임/커밋 워크플로우·새 스택을 사용하지 않는다.
- git commit/push·중첩 execute.py를 실행하지 않는다. 커밋은 harness가 담당한다.
