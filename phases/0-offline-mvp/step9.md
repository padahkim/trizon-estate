# Step 9: explorer-screen

## 읽어야 할 파일

- `AGENT.md`
- `docs/PRD.md`
- `docs/ARCHITECTURE.md`
- `docs/ADR.md`
- `docs/UI.md`
- `src/lib/server/market-data.ts`
- `src/components/map/ward-map.tsx`
- `src/components/market/ward-panel.tsx`
- `src/components/market/source-notes.tsx`
- `src/components/chart/price-chart.tsx`
- `docs/UI.md`

먼저 관련 파일과 앞 step의 실제 산출물을 읽는다. 경로가 아직 없으면 해당 이전 step 완료 여부를 확인한다. 지정한 인터페이스와 정식 계약을 따르고 필요 없는 모듈은 추가하지 않는다.

## 작업

src/components/market/market-explorer.tsx, ward-select.tsx, src/app/page.tsx, loading.tsx와 필요한CSS를 통합한다. MarketExplorer({result,isDemo}), WardSelect({selectedWardCode,onSelect})를 제공한다. page는 server-only loadMarketData를 한번 await해 공개결과만전달한다. 선택/기간은 로컬state·초기선택없음/5년, URL/저장복원/전역라이브러리 없음.

지도앞에 검색가능 공식shadcn Combobox를 두고 한/일모든23구·방향키/Enter/Escape·빈검색결과·전체지도상태를 제공한다. 전체보기는 전체상태비활성, 선택해제/fitBounds/기간유지. 같은구/빈공간유지·다른구전환·구변경짧은polite알림·모바일요약갱신·차트보기초점이동을 테스트한다. 지도/차트/조회오류·빈공개자료/initialloading을각각처리하고 다른조작을유지한다.

UI.md의 차콜canvas, lilac map, lime notes, pill·56/44px가격·한국어산세리프를 적용한다. 1024기준3:2/한열, 320px/200%zoom가로overflow없음·44px터치·focuscontrast·reducedmotion. 필요 서체는 라이선스 포함 로컬/패키지자산으로 제공해 빌드시외부폰트fetch를 강제하지 않는다.

dev:demo에서만 명확한 '개발용 예시 자료 · 실제 거래 통계가 아닙니다'를 보여준다. production/기본경로는 실제자료없음/실패를합성으로자동대체하지않는다. UI디자인은 frontend-design 스킬의 시각검토 지침을 적용하되 이미 지정된UI값과기존harness를우선한다. 실제데스크톱/모바일화면을캡처하고스스로검토/수정한다.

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
3. `phases/0-offline-mvp/index.json`의 step 9만 갱신한다. 성공은 completed와 산출물/인터페이스/검증 한 줄 summary. 3회 수정 후 실패는 error와 구체 error_message. 필수 외부 인증·권한은 blocked와 구체 blocked_reason 후 즉시 중단한다.
4. 0-offline-mvp에서는 MLIT 키·클라우드·Docker 없음 자체가 차단 사유가 아니다. 해당 step은 모의/순수 경로로 검증한다. 패키지·자산 다운로드 등 샌드박스 권한은 우회하지 않는다.

## 금지사항

- .env·.env.*·*.env를 열람·검색·소싱·복사·도구 입력으로 전달하지 않는다. 이유: 사용자 보호 파일이다.
- 미정 필터·표본 기준을 생산 기본값으로 확정하지 않는다. 이유: 실제 분포 확인 전이다.
- 합성을 운영 빈/오류 폴백이나 실제 통계로 제공하지 않는다. 이유: 데이터 의미가 바뀐다.
- 기존 테스트를 깨뜨리거나 삭제해 AC를 통과시키지 않는다.
- superpowers·별도 계획/worktree/위임/커밋 워크플로우·새 스택을 사용하지 않는다.
- git commit/push·중첩 execute.py를 실행하지 않는다. 커밋은 harness가 담당한다.
