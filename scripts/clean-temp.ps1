[CmdletBinding(SupportsShouldProcess = $true)]
param()

$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot

$targetDirs = @(
    'coverage',
    'playwright-report',
    'test-results',
    '.next\cache'
)

$removedCount = 0

foreach ($relDir in $targetDirs) {
    $fullDir = Join-Path $repoRoot $relDir
    if (Test-Path $fullDir) {
        if ($PSCmdlet.ShouldProcess($fullDir, 'Remover diretorio temporario')) {
            Remove-Item -Path $fullDir -Recurse -Force
            Write-Host "Removido diretorio: $relDir"
            $removedCount++
        }
    }
}

$tempFiles = Get-ChildItem -Path $repoRoot -Recurse -Force -File -Include '*.tmp', '*.bak', '*.log' -ErrorAction SilentlyContinue |
    Where-Object {
        $_.FullName -notmatch '\\\.git\\' -and
        $_.FullName -notmatch '\\node_modules\\'
    }

foreach ($file in $tempFiles) {
    if ($PSCmdlet.ShouldProcess($file.FullName, 'Remover arquivo temporario')) {
        Remove-Item -Path $file.FullName -Force
        Write-Host "Removido arquivo: $($file.FullName.Substring($repoRoot.Length + 1))"
        $removedCount++
    }
}

if ($removedCount -eq 0) {
    Write-Host "Nenhum artefato temporario encontrado. Repositorio limpo."
} else {
    Write-Host "Limpeza concluida. Total de itens removidos: $removedCount"
}

exit 0
