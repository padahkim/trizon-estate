# Step 6: ward-map

## 읽어야 할 파일

- `AGENT.md`
- `docs/PRD.md`
- `docs/ARCHITECTURE.md`
- `docs/ADR.md`
- `docs/UI.md`
- `src/types/market.ts`
- `src/lib/domain/wards.ts`
- `public/geo/tokyo-wards.geojson`
- `src/lib/geo/ward-labels.ts`
- `docs/UI.md`

먼저 관련 파일과 앞 step의 실제 산출물을 읽는다. 경로가 아직 없으면 해당 이전 step 완료 여부를 확인한다. 지정한 인터페이스와 정식 계약을 따르고 필요 없는 모듈은 추가하지 않는다.

## 작업

src/components/map/ward-map.tsx, map-legend.tsx, src/lib/domain/price-scale.ts와 대응 테스트를 작성한다. WardMap({marketData, selectedWardCode, onSelect, resetToken}), buildPriceScale(prices), MapLegend({scale}) 인터페이스를 사용한다. 공개 MarketData/null만 받고 DB·MLIT 요청을 만들지 않는다.

MapLibre를 client mount에서 한 번 생성하고 ref 유지, static GeoJSON source, 외부tile/glyph 없는 dark lilac style, HTML Marker23개에 안전한 일반text 한·일 구명을 렌더링한다. 지도빈곳/같은구는 선택유지, 구클릭은 onSelect, resetToken은 전체 fitBounds. 가격색 유지·흰/차콜 이중경계 선택·키보드 대체 경로를 위한 props만 제공한다. 후속 선택창을 지도 안에 숨기지 않는다.

가격척도는 기준분기 전체 유효값의 5등간격(디자인 제안의 가역적 구현)이며 구·기간 변경으로 재계산되지 않는다. 모든값같음/전체결측/작은범위/반올림경계 중복을 처리하고 수치범위·포함경계·단위를 범례에 보여준다. 저표본은 가격색 유지, 표본부족/무자료 회색이다. 불필요한 23개 tabindex 없음.

ResizeObserver·이벤트·마커·map.remove를 정리하고 초기화/WebGL오류는 지도영역 안내로 처리한다. source선택변경이 인스턴스를 재생성하지 않는 수명주기 테스트, 실제 브라우저 렌더링과 외부지도요청 없음도 확인한다.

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
3. `phases/0-offline-mvp/index.json`의 step 6만 갱신한다. 성공은 completed와 산출물/인터페이스/검증 한 줄 summary. 3회 수정 후 실패는 error와 구체 error_message. 필수 외부 인증·권한은 blocked와 구체 blocked_reason 후 즉시 중단한다.
4. 0-offline-mvp에서는 MLIT 키·클라우드·Docker 없음 자체가 차단 사유가 아니다. 해당 step은 모의/순수 경로로 검증한다. 패키지·자산 다운로드 등 샌드박스 권한은 우회하지 않는다.

## 금지사항

- .env·.env.*·*.env를 열람·검색·소싱·복사·도구 입력으로 전달하지 않는다. 이유: 사용자 보호 파일이다.
- 미정 필터·표본 기준을 생산 기본값으로 확정하지 않는다. 이유: 실제 분포 확인 전이다.
- 합성을 운영 빈/오류 폴백이나 실제 통계로 제공하지 않는다. 이유: 데이터 의미가 바뀐다.
- 기존 테스트를 깨뜨리거나 삭제해 AC를 통과시키지 않는다.
- superpowers·별도 계획/worktree/위임/커밋 워크플로우·새 스택을 사용하지 않는다.
- git commit/push·중첩 execute.py를 실행하지 않는다. 커밋은 harness가 담당한다.
