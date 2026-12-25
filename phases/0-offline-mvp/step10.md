# Step 10: e2e-verification

## 읽어야 할 파일

- `AGENT.md`
- `docs/PRD.md`
- `docs/ARCHITECTURE.md`
- `docs/ADR.md`
- `docs/UI.md`
- `prompts/review.md`
- `README.md`
- `scripts/run-next.ts`
- `tests/e2e/`
- `tests/fixtures/rpc-server.ts`
- `src/components/market/market-explorer.tsx`
- `src/lib/server/market-data.ts`

먼저 관련 파일과 앞 step의 실제 산출물을 읽는다. 경로가 아직 없으면 해당 이전 step 완료 여부를 확인한다. 지정한 인터페이스와 정식 계약을 따르고 필요 없는 모듈은 추가하지 않는다.

## 작업

전체 오프라인 MVP를 production build/start와 합성 RPC 서버로 검증하고 발견한 결함만 수정한다. 기능작업순서재설계·새스택·클라우드배포·실제MLIT키 요청을하지않는다. src/public에있는 실제공식경계와실제MapLibre/LightweightCharts를브라우저에서사용한다.

Playwright로 데스크톱/모바일320px·200%확대·키보드 전체지도→구선택→1/3/5년→다른구→전체보기→새로고침, 검색/빈검색/Escape, 같은구/빈곳유지·기간/기준분기고정·초점/알림을검증한다. 정상/low_sample/insufficient/no_data/0%/전년만부족/단일점/전체결측/서버5초실패/지도WebGL실패/차트초기화실패를검증한다. 결측구간선단절과 인스턴스 재생성/구독누수도 실제API관측 또는신뢰할수있는브라우저검증으로확인한다.

구/기간 조작 후 MLIT/DB 추가요청0, 최초RPC1회, browser외부타일/glyph없음, CSP worker-src self blob과Next/차트정상, 합성비밀표식이클라이언트번들/RSC응답에없음, 귀속/고지·접힘설명source를검증한다. 사용자환경파일을읽지않고합성URL·키만사용한다. demo가production에서비활성이며빈/오류자동대체가없음도확인한다.

prompts/review.md로요구/아키텍처리뷰를수행하고 AGENT/README의실제명령·구현상태·남은실데이터작업을정확히갱신한다. 화면캡처를실제검토한다. 완료는API발급없는앱구현완료이며 실제API/DB/배포완료라고쓰지않는다. 이어질1-live-data는자동실행하지않는다.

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
3. `phases/0-offline-mvp/index.json`의 step 10만 갱신한다. 성공은 completed와 산출물/인터페이스/검증 한 줄 summary. 3회 수정 후 실패는 error와 구체 error_message. 필수 외부 인증·권한은 blocked와 구체 blocked_reason 후 즉시 중단한다.
4. 0-offline-mvp에서는 MLIT 키·클라우드·Docker 없음 자체가 차단 사유가 아니다. 해당 step은 모의/순수 경로로 검증한다. 패키지·자산 다운로드 등 샌드박스 권한은 우회하지 않는다.

## 금지사항

- .env·.env.*·*.env를 열람·검색·소싱·복사·도구 입력으로 전달하지 않는다. 이유: 사용자 보호 파일이다.
- 미정 필터·표본 기준을 생산 기본값으로 확정하지 않는다. 이유: 실제 분포 확인 전이다.
- 합성을 운영 빈/오류 폴백이나 실제 통계로 제공하지 않는다. 이유: 데이터 의미가 바뀐다.
- 기존 테스트를 깨뜨리거나 삭제해 AC를 통과시키지 않는다.
- superpowers·별도 계획/worktree/위임/커밋 워크플로우·새 스택을 사용하지 않는다.
- git commit/push·중첩 execute.py를 실행하지 않는다. 커밋은 harness가 담당한다.
