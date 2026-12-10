# 온하루 · Personal AI Assistant

일정, 할 일, 가계부, 냉장고, 공과금, 메모, 개발·학습, 생활 분석을 채팅과 관리 화면에서 사용하는 개인 AI 비서입니다.

## 개발 실행

Node.js 24와 npm이 필요합니다.

```sh
npm ci
npm run dev
```

개발 서버 포트는 3000입니다. 기본 화면은 `/assistant`입니다. 기본 설정에서는 로그인 없이 Mock Provider를 사용합니다. 가상 레코드, 채팅 세션, 테마와 직접 저장한 기억은 브라우저에 보관됩니다. 브라우저 데이터를 지우면 초기 예시가 다시 표시됩니다. 다른 기기와 동기화되지 않으므로 실제 개인정보를 입력하지 마세요.

```sh
npm run lint
npm run typecheck
npm test
npm run build
```

## 집 PC에서 PostgreSQL 모드로 실행

Docker Desktop의 Linux 컨테이너 모드를 사용합니다. 새로 설치할 때는 `.env.example`을 복사해 운영용 `.env.prod`와 개발용 `.env.dev`를 따로 만듭니다. 두 환경의 DB 비밀번호와 인증 비밀키는 서로 다르게 생성합니다.

- 운영용은 `WEB_PORT=3001`, `RESTART_POLICY=unless-stopped`로 설정하고, 개발용은 `WEB_PORT=3002`, `RESTART_POLICY=no`로 설정합니다. 로컬 접속 시 `AUTH_URL`은 해당 주소와 포트로 설정합니다. 실제 접속 주소가 HTTPS 주소라면 `AUTH_URL`도 그 주소로 맞춥니다.
- `DEMO_MODE=false`, `POSTGRES_PASSWORD`, `DATABASE_URL`, `AUTH_SECRET`, 최초 계정의 `ADMIN_EMAIL` 및 `ADMIN_PASSWORD_HASH`를 설정합니다.
- Compose 내부의 `DATABASE_URL` 형식은 `postgresql://assistant:<URL로 인코딩한 비밀번호>@db:5432/assistant`입니다. 외부 PostgreSQL을 사용할 때는 제공자의 연결 URL 및 TLS 설정을 사용합니다. 마이그레이션에는 세션 단위 잠금을 지원하는 직접 접속 또는 세션 풀러를 사용합니다.
- `node -p "require('node:crypto').randomBytes(32).toString('base64url')"`로 `AUTH_SECRET`을 생성합니다. PowerShell 7 이상에서는 `Read-Host "온하루 비밀번호" -MaskInput | node scripts/password-hash.mjs`로 첫 계정의 해시를 생성합니다. 계정 생성은 기존 이메일의 비밀번호를 덮어쓰지 않습니다.

새 운영 환경에서는 다음 순서로 실행합니다.

```sh
docker compose --env-file .env.prod -p onharu-prod --profile database up -d --wait db
docker compose --env-file .env.prod -p onharu-prod build web
docker compose --env-file .env.prod -p onharu-prod run --rm --no-deps web node scripts/db.mjs migrate
docker compose --env-file .env.prod -p onharu-prod run --rm --no-deps web node scripts/db.mjs create-owner
docker compose --env-file .env.prod -p onharu-prod up -d web
```

개발 환경은 같은 명령에서 `.env.dev`와 `-p onharu-dev`를 사용합니다. 프로젝트별 Compose 네트워크와 볼륨이 분리되며 PostgreSQL 포트는 호스트에 게시하지 않습니다. 외부 PostgreSQL을 쓰는 경우 Compose `db`를 시작하는 첫 명령은 생략합니다. 개발 셸에서 DB에 접근할 수 있다면 환경 변수를 주입한 뒤 `npm run db:migrate`와 `npm run db:create-owner`를 직접 실행할 수도 있습니다.

### 대한민국 공휴일

일정·일상·야구 캘린더에서 대한민국 공휴일과 대체·임시공휴일을 표시합니다. 설정의 **대한민국 공휴일 표시**는 기본으로 켜져 있습니다. 운영 DB는 해당 설정을 저장하기 위해 `010_calendar_preferences.sql`을 적용합니다.

