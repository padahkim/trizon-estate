# Step 1: db-schema-rpc

## 읽어야 할 파일

- `AGENT.md`
- `docs/PRD.md`
- `docs/ARCHITECTURE.md`
- `docs/ADR.md`
- `docs/UI.md`
- `src/types/market.ts`
- `src/lib/domain/aggregate.ts`
- `scripts/ingest/ingest.ts`
- `scripts/ingest/cli.ts`
- `src/lib/server/market-data.ts`

먼저 관련 파일과 앞 step의 실제 산출물을 읽는다. 경로가 아직 없으면 해당 이전 step 완료 여부를 확인한다. 지정한 인터페이스와 정식 계약을 따르고 필요 없는 모듈은 추가하지 않는다.

## 작업

확정된criteria·반영payload를읽고로컬Supabase를구성한다. Supabase스킬과공식changelog·고정CLI의--help로최신계약을확인한다. Docker가동작하는로컬에서만테스트하며무관한클라우드프로젝트를쓰지않는다. Docker권한/설치가필요하면구체사유blocked.

먼저실패SQL/통합테스트를작성하고비공개원본/수집기록·공개구분기집계·단일metadata와get_market_data()/apply_market_snapshot(p_payload jsonb)를구현한다. 마이그레이션은supabase migration new로생성하고고정버전CLI명령을사용한다. 원천/분기단위교체·독립거래보존·23구/20분기460point·상태/가격/건수제약을DB에서강제한다. 모든교체/집계/metadata를단일쓰기트랜잭션에두고조회는단일스냅샷. PUBLIC EXECUTE/테이블기본권한회수·RLS·service_role만반영·anon/authenticated는공개조회만,고정search_path/스키마한정명을검증한다.

부분실패롤백·재수집멱등·다른분기보존·익명원본조회/직접쓰기/반영실행차단·업데이트중일관조회테스트를실제로실행한다. npm run test:db를실제제공한다. 기존키나로컬Supabase status의민감값을출력하지말고합성테스트자격만프로세스내사용한다.

## Acceptance Criteria

```bash
python3 -m pytest scripts/ -q --confcutdir=scripts --rootdir=scripts -p no:cacheprovider
node --test scripts/sample-mlit.test.ts
npm run check
npm run lint
npm test
npm run build
npm run test:db
```

step0은 위 npm 명령을 실제 제공한 뒤 실행한다. 이후에는 이미 제공된 명령을 사용한다. 합성 테스트를 실제 API·DB·배포 성공으로 보고하지 않는다.

## 검증 절차

1. 의미 있는 테스트를 먼저 작성하고 실패를 실행으로 확인한 뒤 구현한다.
2. AC를 직접 실행한다. AGENT CRITICAL·ARCHITECTURE 경계·ADR 스택·UI 기준을 검토한다.
3. `phases/1-live-data/index.json`의 step 1만 갱신한다. 성공은 completed와 산출물/인터페이스/검증 한 줄 summary. 3회 수정 후 실패는 error와 구체 error_message. 필수 외부 인증·권한은 blocked와 구체 blocked_reason 후 즉시 중단한다.
4. 0-offline-mvp에서는 MLIT 키·클라우드·Docker 없음 자체가 차단 사유가 아니다. 해당 step은 모의/순수 경로로 검증한다. 패키지·자산 다운로드 등 샌드박스 권한은 우회하지 않는다.

## 금지사항

- .env·.env.*·*.env를 열람·검색·소싱·복사·도구 입력으로 전달하지 않는다. 이유: 사용자 보호 파일이다.
- 미정 필터·표본 기준을 생산 기본값으로 확정하지 않는다. 이유: 실제 분포 확인 전이다.
- 합성을 운영 빈/오류 폴백이나 실제 통계로 제공하지 않는다. 이유: 데이터 의미가 바뀐다.
- 기존 테스트를 깨뜨리거나 삭제해 AC를 통과시키지 않는다.
- superpowers·별도 계획/worktree/위임/커밋 워크플로우·새 스택을 사용하지 않는다.
- git commit/push·중첩 execute.py를 실행하지 않는다. 커밋은 harness가 담당한다.
