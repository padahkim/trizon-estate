# Step 0: project-setup

## 읽어야 할 파일

- `AGENT.md`
- `docs/PRD.md`
- `docs/ARCHITECTURE.md`
- `docs/ADR.md`
- `docs/UI.md`
- `README.md`
- `package.json (있으면)`
- `scripts/tdd_guard.py`

먼저 관련 파일과 앞 step의 실제 산출물을 읽는다. 경로가 아직 없으면 해당 이전 step 완료 여부를 확인한다. 지정한 인터페이스와 정식 계약을 따르고 필요 없는 모듈은 추가하지 않는다.

## 작업

기존 Python harness와 AGENTS.md를 보존하며 Node 26 이상 공식 안정판/Vercel 공통 최신 메이저·패치를 확인한다. .nvmrc와 engines.node를 고정한다. src/app App Router, TypeScript strict, Tailwind, 공식 shadcn/ui의 필요한 primitives를 초기화하고 exact dependency/lockfile을 제공한다. 공식 문서로 실제 호환 버전을 확인하고 전역 설치에 의존하지 않는다. 외부 네트워크/패키지 설치가 샌드박스에서 막히면 우회하지 말고 실패한 명령·필요한 패키지를 blocked_reason에 남긴다.

가장 먼저 의미 있는 app-shell smoke E2E와 실행 wrapper 단위 테스트를 작성하고 실패를 확인한다. 공식 shadcn 소스의 대응 테스트 파일도 생성 전에 준비한다. 구현 경로는 src/app/page.tsx, layout.tsx, globals.css, components/ui/button.tsx, lib/utils.ts, scripts/run-next.ts, 각각 필요한 테스트다. 기본 페이지는 UI.md의 차콜·타이포·헤더만 갖추며 랜딩/카드/임의 통계를 추가하지 않는다.

보호된 .env 파일을 Next CLI가 자동으로 읽지 않도록 실행 경계를 구현한다. scripts/run-next.ts의 prepareRuntime(root, target), runNext(mode, args) 같은 인터페이스를 쓰고, 허용된 소스·public·명시한 설정만 .runtime/app에 복사하며 node_modules를 연결한다. 복사 전에 이름/확장자를 검사하고 환경 파일·.git·개인설정을 탐색/복사하지 않는다. dev는 src/public/명시 설정 변경을 동기화하고 build/start는 같은 runtime을 사용한다. Next의 .env 로드를 내부 플래그로 우회하지 말고 실제로 환경 파일 없는 프로젝트 디렉터리에서 명령을 실행한다. 이 방식이 공식 Next 실행과 양립하는지 검증한다.

package scripts dev, dev:demo, check, lint, test, build, start, test:e2e를 실제 제공한다. test는 비대화형 단위 테스트, E2E는 production build/start와 Chromium을 사용한다. 현재 root 사용자 환경 파일을 읽는 dotenv/autoload를 넣지 않는다. dev:demo는 후속 step의 명시적 합성 경로를 위한 스크립트이며 초기에는 shell만 보여도 된다. .runtime/, .next/, 테스트 결과를 gitignore하고 AGENT의 현재 실행 가능한 AC와 README를 갱신한다. 새 primitive는 꼭 필요한 것만 추가한다.

재개 시 이미 작성된 앱·실행기·테스트·정확한 lockfile을 보존하고 현재 구현과 검증 결과를 읽는다. 제품 초기화를 반복하지 않는다. 실제 dev 동기화는 이전 step0-output.json에서 이미 검증됐으며, 관련 구현 변경이 없다면 별도 개발 서버를 다시 띄울 필요가 없다. 필요한 서버 검증은 Playwright webServer 또는 실행 시간 제한과 finally 정리를 갖춘 Node/Python 코드가 직접 자식을 시작·종료하게 한다. write_stdin 종료 입력에 의존하는 장시간 도구 세션을 만들지 않는다. 기존 개발 서버 3102는 하네스 종료 뒤 ECONNREFUSED로 실제 종료를 확인했다. 이 사항은 지정 AC 생략이나 실패 테스트 삭제를 허용하지 않는다.

## Acceptance Criteria

```bash
python3 -m pytest scripts/ -q --confcutdir=scripts --rootdir=scripts -p no:cacheprovider
node --test scripts/sample-mlit.test.ts
npm run check
npm run lint
npm test
npm run build
npm run test:e2e -- --grep app-shell
```

step0은 위 npm 명령을 실제 제공한 뒤 실행한다. 이후에는 이미 제공된 명령을 사용한다. 합성 테스트를 실제 API·DB·배포 성공으로 보고하지 않는다.

## 검증 절차

1. 의미 있는 테스트를 먼저 작성하고 실패를 실행으로 확인한 뒤 구현한다.
2. AC를 직접 실행한다. AGENT CRITICAL·ARCHITECTURE 경계·ADR 스택·UI 기준을 검토한다.
3. `phases/0-offline-mvp/index.json`의 step 0만 갱신한다. 성공은 completed와 산출물/인터페이스/검증 한 줄 summary. 3회 수정 후 실패는 error와 구체 error_message. 필수 외부 인증·권한은 blocked와 구체 blocked_reason 후 즉시 중단한다.
4. 0-offline-mvp에서는 MLIT 키·클라우드·Docker 없음 자체가 차단 사유가 아니다. 해당 step은 모의/순수 경로로 검증한다. 패키지·자산 다운로드 등 샌드박스 권한은 우회하지 않는다.

## 금지사항

- .env·.env.*·*.env를 열람·검색·소싱·복사·도구 입력으로 전달하지 않는다. 이유: 사용자 보호 파일이다.
- 미정 필터·표본 기준을 생산 기본값으로 확정하지 않는다. 이유: 실제 분포 확인 전이다.
- 합성을 운영 빈/오류 폴백이나 실제 통계로 제공하지 않는다. 이유: 데이터 의미가 바뀐다.
- 기존 테스트를 깨뜨리거나 삭제해 AC를 통과시키지 않는다.
- superpowers·별도 계획/worktree/위임/커밋 워크플로우·새 스택을 사용하지 않는다.
- git commit/push·중첩 execute.py를 실행하지 않는다. 커밋은 harness가 담당한다.