공휴일은 [우주항공청 월력요항을 정리한 holidays-kr](https://github.com/hyunbinseo/holidays-kr)의 연도별 자료를 서버에서 조회합니다. 외부 조회에 실패하면 서버 캐시 또는 앱에 포함된 2018~2027년 자료를 사용합니다. 이후 연도의 월력요항·임시공휴일은 자료에 반영된 뒤 표시됩니다. 외부 조회에는 공개 연도만 사용합니다.

### 관리비·공과금

같은 청구월에 실제 관리비와 참고용 관리비를 각각 등록할 수 있습니다. 월별·연간 통계와 전년 동월 비교는 입력한 고지서 합계를 사용합니다. 주차비는 항목별로 확인할 수 있으며, 확인된 0원과 미입력을 구분합니다. 총 주거비는 관리비 고지서 합계와 별도 입력한 가스비를 합산합니다. 연간 비교 합계에는 양쪽 연도의 고지서 합계가 확인된 동일 월을 반영합니다.

월 중간에 입주하거나 퇴거한 달과 일부가 겹치는 가스 사용 기간도 실제 관리비로 등록할 수 있습니다. 거주 기간 밖 청구는 실제 관리비 선택을 확인한 후 입력 금액 그대로 저장합니다. 표·CSV 가져오기도 같은 기준을 적용합니다. PostgreSQL 운영 모드는 아래 업데이트 절차에서 `009_utility_parking.sql`을 적용합니다.

### 정산·대납 관리

가계부의 **수입·지출 내역**에서 거래별 분류, 결제·입금 방식, 결제수단, 사용처를 지정할 수 있습니다. 분류는 별도 화면에서 관리하고 결제수단은 거래 입력 중에도 추가할 수 있습니다. **가져오기**에서 Excel·Markdown 표를 붙여넣거나 CSV 파일을 선택한 뒤 정상 행을 확인합니다. 필요한 양식과 현재 조회 결과를 CSV로 받을 수 있습니다.

**월별 통계**에서 기간·분류·결제수단별 실제 소비와 자금 유출입을 확인합니다. 카드 승인 거래는 카드결제로, 결제계좌에서 빠져나간 카드대금은 집계 구분을 ‘카드 대금 출금’으로 기록합니다. 본인 계좌 사이의 자금 이동은 ‘본인 계좌 간 이체’로 지정합니다. 고정지출 납부, 구독 결제 및 정산·대납에 같은 거래가 이미 있으면 원본 거래를 연결합니다.

**기초 재무 내역**에서 가계부 작성 시작일과 이전 내역 기준일을 정합니다. 이전 누적 금액은 전체 또는 연도·월과 분류·결제수단별로 입력할 수 있습니다. 기초 자산, 대출, 카드 미결제·할부는 잔액 기준일을 입력하고 이후 납부를 별도로 기록합니다. 예전 정산·대납은 기존 탭에 최초 결제와 회수 내역을 등록하면 이 화면에도 나타납니다. 사용자의 날짜를 서비스에 고정하지 않으며 입력한 기초 잔액은 가계부 수입으로 집계하지 않습니다. 기존 PostgreSQL 문서를 확장해 저장하므로 이번 변경에 필요한 신규 SQL 마이그레이션은 없습니다.

카드 거래의 기본 결제 구분은 일시불입니다. 할부를 선택하면 거래의 구매 원금과 조건으로 **기초 재무 내역 → 가계부 카드 할부**에 회차별 예상 금액이 표시됩니다. 첫 납부 예정일을 입력하면 월별 예상 납부에도 반영합니다. 실제 납부에서 원금·이자·완료 회차를 입력하거나 중도 상환을 기록할 수 있습니다. 이미 카드대금 출금 거래를 등록했다면 납부일과 합계가 같은 기존 거래를 연결해 자금 유출을 한 번만 집계합니다. 작성 시작일 이전에 일부 납부한 할부는 같은 화면의 **카드 미결제·할부**에서 기준일 납부액과 완료 회차를 입력합니다.

가계부의 **정산·대납 관리**에서 일반 정산, 대납, 입금 이력과 미수금을 관리합니다. 이미 입력한 결제·출금·입금은 기존 거래로 연결합니다. 카드 승인 원금과 실제 카드대금 출금은 따로 기록하고, 연결된 거래를 다시 등록하지 않습니다. 원본 거래의 금액·일자·분류를 변경하려면 정산에서 연결을 먼저 해제합니다. 운영 DB에는 실행기로 `005` 마이그레이션까지 적용합니다.

### 반복 대납과 소비패턴

가계부 → 고정 지출 관리에서 용도를 **대납·정산**으로 선택하고 대상, 정산 예정금액, 수령 수단을 입력합니다. **이 달 예정 내역 생성**으로 월별 내역을 만든 뒤 **납부 내역**에서 실제 결제액을 기록합니다. 자동 생성을 끈 경우 **정산 상세 → 정산 내역 생성**으로 시작합니다. 회차별 정산액은 실제 결제액에 맞게 수정할 수 있습니다.

**정산 상세**에서 여러 번 받은 금액을 각각 기록할 수 있습니다. 현금이나 계좌로 받은 금액은 일반 수입과 구분됩니다. 이미 가계부에 기록한 결제나 입금은 기존 거래로 연결하세요. 연결을 해제하면 원본 거래는 일반 거래로 돌아갑니다. 수령액을 차감하고 남은 금액은 미수금이며, 포기하거나 본인이 부담하기로 확정한 금액은 조정일의 소비로 집계합니다.

월별 통계와 생활 분석의 **소비 범위**에서 전체, 고정 또는 변동 소비를 선택할 수 있습니다. 자세한 설계와 검증 결과는 [개발 이력](docs/development-history/05-recurring-reimbursements.md)을 참고하세요.

### 야구 직관·예매

사이드바의 **야구**에서 대시보드, 달력, 예매, 직관 기록, 통계를 확인합니다. 설정에서 기본 응원팀(롯데 자이언츠)을 바꿀 수 있습니다. 경기 CSV는 일시와 경기 머리글을 포함하며, 경기 기록과 예매는 각각 관리합니다. 전체 데모 데이터를 옮길 때는 설정의 브라우저 JSON 내보내기를 사용합니다. 운영 DB에는 `006` 마이그레이션까지 적용합니다. 예매 알림은 앱을 열어 확인하는 방식입니다.

### 일상 기록과 구독 서비스

사이드바의 **일상 기록**에서는 활동, 완료한 기존 일정·할 일, 실제 관람·학습으로 구성된 타임라인을 볼 수 있습니다. 돌아가며 결제는 그룹별 차례와 결제 통계를 제공하며 가계부와 별도로 집계합니다. 가계부의 **구독 서비스 관리**에서는 결제 주기, 예상액, 실제 결제와 이력을 확인합니다. 실제 결제를 기록할 때 가계부 반영 또는 기존 거래·고정지출 납부 연결을 선택할 수 있습니다.

두 메뉴의 가져오기에서 Excel·Markdown·CSV를 확인 후 추가하고, JSON으로 내보낼 수 있습니다. 구독 알림은 일정과 대시보드에서 확인합니다.

### 채팅과 AI 오류

Enter로 전송하고 Shift+Enter로 줄을 바꿉니다. 모바일에서는 입력창 옆 줄바꿈 버튼도 사용할 수 있습니다. 이전 대화에서 제목을 바꾸거나 대화를 삭제할 수 있으며, 전체 삭제는 확인 문구 `전체 삭제`가 필요합니다. 채팅을 삭제해도 설정에 저장한 AI 기억은 유지됩니다.

Ollama가 업데이트 또는 시작 중이면 화면 안내를 확인해 잠시 후 **같은 메시지로 다시 시도**를 선택합니다. AI 서버 대기 시간은 `AI_TIMEOUT_MS`(기본 25000ms, 허용 1000~120000ms)로 조절합니다. 실패 로그에는 Provider, 분류, 응답 소요 시간과 확인 가능한 HTTP 상태를 기록합니다. 프롬프트와 인증정보는 기록하지 않습니다.

### 기존 DB와 브라우저 데이터

기존 Compose에서 업그레이드할 때는 먼저 DB 백업을 검증하고 **기존 폴더, 프로젝트 이름, 볼륨**을 사용합니다. 이름을 새 운영 프로젝트로 바꾸면 별도 빈 볼륨이 연결됩니다. 변경된 이미지를 빌드하고 일반 `migrate`를 실행합니다. 기존 초기화 스크립트로 만든 DB라는 진단을 받으면, 이전 001–003 중 적용된 범위를 확인한 뒤 다음 명령을 실행합니다.

```sh
docker compose run --rm --no-deps web node scripts/db.mjs migrate --adopt-legacy
```

마이그레이션은 파일명과 체크섬을 기록하며, 이미 적용한 SQL과 기존 행을 유지합니다. 기존 이메일이 대소문자만 다른 상태로 중복되어 있으면 마이그레이션이 중단됩니다. 계정 병합·삭제는 관리자가 판단합니다.

설정의 **브라우저 데이터 가져오기**에서 대상과 계정을 확인한 뒤 가져옵니다. 데모와 운영 주소가 다르면 데모 설정에서 JSON 파일로 내보냈다가 운영 설정에서 선택합니다. 기존 PostgreSQL의 대상 영역에 데이터가 있으면 덮어쓰지 않으며, 계정당 한 번만 가져옵니다. 파일과 브라우저 원본은 그대로 남습니다. 운영 중 DB 연결이 끊기면 오류를 표시합니다.

## 터미널에서 비밀번호 초기화

서버 터미널에서 기존 계정의 이메일을 지정합니다. 비밀번호와 확인 입력은 화면에 표시되지 않습니다. 문자와 숫자를 포함한 8~256자로 설정하세요.

```sh
# 개발 환경
docker compose --env-file .env.dev -p onharu-dev run --rm --no-deps web node scripts/db.mjs reset-password account@example.com

# 운영 환경
docker compose --env-file .env.prod -p onharu-prod run --rm --no-deps web node scripts/db.mjs reset-password account@example.com
```

해당 환경의 DB가 실행 중이고 `011` 마이그레이션과 이 명령을 포함한 웹 이미지가 준비되어 있어야 합니다. 대화형 터미널에서 실행하세요. 초기화는 기존 scrypt 형식으로 비밀번호를 교체하고 기존 세션을 무효화합니다. 계정 권한, 상태, 기존 비밀번호 변경 요구 설정 및 개인 데이터는 보존됩니다. 비활성 계정은 활성화 후 로그인할 수 있습니다.

## 다중 사용자와 관리자

`011_multi_user_access.sql` 적용 후 기존 계정 중 가장 먼저 생성된 계정으로 로그인하면 **관리자 화면** 링크가 보입니다. 기존 계정의 ID, 비밀번호와 개인 기록은 그대로 유지됩니다. 이전 로그인 세션은 새 토큰 발급을 위해 다시 로그인해야 합니다. 신규 설치에서는 마이그레이션 후 `create-owner`를 한 번 실행해 최초 관리자 계정을 만듭니다.

관리자 화면에서 승인제·가입 차단·자유 가입, 회원 상태, 메뉴 권한, 공지와 AI 이용 한도를 설정할 수 있습니다. 기본 정책은 승인제입니다. 본인 이름과 비밀번호 변경 및 탈퇴는 **내 계정**에서 처리합니다. 초기 비밀번호를 전달할 때는 안전한 별도 채널을 사용하고 계정의 첫 로그인 비밀번호 변경을 요구할 수 있습니다.

개발 DB에 먼저 `011`을 적용하고 기존 로그인·업무 기록, 신규 회원과 관리자 화면을 확인하세요. 운영 반영 전 백업의 복원 가능 여부를 점검합니다. 기존 Compose 프로젝트와 볼륨을 사용해 웹을 중지하고 마이그레이션한 뒤 새 웹을 시작하세요. 마이그레이션 실패 시 트랜잭션이 롤백됩니다. 마이그레이션 후 이전 버전으로 되돌려야 하면 사전 백업을 별도 DB에 복원해 확인한 후 전환하세요. 이미 여러 계정이 있으면 서비스 재개 전에 최초 관리자가 맞는지 확인하세요.

계정 삭제와 회원 탈퇴는 서버의 개인 기록을 지우고 계정을 익명화합니다. 기존 백업의 삭제는 보관 주기에 따릅니다. 설정에서 현재 계정에 허용된 작업공간만 JSON으로 내보낼 수 있습니다. 운영 로그는 로그인 성공·실패 유형과 관리자 작업 결과, AI 처리량만 기록합니다. 관리자 화면의 로그는 최근 100건을 조회하며 자동 보관 만료 작업은 추후 운영 범위입니다.

### 집 PC의 개발·운영 업데이트

일상·구독, 주차비, 공휴일 설정에는 각각 008, 009, 010 마이그레이션이 필요합니다. 다중 사용자 및 관리자 화면에는 011이 필요합니다. 개발은 아래 명령의 환경 파일과 프로젝트를 .env.dev, onharu-dev로 바꿔 먼저 확인하세요. 개발 포트 3002·재시작 정책 no와 운영 포트 3001·재시작 정책 unless-stopped를 유지합니다.

기존 `onharu-prod_assistant-db` 볼륨의 백업과 SHA-256 체크섬을 먼저 확인합니다. 최신 코드를 받은 뒤 현재 `.env.prod`에 `RESTART_POLICY=unless-stopped`를 추가합니다. 기존 DB 연결 정보, 포트 3001, Tailscale 접속 주소는 유지합니다. 현재 환경 이름과 볼륨을 그대로 사용하는 순서는 다음과 같습니다.

```sh
docker compose --env-file .env.prod -p onharu-prod build web
docker compose --env-file .env.prod -p onharu-prod stop web
docker compose --env-file .env.prod -p onharu-prod --profile database up -d --wait db
docker compose --env-file .env.prod -p onharu-prod run --rm --no-deps web node scripts/db.mjs migrate
docker compose --env-file .env.prod -p onharu-prod up -d web
```

`007`은 기존 채팅의 저장 위치를 변경하므로 이전 WEB을 중지하고 마이그레이션을 성공적으로 적용한 후 새 WEB을 시작합니다. 이전 버전으로 복구하려면 마이그레이션 전 백업을 사용합니다. 개발 환경은 `.env.dev`에 `RESTART_POLICY=no`를 지정하고 `onharu-dev`와 기존 포트 3002를 사용합니다. 두 환경 모두 볼륨 삭제 옵션을 사용하지 않습니다.

업데이트 후 `docker inspect --format '{{.HostConfig.RestartPolicy.Name}}' onharu-prod-web-1 onharu-prod-db-1`로 운영 정책을 확인하고, 개발 컨테이너에도 같은 방식으로 `no`가 설정됐는지 확인합니다. 이전 대화와 AI 기억이 남아 있는지, 스마트폰에서 새 대화를 시작할 수 있는지 확인합니다.

## 설계 문서

- [개발 지침](AGENTS.md)
- [요구사항](docs/REQUIREMENTS.md)
- [아키텍처](docs/ARCHITECTURE.md)
- [DB 설계](docs/DATABASE.md)
- [UI 설계](docs/UI_DESIGN.md)
- [개발 작업](docs/TASKS.md)

## AI 채팅과 음성

텍스트 채팅은 기존 Ollama 구성을 사용합니다. 답변은 생성 중 표시되며 완료된 답변만 저장합니다. 응답 길이는 최대 2,000자이며 최근 메시지 최대 10개를 문맥으로 사용합니다. 답변을 다시 생성하면 마지막 답변만 교체합니다.

### 개발 환경에서 음성 인식 시작

1. 기존 `.env.dev`에 `STT_ENABLED=true`를 추가합니다. 선택 설정의 기본값은 `STT_MODEL=small`, `STT_DEVICE=cpu`, `STT_COMPUTE_TYPE=int8`, `STT_CPU_THREADS=4`입니다.
2. 기존 개발 DB를 유지한 채 아래 명령으로 음성 서비스와 WEB을 준비합니다. 안내는 저장소 루트 기준입니다.

```powershell
docker compose --env-file .env.dev -p onharu-dev --profile database up -d --wait db
docker compose --env-file .env.dev -p onharu-dev --profile voice up -d --build stt
docker compose --env-file .env.dev -p onharu-dev build web
docker compose --env-file .env.dev -p onharu-dev stop web
docker compose --env-file .env.dev -p onharu-dev run --rm --no-deps web node scripts/db.mjs migrate
docker compose --env-file .env.dev -p onharu-dev up -d web
```

마이그레이션이 실패하면 원인을 해결하기 전 WEB을 시작하지 마세요. 운영에서는 기존 운영 백업을 확인한 뒤 위 명령의 환경 파일과 프로젝트를 `.env.prod`, `onharu-prod`로 바꿔 수동 적용합니다. 운영 DB 볼륨은 그대로 사용합니다.

Docker가 Python 의존성과 최초 모델 파일을 내려받습니다. 브라우저나 Windows에 별도 인식 프로그램을 설치할 필요는 없습니다. 모델 다운로드가 제한된 곳에서는 이미 준비한 로컬 모델 디렉터리를 내부 캐시에 제공하고 `STT_MODEL`로 컨테이너 안의 경로를 지정할 수 있습니다. 사설 CA가 필요한 빌드에서는 `services/stt/Dockerfile`의 선택적 BuildKit `pip_ca` 시크릿으로 신뢰할 CA 묶음을 전달합니다. STT 포트는 호스트에 공개하지 않습니다. 개발·운영 모델 캐시도 Compose 프로젝트별로 분리됩니다. 메모리가 부족한 집 PC에서는 두 음성 서비스를 동시에 띄우는 대신 필요한 쪽을 선택하세요.

마이크는 localhost 또는 Tailscale HTTPS에서 권한을 허용해야 합니다. 녹음 최대 60초·4MB, 사용자당 분당 8회, 서비스당 동시 추론 1건이며 전사 결과는 입력창에만 추가됩니다. 음성은 디스크에 저장하지 않습니다. 설정에서 인식 언어와 녹음 시간, 음성·속도·음량·높낮이를 바꿀 수 있습니다. 음성 응답은 브라우저가 제공하는 로컬 한국어 음성이 필요하며 자동 재생 기본값은 꺼짐입니다. 모바일에서 자동 재생이 제한되면 답변의 재생 버튼을 사용하세요.
