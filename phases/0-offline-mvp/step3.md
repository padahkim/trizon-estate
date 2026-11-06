# Step 3: ingest-cli

## 읽어야 할 파일

- `AGENT.md`
- `docs/PRD.md`
- `docs/ARCHITECTURE.md`
- `docs/ADR.md`
- `docs/UI.md`
- `src/types/market.ts`
- `src/lib/domain/normalize.ts`
- `src/lib/domain/aggregate.ts`
- `scripts/sample-mlit.ts`
- `package.json`

먼저 관련 파일과 앞 step의 실제 산출물을 읽는다. 경로가 아직 없으면 해당 이전 step 완료 여부를 확인한다. 지정한 인터페이스와 정식 계약을 따르고 필요 없는 모듈은 추가하지 않는다.

## 작업

scripts/ingest/mlit.ts, env.ts, ingest.ts, cli.ts와 대응 테스트를 작성한다. 순수 domain 함수만 공유하며 웹 server-only를 import하지 않는다. fetchQuarter(quarter, key, dependencies), ingest(options, dependencies), publishSnapshot(snapshot) 인터페이스로 네트워크·sleep·clock·반영을 주입한다. 공식 XIT001 문서로 일본어 PriceCategory·분기 계약을 확인한다.

--quarter YYYY-QN과 --criteria 검증된JSON경로를 필수로 받는 CLI를 제공한다. criteria에는 명시적 주택 허용목록·표본기준을 넣으며 운영 기본값/실제확정기준을 만들어내지 않는다. --help는 키 없이 성공한다. 인증은 상속 환경만 사용하고 환경 파일을 읽지 않는다. 쓰기 대상은 env SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY이며 CLI에서만 사용한다. MLIT 요청은 공식 host/path 고정, ja/거래가격01/분기/도쿄를 명시하고 redirect를 따르지 않는다.

기준 포함20분기 순차 수집·검증·집계를 끝낸 뒤 apply_market_snapshot RPC를 한 번만 호출한다. 빈404·인증/스키마오류·일시네트워크/429/5xx를 구분하고 일시 오류만 초회포함3회 이내 재시도한다. 중간실패는 쓰기0회, 성공은 쓰기1회. 건수·단계·오류코드만 출력하고 인증헤더·원문·키를 출력하지 않는다. DB 함수는 다음 live phase에서 생성되므로 이번에는 실제 적재를 실행하지 않고 transport/쓰기계약을 모의 서버·spy로 검증한다. ingest npm명령과 운영 README를 제공하되 실제성공을 주장하지 않는다.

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
3. `phases/0-offline-mvp/index.json`의 step 3만 갱신한다. 성공은 completed와 산출물/인터페이스/검증 한 줄 summary. 3회 수정 후 실패는 error와 구체 error_message. 필수 외부 인증·권한은 blocked와 구체 blocked_reason 후 즉시 중단한다.
4. 0-offline-mvp에서는 MLIT 키·클라우드·Docker 없음 자체가 차단 사유가 아니다. 해당 step은 모의/순수 경로로 검증한다. 패키지·자산 다운로드 등 샌드박스 권한은 우회하지 않는다.

## 금지사항

- .env·.env.*·*.env를 열람·검색·소싱·복사·도구 입력으로 전달하지 않는다. 이유: 사용자 보호 파일이다.
- 미정 필터·표본 기준을 생산 기본값으로 확정하지 않는다. 이유: 실제 분포 확인 전이다.
- 합성을 운영 빈/오류 폴백이나 실제 통계로 제공하지 않는다. 이유: 데이터 의미가 바뀐다.
- 기존 테스트를 깨뜨리거나 삭제해 AC를 통과시키지 않는다.
- superpowers·별도 계획/worktree/위임/커밋 워크플로우·새 스택을 사용하지 않는다.
- git commit/push·중첩 execute.py를 실행하지 않는다. 커밋은 harness가 담당한다.
