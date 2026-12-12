# 프로젝트 기반, 저장 경로와 운영 환경

## 2026-11-27 · 설계에서 데모 구현까지

- **사용자 요구와 초기 설계** — 기존 설계 문서를 유지하고 AI 채팅 중심의 한국어 PC·모바일 화면과 12개 주요 화면을 먼저 구축한다. 가상 데이터로 동작하고 실제 개인정보와 인증정보는 사용하지 않는다. 문서에는 모듈러 모놀리스와 Next.js App Router, TypeScript, Tailwind CSS, shadcn/ui, PostgreSQL, Auth.js, Docker Compose, Ollama가 기록되어 있다. 초기 제외 대상으로 Spring Boot, nginx, Redis, Kafka, Kubernetes, LangChain이 제시됐다. 최초 기술별 채택자와 비교 실험, 정확한 요청일은 **사용자 확인 필요**.
- **구현과 흐름** — 설계 파일 업로드 후 `src/app/[screen]/page.tsx`, `src/components/workspace.tsx`, `src/features/modules.ts`로 공통 레이아웃, 기본 화면, 가상 레코드와 탐색을 구성했다. `src/components/use-local.ts`가 브라우저 데이터를 담당하고, `src/lib/ai/provider.ts`에 Mock·Ollama 인터페이스를 두었다. 기반 스키마 `001`은 사용자, 일정·할 일·거래, 재고, 청구, 채팅·기억 등 업무 테이블을 정의했다. DB 초기 테이블 존재와 웹의 실제 저장 연결은 별도 단계였다.
- **빌드 개선** — `next.config.ts`의 `agentRules: false`로 시작 시 프로젝트 지침을 유지하도록 설정했다. Dockerfile은 npm 설치 단계에 선택적으로 CA 번들을 주입할 수 있게 했으며 기존 npm 검증을 사용했다. 당시 원본 오류 메시지와 발생 환경은 **사용자 확인 필요**.
- **근거와 검증** — `5603b7e`, `755cfaf`, `ccf7e2e`, `d5a4655`. `tests/core.test.ts`와 TASKS의 기본 화면·빌드 검증 기록이 있다. 개별 커밋의 원본 실행 로그와 초기 화면의 운영 반영일은 확인되지 않는다.

## 2026-11-27 · 실제 PostgreSQL과 인증

- **사용자 결정** — 데모는 유지하고 운영은 PostgreSQL을 필수로 사용한다. 장애 시 Local Storage로 전환하지 않으며, 기존 브라우저 데이터는 명시적 확인 후 이관한다.
- **구현 선택** — 기능별 정규화 API는 초기 설계의 후보였다. 실제 구현은 기존 UI가 업무 영역 단위 상태를 편집하는 흐름을 살리기 위해 `004`의 사용자별 `workspace_documents` JSONB와 `workspace_imports`로 연결했다. 각 화면의 동시 변경은 문서 리비전으로 검출할 수 있지만, 필드별 SQL 집계와 관계형 제약을 활용하려면 별도 정규화가 필요하다. 정규화 테이블은 유지되며 업무별 정규화 이관·SQL 집계는 후속이다. 이 구조의 선택 이유는 실제 저장 경로에서 확인되며 추가 대안 비교 기록은 **사용자 확인 필요**.
- **흐름과 변경점** — `src/auth.ts`의 Auth.js Credentials/JWT → `/api/workspace`의 세션·Origin·요청 크기 확인 → `src/services/workspace-validation.ts`와 Service의 도메인 및 참조 검사 → `src/repositories/workspace.ts`의 소유자 잠금·리비전 검사 → DB. 오래된 리비전은 409, 저장 서비스 장애는 503이며 데모 로컬 데이터로 자동 전환하지 않는다. 이관은 대상이 비어 있을 때만 트랜잭션으로 진행한다. `scripts/db.mjs`는 적용 순서와 체크섬을 검증하며, 기존 초기화 스키마를 인수하는 명령은 별도로 제공한다.
- **근거와 검증** — `3f906bc`, `tests/workspace.test.ts`. TASKS에 임시 PostgreSQL 17의 마이그레이션·운영 모드 검증과 사용자 확인의 집 PC 개발·운영 DB 분리가 기록되어 있다. 집 PC의 개별 코드 버전 적용일은 확인되지 않는다.

