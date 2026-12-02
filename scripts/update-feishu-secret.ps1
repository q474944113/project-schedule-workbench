$ErrorActionPreference = 'Stop'
$configPath = Join-Path $env:LOCALAPPDATA 'ProjectScheduleWorkbench\feishu-secrets.json'
if (-not (Test-Path -LiteralPath $configPath)) { throw 'Local Feishu configuration not found.' }
$config = Get-Content -Raw -LiteralPath $configPath | ConvertFrom-Json
$inputSecret = Read-Host 'New Feishu App Secret' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($inputSecret)
try {
  $cleanSecret = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr).Trim()
  $config.FEISHU_APP_SECRET = ConvertFrom-SecureString (ConvertTo-SecureString $cleanSecret -AsPlainText -Force)
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
}
$config | ConvertTo-Json | Set-Content -Encoding UTF8 -LiteralPath $configPath
Write-Host 'Feishu App Secret updated locally.'
