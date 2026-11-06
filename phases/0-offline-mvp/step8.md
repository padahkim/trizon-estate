# Step 8: ward-panel

## 읽어야 할 파일

- `AGENT.md`
- `docs/PRD.md`
- `docs/ARCHITECTURE.md`
- `docs/ADR.md`
- `docs/UI.md`
- `src/types/market.ts`
- `src/components/chart/price-chart.tsx`
- `src/lib/domain/wards.ts`
- `docs/UI.md`

먼저 관련 파일과 앞 step의 실제 산출물을 읽는다. 경로가 아직 없으면 해당 이전 step 완료 여부를 확인한다. 지정한 인터페이스와 정식 계약을 따르고 필요 없는 모듈은 추가하지 않는다.

## 작업

src/components/market/ward-panel.tsx, source-notes.tsx, src/lib/domain/format.ts와 대응 테스트를 구현한다. WardPanel({marketData,ward,rangeYears,onRangeChange}), SourceNotes({marketData}), formatPrice/formatYoy를 제공한다. 표시는 metadata/status를 그대로 사용하고 UI에서 표본기준을 재계산하지 않는다. 가격표시 소수점은 명시 인자 또는 가역적 표시옵션으로 둬 실제기준을 최종확정하지 않는다.

선택없음 안내, 한/일구명·큰가격·단위·YoY·집계건수·low_sample pill·기준분기와 차트를 UI대로 구성한다. 표본부족/무자료/전년만결측/실제0%는 각각사유표시, null을0으로 만들지 않는다. 기간controls는 흰pill·44px·선택접근성, 기본5년은 부모상태. 상승/하락은 중성글자·부호만. 모바일 차트보기는 실제제목이동/초점이동·모션감소를 따른다.

자료설명은 어두운라임·공식shadcn Accordion이며 접힘에도집계요약, 바깥하단에서 XIT001/N03출처·가공사실·국가작성통계아님·공표시차·익명화반올림·품질/실질가격/동일주택아님·실제 metadata표본기준·차트notice링크를 읽을수있다. 기준자료없음은 가짜 기준일/건수를 만들지 않는다. 구현용어/RPC/키/GeoJSON을 사용자화면에 쓰지 않는다. 반복KPI카드·비교표·별도설명페이지 없음.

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
3. `phases/0-offline-mvp/index.json`의 step 8만 갱신한다. 성공은 completed와 산출물/인터페이스/검증 한 줄 summary. 3회 수정 후 실패는 error와 구체 error_message. 필수 외부 인증·권한은 blocked와 구체 blocked_reason 후 즉시 중단한다.
4. 0-offline-mvp에서는 MLIT 키·클라우드·Docker 없음 자체가 차단 사유가 아니다. 해당 step은 모의/순수 경로로 검증한다. 패키지·자산 다운로드 등 샌드박스 권한은 우회하지 않는다.

## 금지사항

- .env·.env.*·*.env를 열람·검색·소싱·복사·도구 입력으로 전달하지 않는다. 이유: 사용자 보호 파일이다.
- 미정 필터·표본 기준을 생산 기본값으로 확정하지 않는다. 이유: 실제 분포 확인 전이다.
- 합성을 운영 빈/오류 폴백이나 실제 통계로 제공하지 않는다. 이유: 데이터 의미가 바뀐다.
- 기존 테스트를 깨뜨리거나 삭제해 AC를 통과시키지 않는다.
- superpowers·별도 계획/worktree/위임/커밋 워크플로우·새 스택을 사용하지 않는다.
- git commit/push·중첩 execute.py를 실행하지 않는다. 커밋은 harness가 담당한다.
