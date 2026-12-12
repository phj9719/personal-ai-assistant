#Requires -Version 5.1
[CmdletBinding()]
param(
    [Parameter(Mandatory, Position = 0)]
    [ValidateSet('dev', 'prod')]
    [string]$Target,
    [Parameter(Position = 1)]
    [ValidateSet('update', 'stop', 'status')]
    [string]$Action = 'update',
    [string]$BackupScript = $env:ONHARU_PROD_BACKUP_SCRIPT,
    [string]$BackupDirectory = $env:ONHARU_PROD_BACKUP_DIRECTORY,
    [string]$BackupPattern = '*.dump'
)

$ErrorActionPreference = 'Stop'
$project = "onharu-$Target"
$port = if ($Target -eq 'prod') { 3001 } else { 3002 }
$volume = "${project}_assistant-db"
$composeArgs = @('--env-file', ".env.$Target", '--project-name', $project, '--file', 'compose.yaml', '--profile', 'database')
$started = (Get-Date).ToString('o')
$elapsed = [Diagnostics.Stopwatch]::StartNew()
$commit = 'unknown'
$result = 'failed'
$log = $null
$lock = $null
$stage = '사전 확인'
$recovery = 'Git 저장소, 환경 파일 및 Docker Desktop을 확인하세요.'
$exitCode = 0

function Invoke-Checked {
    param([string]$Program, [string[]]$Arguments, [switch]$Capture)
    $output = & $Program @Arguments
    $code = $LASTEXITCODE
    if ($code -ne 0) { throw "$Program 종료 코드 $code." }
    if ($Capture) { return $output }
    $output | Out-Host
}

function Compose {
    param([string[]]$Arguments, [switch]$Capture)
    Invoke-Checked docker (@('compose') + $composeArgs + $Arguments) -Capture:$Capture
}

function Begin-Stage {
    param([string]$Name, [string]$Hint)
    $script:stage = $Name
    $script:recovery = $Hint
    Write-Host "[$project] $Name"
}

function Wait-Until {
    param([scriptblock]$Ready, [string]$Failure)
    $timer = [Diagnostics.Stopwatch]::StartNew()
    do {
        if (& $Ready) { return }
        Start-Sleep -Seconds 2
    } while ($timer.Elapsed.TotalSeconds -lt 90)
    throw $Failure
}

