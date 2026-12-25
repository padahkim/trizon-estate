# Step 2: ingest-publish

## 읽어야 할 파일

- `AGENT.md`
- `docs/PRD.md`
- `docs/ARCHITECTURE.md`
- `docs/ADR.md`
- `docs/UI.md`
- `scripts/ingest/cli.ts`
- `scripts/ingest/ingest.ts`
- `supabase/migrations/`
- `supabase/tests/`
- `src/lib/server/market-data.ts`
- `README.md`

먼저 관련 파일과 앞 step의 실제 산출물을 읽는다. 경로가 아직 없으면 해당 이전 step 완료 여부를 확인한다. 지정한 인터페이스와 정식 계약을 따르고 필요 없는 모듈은 추가하지 않는다.

## 작업

확정criteria·검증한DBRPC와기존수집CLI를통합한다. 먼저로컬통합실패테스트로CLI→정제→반영RPC→익명조회공개계약까지검증한다. 실제클라우드대상은사용자가지정한trizon-estate전용프로젝트여야하고,키는환경파일을읽지않는상속환경또는사용자실행결과만사용한다.

원격마이그레이션은로컬검증후고정Supabase CLI v3 --help와명시적--remote대상을확인한다. 대상/권한불명은blocked. 실제XIT001기준포함20분기수집·검증끝난뒤반영1회,실패기존자료유지·다른분기보존·익명조회성공을확인한다. 에이전트가보호된.env를읽어실행하지않고필요시사용자가정확한CLI를실행하게한다. 사용자에게키/원본을채팅에보내라고하지않는다.

비식별건수·기준분기·수집일·서버읽기결과로실제성공을검증한다. 합성통합과실제클라우드검증을명확히구분한다.

## Acceptance Criteria

```bash
python3 -m pytest scripts/ -q --confcutdir=scripts --rootdir=scripts -p no:cacheprovider
node --test scripts/sample-mlit.test.ts
npm run check
npm run lint
npm test
npm run build
npm run test:db
npm run test:e2e
```

step0은 위 npm 명령을 실제 제공한 뒤 실행한다. 이후에는 이미 제공된 명령을 사용한다. 합성 테스트를 실제 API·DB·배포 성공으로 보고하지 않는다.

## 검증 절차

1. 의미 있는 테스트를 먼저 작성하고 실패를 실행으로 확인한 뒤 구현한다.
2. AC를 직접 실행한다. AGENT CRITICAL·ARCHITECTURE 경계·ADR 스택·UI 기준을 검토한다.
3. `phases/1-live-data/index.json`의 step 2만 갱신한다. 성공은 completed와 산출물/인터페이스/검증 한 줄 summary. 3회 수정 후 실패는 error와 구체 error_message. 필수 외부 인증·권한은 blocked와 구체 blocked_reason 후 즉시 중단한다.
4. 0-offline-mvp에서는 MLIT 키·클라우드·Docker 없음 자체가 차단 사유가 아니다. 해당 step은 모의/순수 경로로 검증한다. 패키지·자산 다운로드 등 샌드박스 권한은 우회하지 않는다.

## 금지사항

- .env·.env.*·*.env를 열람·검색·소싱·복사·도구 입력으로 전달하지 않는다. 이유: 사용자 보호 파일이다.
- 미정 필터·표본 기준을 생산 기본값으로 확정하지 않는다. 이유: 실제 분포 확인 전이다.
- 합성을 운영 빈/오류 폴백이나 실제 통계로 제공하지 않는다. 이유: 데이터 의미가 바뀐다.
- 기존 테스트를 깨뜨리거나 삭제해 AC를 통과시키지 않는다.
- superpowers·별도 계획/worktree/위임/커밋 워크플로우·새 스택을 사용하지 않는다.
- git commit/push·중첩 execute.py를 실행하지 않는다. 커밋은 harness가 담당한다.
