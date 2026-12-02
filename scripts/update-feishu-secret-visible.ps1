$ErrorActionPreference = 'Stop'
$configPath = Join-Path $env:LOCALAPPDATA 'ProjectScheduleWorkbench\feishu-secrets.json'
if (-not (Test-Path -LiteralPath $configPath)) { throw 'Local Feishu configuration not found.' }

$config = Get-Content -Raw -LiteralPath $configPath | ConvertFrom-Json
$appIdSecure = ConvertTo-SecureString $config.FEISHU_APP_ID
$appIdPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($appIdSecure)
try { $appId = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($appIdPtr) }
finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($appIdPtr) }

Write-Host 'The next input is visible so you can verify paste completeness. Make sure nobody can see your screen.'
$secret = (Read-Host 'Paste the new Feishu App Secret').Trim()
if (-not $secret) { throw 'App Secret is empty.' }

$response = Invoke-RestMethod -Method Post -Uri 'https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal' -ContentType 'application/json' -Body (@{ app_id = $appId; app_secret = $secret } | ConvertTo-Json)
if ($response.code -ne 0 -or -not $response.tenant_access_token) {
  $secret = $null
  throw "Feishu rejected this App Secret: $($response.msg) (code $($response.code))"
}

$config.FEISHU_APP_SECRET = ConvertFrom-SecureString (ConvertTo-SecureString $secret -AsPlainText -Force)
$config | ConvertTo-Json | Set-Content -Encoding UTF8 -LiteralPath $configPath
$secret = $null
Write-Host 'Secret verified and saved in encrypted local storage.'
