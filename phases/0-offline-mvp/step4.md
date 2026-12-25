# Step 4: server-market-data

## 읽어야 할 파일

- `AGENT.md`
- `docs/PRD.md`
- `docs/ARCHITECTURE.md`
- `docs/ADR.md`
- `docs/UI.md`
- `src/types/market.ts`
- `src/lib/domain/market-schema.ts`
- `src/lib/dev/market-fixture.ts`
- `scripts/run-next.ts`

먼저 관련 파일과 앞 step의 실제 산출물을 읽는다. 경로가 아직 없으면 해당 이전 step 완료 여부를 확인한다. 지정한 인터페이스와 정식 계약을 따르고 필요 없는 모듈은 추가하지 않는다.

## 작업

src/lib/server/env.ts, market-data.ts와 대응 테스트를 구현한다. 두 모듈에는 import 'server-only'를 둔다. loadMarketData(): Promise<MarketResult>는 SUPABASE_URL/읽기anon만 사용해 get_market_data RPC를 한 번 호출하고 공개계약을 검증한다. 5초 AbortSignal을 실제 HTTP 요청까지 전달한다. 정상적인 빈 DB는 marketData:null,error:null; 누락환경/권한/네트워크/타임아웃/잘못된응답은 안전한 unavailable 결과다. 원문오류·URL의 비밀·키를 로그/직렬화하지 않는다. 무캐시로 충분하며 오류/빈응답 캐시를 만들지 않는다.

명시적인 dev:demo는 development에서만 합성 fixture를 반환하고 예시 상태를 호출부에 전달한다. production에서 demo flag를 켜도 fixture가 노출되지 않는 테스트를 작성한다. 기본 dev/build/start는 데이터가 없으면 정상 빈/오류 결과이며 자동 합성 대체가 없다.

tests/fixtures/rpc-server.ts 같은 로컬 모의 Supabase HTTP 서버를 준비해 후속 production E2E가 실제 supabase-js 요청/단일RPC 경로를 검증하게 한다. 테스트서버 키는 명백한 합성 문자열, source는 fixture이며 사용자 환경을 읽지 않는다. 유효한 RPC URL/헤더, 응답·AbortSignal·타임아웃·빈/오류 구분·호출1회, 번들경계를 테스트한다.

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
3. `phases/0-offline-mvp/index.json`의 step 4만 갱신한다. 성공은 completed와 산출물/인터페이스/검증 한 줄 summary. 3회 수정 후 실패는 error와 구체 error_message. 필수 외부 인증·권한은 blocked와 구체 blocked_reason 후 즉시 중단한다.
4. 0-offline-mvp에서는 MLIT 키·클라우드·Docker 없음 자체가 차단 사유가 아니다. 해당 step은 모의/순수 경로로 검증한다. 패키지·자산 다운로드 등 샌드박스 권한은 우회하지 않는다.

## 금지사항

- .env·.env.*·*.env를 열람·검색·소싱·복사·도구 입력으로 전달하지 않는다. 이유: 사용자 보호 파일이다.
- 미정 필터·표본 기준을 생산 기본값으로 확정하지 않는다. 이유: 실제 분포 확인 전이다.
- 합성을 운영 빈/오류 폴백이나 실제 통계로 제공하지 않는다. 이유: 데이터 의미가 바뀐다.
- 기존 테스트를 깨뜨리거나 삭제해 AC를 통과시키지 않는다.
- superpowers·별도 계획/worktree/위임/커밋 워크플로우·새 스택을 사용하지 않는다.
- git commit/push·중첩 execute.py를 실행하지 않는다. 커밋은 harness가 담당한다.
