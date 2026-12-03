# K-Royal Tour GitHub Pages 자동 배포 스크립트 (git.exe 불필요, gh CLI 또는 GITHUB_TOKEN 사용)
param(
  [string]$CommitMessage = "Auto deploy K-Royal Tour updates"
)

$ErrorActionPreference = "Stop"
$owner = "wisekks-arch"
$repo = "k-royal-tour"
$branch = "main"
$rootDir = $PSScriptRoot

# 1. 인증 확인 (gh CLI 로그인 또는 환경변수 GITHUB_TOKEN)
$token = $env:GITHUB_TOKEN
if (-not $token) { $token = $env:GH_TOKEN }

$useGh = $false
if (-not $token) {
  $null = gh auth status 2>$null
  if ($LASTEXITCODE -ne 0) {
    Write-Host "GitHub CLI 로그인이 필요합니다. 브라우저 로그인 창을 엽니다..." -ForegroundColor Yellow
    gh auth login -p https -w
  }
  $token = (gh auth token).Trim()
  $useGh = $true
}

if (-not $token) {
  throw "GitHub 인증 토큰을 가져올 수 없습니다. 'gh auth login'을 실행하거나 GITHUB_TOKEN을 설정해 주세요."
}

$headers = @{
  Authorization = "Bearer $token"
  Accept        = "application/vnd.github+json"
  "User-Agent"  = "K-Royal-Tour-Deploy"
}

$targetFiles = @(
  "index.html",
  "admin.html",
  "m-expense.html",
  "assets/data.js",
  "assets/images/hanok_wood_changho.jpg"
)

foreach ($relPath in $targetFiles) {
  $fullPath = Join-Path $rootDir ($relPath -replace "/", "\")
  if (-not (Test-Path $fullPath)) {
    Write-Host "건너뜀 (파일 없음): $relPath" -ForegroundColor DarkGray
    continue
  }

  $bytes = [System.IO.File]::ReadAllBytes($fullPath)
  $b64 = [Convert]::ToBase64String($bytes)
  $apiUrl = "https://api.github.com/repos/$owner/$repo/contents/$relPath"

  $sha = $null
  try {
    $existing = Invoke-RestMethod -Uri "$apiUrl`?ref=$branch" -Headers $headers -Method Get
    $sha = $existing.sha
    if ($existing.content) {
      $remoteClean = ($existing.content -replace "\s+", "")
      if ($remoteClean -eq $b64) {
        Write-Host "변경 없음 (스킵): $relPath" -ForegroundColor Gray
        continue
      }
    }
  } catch {
    # 신규 파일인 경우 sha 없음
  }

  $bodyObj = @{
    message = "$CommitMessage ($relPath)"
    content = $b64
    branch  = $branch
  }
  if ($sha) { $bodyObj.sha = $sha }

  $bodyJson = $bodyObj | ConvertTo-Json -Depth 4
  $null = Invoke-RestMethod -Uri $apiUrl -Headers $headers -Method Put -Body $bodyJson -ContentType "application/json; charset=utf-8"
  Write-Host "업로드 완료: $relPath" -ForegroundColor Green
}

Write-Host "`nGitHub Pages 실서버 반영 완료! (1~2분 내 https://$owner.github.io/$repo/ 에 반영됩니다)" -ForegroundColor Cyan
