[CmdletBinding()]
param(
    [Parameter(Mandatory = $false)]
    [string]$AdminToken,

    [Parameter(Mandatory = $false)]
    [string]$ApiBaseUrl = "http://localhost:8000"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Get-PlainTextFromSecureString {
    param(
        [Parameter(Mandatory = $true)]
        [Security.SecureString]$Secure
    )
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Secure)
    try {
        return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
    }
    finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }
}

if (-not $AdminToken) {
    $AdminToken = $env:ADMIN_TOKEN
}

if (-not $AdminToken) {
    $secureToken = Read-Host "Informe o ADMIN_TOKEN (nao sera exibido)" -AsSecureString
    $AdminToken = Get-PlainTextFromSecureString -Secure $secureToken
}

if (-not $AdminToken) {
    throw "ADMIN_TOKEN nao informado. Use -AdminToken ou variavel de ambiente ADMIN_TOKEN."
}

$headers = @{
    "X-Admin-Token" = $AdminToken
}

$dryRunUri = "$ApiBaseUrl/admin/silver/deduplicar?ano=2025&modulo=despesa_secretaria&dry_run=true"
$executeUri = "$ApiBaseUrl/admin/silver/deduplicar?ano=2025&modulo=despesa_secretaria&dry_run=false&regerar_gold=true&regerar_reconciliacao=true"
$goldUri = "$ApiBaseUrl/analytics/gold/financeiro?ano=2025"

Write-Host ""
Write-Host "==> 1) Dry-run de deduplicacao Silver (2025 / despesa_secretaria)..." -ForegroundColor Cyan
$dryRunResult = Invoke-RestMethod -Method Post -Uri $dryRunUri -Headers $headers
$dryRunResult | ConvertTo-Json -Depth 8

Write-Host ""
$confirm = Read-Host "Confirmar execucao real (dry_run=false)? Digite SIM para continuar"
if ($confirm -ne "SIM") {
    Write-Host "Execucao real cancelada. Nenhuma alteracao foi aplicada na Silver." -ForegroundColor Yellow
    exit 0
}

Write-Host ""
Write-Host "==> 2) Executando deduplicacao real + regeracao Gold/Reconciliacao..." -ForegroundColor Cyan
$execResult = Invoke-RestMethod -Method Post -Uri $executeUri -Headers $headers
$execResult | ConvertTo-Json -Depth 10

Write-Host ""
Write-Host "==> 3) Consultando resultado financeiro Gold (2025)..." -ForegroundColor Cyan
$goldResult = Invoke-RestMethod -Method Get -Uri $goldUri

$despesas = $goldResult.despesas
[pscustomobject]@{
    valor_pago_coletado            = $despesas.valor_pago_coletado
    total_pago                     = $despesas.total_pago
    totais_consolidados            = $despesas.totais_consolidados
    status_reconciliacao           = $despesas.status_reconciliacao
    comparacao_oficial_habilitada  = $goldResult.comparacao_oficial_habilitada
} | Format-List

Write-Host ""
Write-Host "Concluido. RAW/Bronze nao foi apagado; apenas a camada Silver foi deduplicada." -ForegroundColor Green
