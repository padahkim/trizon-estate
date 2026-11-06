# Step 3: release-verification

## 읽어야 할 파일

- `AGENT.md`
- `docs/PRD.md`
- `docs/ARCHITECTURE.md`
- `docs/ADR.md`
- `docs/UI.md`
- `README.md`
- `AGENT.md`
- `src/app/page.tsx`
- `src/lib/server/market-data.ts`
- `supabase/migrations/`
- `prompts/review.md`

먼저 관련 파일과 앞 step의 실제 산출물을 읽는다. 경로가 아직 없으면 해당 이전 step 완료 여부를 확인한다. 지정한 인터페이스와 정식 계약을 따르고 필요 없는 모듈은 추가하지 않는다.

## 작업

로컬전체검증·실제수집/적재결과를확인한뒤Vercel전용팀/프로젝트에배포검증한다. Vercel MCP우선,대상이불명확하거나인증필요하면blocked. 새서비스/유료리소스를임의구매하지않는다. 웹변수는SUPABASE_URL/읽기ANON두개만,MLIT/service_role미등록·Node공통지원메이저·프로덕션demo차단을확인한다.

Vercel에직접배포할때격리runtime사용과소스패키징을공식Next.js기본경로에맞춰확인하고환경파일을업로드하지않는다. 배포보호가있으면전용스킬로인증된검증을수행한다. 실제브라우저전체지도·실제기준/수집일·23구선택·차트·결측·출처·모바일/키보드·추가DB요청0을확인하고빌드/런타임오류로그를확인한다. 실제키를로그·응답·번들에출력하지않는다.

README·정식문서·실제운영명령·검증결과·남은제약을정리하고최종리뷰한다. 실제성공하지않은부분을완료로표시하지않는다. 사용자별도요청없는git push는하지않고하네스가커밋하게한다.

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
3. `phases/1-live-data/index.json`의 step 3만 갱신한다. 성공은 completed와 산출물/인터페이스/검증 한 줄 summary. 3회 수정 후 실패는 error와 구체 error_message. 필수 외부 인증·권한은 blocked와 구체 blocked_reason 후 즉시 중단한다.
4. 0-offline-mvp에서는 MLIT 키·클라우드·Docker 없음 자체가 차단 사유가 아니다. 해당 step은 모의/순수 경로로 검증한다. 패키지·자산 다운로드 등 샌드박스 권한은 우회하지 않는다.

## 금지사항

- .env·.env.*·*.env를 열람·검색·소싱·복사·도구 입력으로 전달하지 않는다. 이유: 사용자 보호 파일이다.
- 미정 필터·표본 기준을 생산 기본값으로 확정하지 않는다. 이유: 실제 분포 확인 전이다.
- 합성을 운영 빈/오류 폴백이나 실제 통계로 제공하지 않는다. 이유: 데이터 의미가 바뀐다.
- 기존 테스트를 깨뜨리거나 삭제해 AC를 통과시키지 않는다.
- superpowers·별도 계획/worktree/위임/커밋 워크플로우·새 스택을 사용하지 않는다.
- git commit/push·중첩 execute.py를 실행하지 않는다. 커밋은 harness가 담당한다.
