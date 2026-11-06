# Step 5: ward-geometry

## 읽어야 할 파일

- `AGENT.md`
- `docs/PRD.md`
- `docs/ARCHITECTURE.md`
- `docs/ADR.md`
- `docs/UI.md`
- `src/lib/domain/wards.ts`
- `src/types/market.ts`
- `docs/UI.md`

먼저 관련 파일과 앞 step의 실제 산출물을 읽는다. 경로가 아직 없으면 해당 이전 step 완료 여부를 확인한다. 지정한 인터페이스와 정식 계약을 따르고 필요 없는 모듈은 추가하지 않는다.

## 작업

사전 확인한 공식 최신 자료 안내는 https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html 이다. 2026-01-01 기준, CC BY 4.0, JGD2011 경위도이며 N03_007이 5자리 구 코드다. GeoJSON 형식도 제공한다. 도쿄 자료만 선택하고 공식 파일 링크를 실제 확인한다. 이용조건·좌표계는 가공 기록에도 보존한다.

공식 국토수치정보 N03 도쿄 행정경계의 인증 없는 배포 자료를 확인해 사용한다. 최신 적합 자료의 공식 출처·자료일·이용조건·변환법을 docs/ARCHITECTURE.md와 자산 출처 파일에 기록한다. public/geo/tokyo-wards.geojson, src/lib/geo/ward-labels.ts 및 재현 가능한 가공 스크립트를 만든다. 스크립트·메타데이터의 실패 테스트를 먼저 작성한다.

구코드13101~13123별 feature를 병합·단순화해 정확히23개로 만든다. 경계 topology를 깨지 않도록 동일 원천에서 일관되게 처리하고 WGS84 경위도·유효Polygon/MultiPolygon·구유일성·대략도쿄범위·자산크기를 확인한다. 인공 격자/임의 도형으로 대체하지 않는다. 각 구의 본토 내부 대표좌표 한곳을 두고 섬 라벨 중복을 막는다. 대표점의 내부 포함을 테스트한다.

다운로드·가공은 운영자 인증을 필요로 하지 않는다. 필요한 네트워크/도구가 샌드박스에서 거절되면 URL·필요명령을 남겨 blocked 처리하고 권한을 우회하지 않는다. 원자료 전체나 대형 임시파일은 git에 넣지 않으며 .env 또는 개인파일을 읽지 않는다.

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
3. `phases/0-offline-mvp/index.json`의 step 5만 갱신한다. 성공은 completed와 산출물/인터페이스/검증 한 줄 summary. 3회 수정 후 실패는 error와 구체 error_message. 필수 외부 인증·권한은 blocked와 구체 blocked_reason 후 즉시 중단한다.
4. 0-offline-mvp에서는 MLIT 키·클라우드·Docker 없음 자체가 차단 사유가 아니다. 해당 step은 모의/순수 경로로 검증한다. 패키지·자산 다운로드 등 샌드박스 권한은 우회하지 않는다.

## 금지사항

- .env·.env.*·*.env를 열람·검색·소싱·복사·도구 입력으로 전달하지 않는다. 이유: 사용자 보호 파일이다.
- 미정 필터·표본 기준을 생산 기본값으로 확정하지 않는다. 이유: 실제 분포 확인 전이다.
- 합성을 운영 빈/오류 폴백이나 실제 통계로 제공하지 않는다. 이유: 데이터 의미가 바뀐다.
- 기존 테스트를 깨뜨리거나 삭제해 AC를 통과시키지 않는다.
- superpowers·별도 계획/worktree/위임/커밋 워크플로우·새 스택을 사용하지 않는다.
- git commit/push·중첩 execute.py를 실행하지 않는다. 커밋은 harness가 담당한다.
