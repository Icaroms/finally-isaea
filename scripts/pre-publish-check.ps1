[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot

if (-not (Test-Path (Join-Path $repoRoot '.git'))) {
    throw "Diretorio '$repoRoot' nao e um repositorio Git inicializado."
}

Write-Host "=== 1. Status do Repositorio ==="
git -C $repoRoot status -sb

Write-Host "`n=== 2. Worktrees Ativos ==="
git -C $repoRoot worktree list

Write-Host "`n=== 3. Verificacao de Arquivos .env Sensiveis ==="
$trackedOrStaged = git -C $repoRoot ls-files --cached --others --exclude-standard
$forbiddenEnv = $trackedOrStaged | Where-Object {
    $_ -match '(^|/)(\.env($|\.))' -and $_ -notmatch '(^|/)\.env\.example$'
}

if ($forbiddenEnv) {
    Write-Error "ERRO: Arquivo .env sensivel detectado para rastreamento/staging: $($forbiddenEnv -join ', ')"
    exit 1
}
Write-Host "OK: Nenhum arquivo .env sensivel rastreado."

Write-Host "`n=== 4. Varredura Basica de Segredos em Arquivos Rastreados/Staged ==="
$secretPatterns = @(
    @{ Name = 'Stripe live key'; Pattern = 'sk_live_[0-9a-zA-Z]{10,}' },
    @{ Name = 'JWT literal'; Pattern = 'eyJhbGciOi[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}' },
    @{ Name = 'Private Key PEM'; Pattern = '-----BEGIN [A-Z ]*PRIVATE KEY-----' },
    @{ Name = 'GitHub PAT'; Pattern = 'gh[pousr]_[A-Za-z0-9_]{20,}' },
    @{ Name = 'AWS Access Key'; Pattern = 'AKIA[0-9A-Z]{16}' },
    @{ Name = 'SUPABASE_SERVICE_ROLE_KEY preenchida'; Pattern = 'SUPABASE_SERVICE_ROLE_KEY\s*=\s*["'']?[A-Za-z0-9._-]{12,}' },
    @{ Name = 'Supabase Secret Key'; Pattern = 'sb_secret_[A-Za-z0-9._-]{12,}' },
    @{ Name = 'CLIENT_VAULT_KEY preenchida'; Pattern = 'CLIENT_VAULT_KEY\s*=\s*["'']?[0-9a-fA-F]{32,}' },
    @{ Name = 'SMTP_API_KEY preenchida'; Pattern = 'SMTP_API_KEY\s*=\s*["'']?[A-Za-z0-9._-]{12,}' },
    @{ Name = 'AI_GATEWAY_API_KEY preenchida'; Pattern = 'AI_GATEWAY_API_KEY\s*=\s*["'']?[A-Za-z0-9._-]{12,}' },
    @{ Name = 'GOOGLE_GENERATIVE_AI_API_KEY preenchida'; Pattern = 'GOOGLE_GENERATIVE_AI_API_KEY\s*=\s*["'']?[A-Za-z0-9._-]{12,}' },
    @{ Name = 'Google API Key literal'; Pattern = 'AIza[0-9A-Za-z_-]{20,}' }
)

$candidates = git -C $repoRoot ls-files
$stagedOnly = git -C $repoRoot diff --cached --name-only
$allFiles = ($candidates + $stagedOnly) | Sort-Object -Unique

$findings = @()
foreach ($relPath in $allFiles) {
    $fullPath = Join-Path $repoRoot $relPath
    if (-not (Test-Path $fullPath -PathType Leaf)) { continue }
    # Ignora o proprio script para nao acusar os padroes declarados nele
    if ($relPath -eq 'scripts/pre-publish-check.ps1') { continue }

    $lineNumber = 0
    foreach ($line in Get-Content -Path $fullPath -ErrorAction SilentlyContinue) {
        $lineNumber++
        foreach ($rule in $secretPatterns) {
            if ($line -match $rule.Pattern) {
                $findings += "${relPath}:${lineNumber} [$($rule.Name)]"
            }
        }
    }
}

if ($findings.Count -gt 0) {
    Write-Error "ERRO: Possivel segredo detectado:`n$($findings -join "`n")"
    exit 1
}
Write-Host "OK: Nenhum padrao de segredo detectado nos arquivos."

Write-Host "`n=== 5. Resumo das Alteracoes Pendentes ==="
git -C $repoRoot status --short
$hasHead = $false
$prevEap = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
git -C $repoRoot rev-parse --verify HEAD 2>&1 | Out-Null
if ($LASTEXITCODE -eq 0) { $hasHead = $true }
$ErrorActionPreference = $prevEap
if ($hasHead) {
    git -C $repoRoot diff --cached --stat
}

Write-Host "`nPre-publish check finalizado com sucesso."
exit 0