## 2026-11-28 · 채팅 신뢰성과 재시작

- **사용자 요청** — Enter 전송·한글 IME 보호, 채팅 이름 변경·삭제, 장기 기억 유지, Ollama 시작·업데이트 과정의 연결 실패와 타임아웃 처리, 운영과 개발의 재시작 정책 분리. 운영 컨테이너에는 사용자가 수동 재시작 정책을 적용했고, 재생성 후에도 설정이 유지되도록 Compose 반영을 요청했다.
- **구현과 데이터 흐름** — 채팅을 도메인 JSON에서 관계형 세션·메시지로 이관했다. `007`은 메시지 출처 참조와 답변 중복을 제어하며 채팅 삭제에서 저장된 기억을 보존한다. `src/repositories/chat.ts`가 사용자별 잠금 아래 세션과 메시지를 변경한다. `src/components/chat.tsx`가 요청·수동 재시도 UI를, `src/lib/ai/failure.ts`와 Provider가 연결 및 대기 제한을 처리한다. 저장된 질문 ID를 재시도에 사용해 답변 중복을 방지한다. 화면 단위 JSON 방식은 이행 전 구조이며 메시지별 소유권과 중복 제약의 관리 범위가 관계형 전환으로 달라졌다.
- **운영과 검증** — `compose.yaml`이 `RESTART_POLICY`를 사용한다. 운영은 `onharu-prod`, 3001, `unless-stopped`이고 개발은 `onharu-dev`, 3002, `no`다. Compose 프로젝트별 볼륨과 환경 파일을 사용한다. TASKS에는 Windows Docker Desktop/WSL2, Tailscale HTTPS와 5G 접속, Ollama 0.40.19/Gemma3 4B, 재부팅 후 자동 시작, SHA-256 백업 확인과 30일 보관을 사용자가 확인한 사실이 기록되어 있다. `daa97bf`의 런타임 조건은 `tests/chat.test.ts`에 들어 있으며 집 PC의 새 정책으로 재생성 및 `007` 적용 재확인은 TASKS에서 후속 상태다. 두 환경을 분리한 배포 구조와 실제 커밋 반영 여부는 구분한다.

## Windows PowerShell 수동 배포 · 2026-12-09

- **요청일·개발일** — 2026-12-09. 사용자는 기존 main, 환경 파일, Compose 프로젝트, DB 컨테이너와 볼륨을 유지하면서 여러 배포 명령을 한 번에 실행하도록 요청했다. 운영은 사용자 확인과 기존 백업을 요구했다.
- **구현 결정** — `deploy.ps1`은 기존 README의 수동 순서를 실행한다. 새 백업 구현은 집 PC의 백업·보관 정책과 책임이 겹치므로, 기존 스크립트 경로를 사용자 설정으로 받고 종료 코드와 새 백업 산출물을 확인한다. 복원 전용 검증은 기존 별도 절차에 둔다.
- **흐름** — 깨끗한 main의 fast-forward 갱신 → Compose·기존 DB 볼륨 확인 → 운영 확인 및 백업 → WEB 빌드·중지 → 기존 DB 시작 및 상태 확인 → 마이그레이션 → WEB 시작 및 로그인 확인. DB와 마이그레이션 실패는 뒤 단계 진입을 차단한다. 배포 로그는 Git 메타데이터 디렉터리에 보관한다. 애플리케이션과 DB 구조 변경은 없다.
- **상태** — 실제 집 PC 배포와 기존 백업 스크립트 연동은 미실행. 스크립트와 사용 안내를 작업 트리에 추가했다.
- **검증 및 Git** — Linux PowerShell 7.5에서 문법을 확인했다. 임시 Git 저장소와 대체 Docker·HTTP 명령으로 개발·운영 성공, 운영 확인 취소, 백업 종료 오류, 새 산출물 누락, 대상 포트 불일치, 마이그레이션 실패 시 WEB 재기동 차단 및 결과 로그를 검증했다. 실제 Compose의 설정 해석에서도 개발 포트와 볼륨 이름을 확인했다. lint, typecheck, 테스트 58개, build를 통과했다. Windows와 집 PC Docker에서의 실제 배포는 미검증이며 Git 상태는 미커밋이다.
