$ErrorActionPreference = 'Stop'
$configPath = Join-Path $env:LOCALAPPDATA 'ProjectScheduleWorkbench\feishu-secrets.json'
if (-not (Test-Path -LiteralPath $configPath)) { throw 'Local Feishu configuration not found.' }
$config = Get-Content -Raw -LiteralPath $configPath | ConvertFrom-Json
$openId = (Read-Host 'Feishu Open ID for this app').Trim()
if ($openId -notmatch '^ou_[A-Za-z0-9]+$') { throw 'The Open ID format is not valid.' }
$config.FEISHU_OPEN_ID = ConvertFrom-SecureString (ConvertTo-SecureString $openId -AsPlainText -Force)
$config | ConvertTo-Json | Set-Content -Encoding UTF8 -LiteralPath $configPath
Write-Host 'Feishu Open ID updated locally.'