Push-Location -LiteralPath $PSScriptRoot
try {
    $gitDir = Invoke-Checked git @('rev-parse', '--absolute-git-dir') -Capture
    $commit = Invoke-Checked git @('rev-parse', 'HEAD') -Capture
    $log = Join-Path $gitDir 'onharu-deploy.jsonl'
    $lock = [IO.File]::Open((Join-Path $gitDir 'onharu-deploy.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
    if ($Action -eq 'stop' -and $Target -ne 'dev') { throw '종료 명령은 개발 환경에서만 실행할 수 있습니다.' }
    if ((Invoke-Checked git @('branch', '--show-current') -Capture) -ne 'main') { throw 'main 브랜치로 전환한 뒤 실행하세요.' }
    if ($Action -eq 'update' -and (Invoke-Checked git @('status', '--porcelain') -Capture)) { throw '배포 전에 작업 디렉터리의 변경을 정리하세요.' }
    if (-not (Test-Path -LiteralPath ".env.$Target" -PathType Leaf)) { throw ".env.$Target 파일이 없습니다." }
    foreach ($name in @('WEB_PORT', 'DATABASE_URL', 'POSTGRES_PASSWORD', 'DEMO_MODE', 'AUTH_URL', 'AUTH_SECRET', 'RESTART_POLICY')) {
        if (Test-Path "Env:$name") { throw "환경 파일이 우선하도록 프로세스 변수 $name 을 해제하세요." }
    }

    if ($Action -eq 'status') {
        Begin-Stage '서비스 상태 확인' 'Docker Desktop과 환경 파일을 확인하세요.'
        Compose @('--profile','voice','ps','--all')
        $result = 'success'
        return
    }
    if ($Action -eq 'stop') {
        Begin-Stage '개발 서비스 종료' 'Docker Desktop과 개발 프로젝트 상태를 확인하세요.'
        Compose @('--profile','voice','stop')
        $result = 'success'
        Write-Host '개발 서비스를 종료했습니다.'
        return
    }

    $previousCommit = $commit
    Begin-Stage 'main 업데이트' '원격 저장소 접근 권한과 main 브랜치 상태를 확인하세요.'
    Invoke-Checked git @('fetch', 'origin', 'main')
    Invoke-Checked git @('merge-base', '--is-ancestor', 'HEAD', 'FETCH_HEAD')
    Invoke-Checked git @('pull', '--ff-only', 'origin', 'main')
    $commit = Invoke-Checked git @('rev-parse', 'HEAD') -Capture
    Write-Host "현재 커밋: $previousCommit / 최신 커밋: $commit"
    if ($commit -ne (Invoke-Checked git @('rev-parse', 'FETCH_HEAD') -Capture)) { throw '로컬 main 커밋이 원격과 일치하지 않습니다.' }

    Begin-Stage '배포 환경 검증' '대상 환경 파일과 기존 DB 컨테이너 및 볼륨을 확인하세요.'
    $config = ConvertFrom-Json -InputObject ((Compose @('config', '--format', 'json') -Capture) -join "`n")
    $dbUrl = $null
    $web = $config.services.web
    $ports = @($web.ports)
    if ($config.name -ne $project -or $ports.Count -ne 1 -or $ports[0].published -ne "$port" -or
        $ports[0].target -ne 3000 -or $ports[0].host_ip -ne '127.0.0.1' -or
        $config.volumes.'assistant-db'.name -ne $volume -or $web.environment.DEMO_MODE -ne 'false' -or
        -not [Uri]::TryCreate($web.environment.DATABASE_URL, [UriKind]::Absolute, [ref]$dbUrl) -or
        ($dbUrl.Scheme -notin @('postgresql','postgres')) -or $dbUrl.Host -ne 'db' -or
        ($dbUrl.Port -notin @(-1,5432)) -or $dbUrl.AbsolutePath -ne '/assistant' -or $dbUrl.Query -or $dbUrl.Fragment) {
        throw '포트, DB 주소 또는 볼륨이 선택한 배포 환경과 일치하지 않습니다.'
    }
    $db = @(Compose @('ps', '--all', '--quiet', 'db') -Capture)
    if ($db.Count -ne 1) { throw '대상 프로젝트에 기존 DB 컨테이너가 한 개 있어야 합니다.' }
    Invoke-Checked docker @('volume', 'inspect', '--format', '{{.Name}}', $volume) | Out-Null
    $mounted = Invoke-Checked docker @('inspect', '--format', '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Type}}:{{.Name}}{{end}}{{end}}', $db[0]) -Capture
    if ($mounted -ne "volume:$volume") { throw '기존 DB 컨테이너의 볼륨이 대상 환경과 일치하지 않습니다.' }
    $url = $web.environment.AUTH_URL
    $voice = $web.environment.STT_ENABLED -eq 'true'
    $config = $null
    $web = $null
    $dbUrl = $null

    function Source-Key([string[]]$Paths) {
        $content = (Invoke-Checked git (@('ls-tree','-r','HEAD','--') + $Paths) -Capture) -join "`n"
        $sha = [Security.Cryptography.SHA256]::Create()
        try { return [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($content))) }
        finally { $sha.Dispose() }
    }
    $statePath = Join-Path $gitDir "onharu-$Target-deployed.json"
    $state = if (Test-Path -LiteralPath $statePath) { Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json }
    $webKey = Source-Key @('Dockerfile','.dockerignore','src','scripts/db.mjs','database/migrations','public','package.json','package-lock.json','next.config.ts','tsconfig.json','postcss.config.mjs','components.json')
    $migrationKey = Source-Key @('database/migrations','scripts/db.mjs')
    $voiceKey = Source-Key @('services/stt')
    $webImage = @(Compose @('images','--quiet','web') -Capture)
    $buildWeb = $state.web -ne $webKey -or -not $webImage
    $buildVoice = $voice -and ($state.voice -ne $voiceKey -or -not @(Compose @('--profile','voice','images','--quiet','stt') -Capture))
    $migrate = $state.migrations -ne $migrationKey


    if ($Target -eq 'prod') {
        Begin-Stage '운영 배포 확인' '운영에 반영할 준비가 되면 대화형 터미널에서 다시 실행하세요.'
        if ((Read-Host "$project 운영 환경에 $commit 배포를 진행할까요? [y/N]") -ne 'y') {
            $result = 'cancelled'
            Write-Host '운영 배포를 취소했습니다.'
            return
        }
    }

    Begin-Stage '서비스 이미지 빌드' 'Docker 빌드 오류를 확인하세요. 기존 서비스는 실행 상태를 유지합니다.'
    if ($buildWeb) { Compose @('build','web') } else { Write-Host 'WEB 소스 변경이 없어 빌드를 생략합니다.' }
    if ($buildVoice) { Compose @('--profile','voice','build','stt') }
    elseif ($voice) { Write-Host 'STT 소스 변경이 없어 빌드를 생략합니다.' }

    Begin-Stage '기존 DB 기동 및 상태 확인' 'DB 로그와 기존 볼륨 연결을 확인하세요.'
    Compose @('start','db')
    Wait-Until {
        (Invoke-Checked docker @('inspect','--format','{{.State.Health.Status}}',$db[0]) -Capture) -eq 'healthy'
    } 'DB 상태 확인 시간이 초과되었습니다.'

    if ($Target -eq 'prod') {
        Begin-Stage '운영 DB 백업' '백업 명령의 종료 코드와 출력 폴더, DB 상태를 확인하세요. WEB은 중지되지 않았습니다.'
        if (-not $BackupScript -or -not (Test-Path -LiteralPath $BackupScript -PathType Leaf) -or
            -not $BackupDirectory -or -not (Test-Path -LiteralPath $BackupDirectory -PathType Container)) {
            throw '기존 백업 스크립트와 출력 폴더를 지정하세요.'
        }
        $backupShell = if ($PSVersionTable.PSEdition -eq 'Desktop') { 'powershell.exe' } else { 'pwsh' }
        $backupPath = (Resolve-Path -LiteralPath $BackupScript).Path
        $before = @((Get-ChildItem -LiteralPath $BackupDirectory -Filter $BackupPattern -File).FullName)
        Invoke-Checked $backupShell @('-NoProfile', '-NonInteractive', '-File', $backupPath)
        $newBackup = Get-ChildItem -LiteralPath $BackupDirectory -Filter $BackupPattern -File |
            Where-Object { $_.Length -gt 0 -and $_.FullName -notin $before } | Select-Object -First 1
        if (-not $newBackup) { throw '새로 생성된 비어 있지 않은 백업 파일을 찾을 수 없습니다.' }
    }

    if ($migrate) {
        Begin-Stage 'DB 마이그레이션' '마이그레이션 로그를 확인하세요. WEB은 중지된 상태로 유지됩니다.'
        Compose @('stop','web')
        Compose @('run','--rm','--no-deps','web','node','scripts/db.mjs','migrate')
    } else { Write-Host '마이그레이션 파일 변경이 없어 실행을 생략합니다.' }

    if ($voice) {
        Begin-Stage 'STT 실행 및 상태 확인' 'Compose STT 로그와 모델 볼륨을 확인하세요.'
        Compose @('--profile','voice','up','-d','--wait','--wait-timeout','150','--no-deps','--no-build','stt')
    } elseif ($state.voice) {
        Compose @('--profile','voice','stop','stt')
    }

    Begin-Stage 'WEB 실행 및 상태 확인' 'Compose WEB 로그와 로그인 주소를 확인하세요.'
    Compose @('up','-d','--no-deps','--no-build','web')
    Wait-Until {
        try {
            $response = Invoke-WebRequest -Uri "http://127.0.0.1:$port/login" -UseBasicParsing -TimeoutSec 5 -MaximumRedirection 0
            return $response.StatusCode -eq 200
        } catch { return $false }
    } 'WEB 로그인 상태 확인 시간이 초과되었습니다.'
    [ordered]@{ web = $webKey; migrations = $migrationKey; voice = $(if ($voice) { $voiceKey } else { $null }); commit = $commit } |
        ConvertTo-Json -Compress | Set-Content -LiteralPath "$statePath.tmp" -Encoding UTF8
    Move-Item -LiteralPath "$statePath.tmp" -Destination $statePath -Force
    $result = 'success'
    Write-Host "[$project] 배포 완료: $commit"
    Write-Host "접속 주소: $url (로컬 확인: http://127.0.0.1:$port/login)"
} catch {
    [Console]::Error.WriteLine("[$project] 실패 단계: '$stage': $($_.Exception.Message)")
    [Console]::Error.WriteLine("확인 방법: $recovery")
    [Console]::Error.WriteLine("서비스 로그: docker compose --env-file .env.$Target -p $project --profile database --profile voice logs --tail 100")
    $exitCode = 1
} finally {
    Write-Host ("[$project] 소요 시간: {0:N1}초" -f $elapsed.Elapsed.TotalSeconds)
    if ($lock) {
        try {
            [ordered]@{
                started = $started; ended = (Get-Date).ToString('o'); target = $Target
                commit = $commit; result = $result; stage = $stage; action = $Action; seconds = [math]::Round($elapsed.Elapsed.TotalSeconds, 1)
            } | ConvertTo-Json -Compress | Add-Content -LiteralPath $log -Encoding UTF8
            Write-Host "배포 로그: $log"
        } catch {
            [Console]::Error.WriteLine('배포 로그를 저장하지 못했습니다.')
            $exitCode = 1
        } finally { $lock.Dispose() }
    }
    Pop-Location
}
exit $exitCode
