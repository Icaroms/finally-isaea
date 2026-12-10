[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('new', 'list', 'remove', 'prune')]
    [string]$Action,

    [Parameter(Mandatory = $false)]
    [string]$Name,

    [Parameter(Mandatory = $false)]
    [string]$BaseBranch = 'main'
)

$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
$parentDir = Split-Path -Parent $repoRoot
$worktreesBase = Join-Path $parentDir 'finally-isaea-worktrees'

function Assert-GitRepo {
    if (-not (Test-Path (Join-Path $repoRoot '.git'))) {
        throw "Diretorio '$repoRoot' nao e um repositorio Git inicializado."
    }
}

Assert-GitRepo

switch ($Action) {
    'list' {
        git -C $repoRoot worktree list
        exit $LASTEXITCODE
    }
    'prune' {
        git -C $repoRoot worktree prune -v
        exit $LASTEXITCODE
    }
    'new' {
        if ([string]::IsNullOrWhiteSpace($Name)) {
            throw "Informe -Name para criar um novo worktree."
        }
        if ($Name -notmatch '^[a-zA-Z0-9._-]+$') {
            throw "Nome invalido '$Name'. Use apenas letras, numeros, '.', '_' ou '-'."
        }

        if (-not (Test-Path $worktreesBase)) {
            New-Item -ItemType Directory -Path $worktreesBase -Force | Out-Null
        }

        $targetPath = Join-Path $worktreesBase $Name
        $branchName = "sessao/$Name"

        if (Test-Path $targetPath) {
            throw "O worktree '$targetPath' ja existe."
        }

        $existingBranch = git -C $repoRoot branch --list $branchName
        if ($existingBranch) {
            git -C $repoRoot worktree add $targetPath $branchName
        } else {
            git -C $repoRoot worktree add -b $branchName $targetPath $BaseBranch
        }

        if ($LASTEXITCODE -ne 0) {
            throw "Falha ao criar worktree '$targetPath'."
        }

        Write-Host "Worktree criado com sucesso:"
        Write-Host "  Caminho: $targetPath"
        Write-Host "  Branch : $branchName"
        exit 0
    }
    'remove' {
        if ([string]::IsNullOrWhiteSpace($Name)) {
            throw "Informe -Name para remover o worktree."
        }

        $targetPath = Join-Path $worktreesBase $Name
        $branchName = "sessao/$Name"

        if (-not (Test-Path $targetPath)) {
            throw "Worktree '$targetPath' nao encontrado."
        }

        git -C $repoRoot worktree remove $targetPath
        if ($LASTEXITCODE -ne 0) {
            throw "Falha ao remover worktree '$targetPath'. Verifique se ha alteracoes nao commitadas."
        }

        Write-Host "Worktree removido: $targetPath"
        Write-Host "Se a branch ja foi mergeada, voce pode remove-la com: git -C `"$repoRoot`" branch -d $branchName"
        exit 0
    }
}
