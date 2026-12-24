param(
  [string]$Tag = 'v0.1.0',
  [string]$Repo = 'spectereye/vitepress-kit',
  [string[]]$Sites = @('blog', 'calc', 'tool', 'alfa')
)

$ErrorActionPreference = 'Stop'
$wwwRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$targetSpec = "github:$Repo#$Tag"

foreach ($site in $Sites) {
  $siteDir = Join-Path $wwwRoot $site
  $pkgPath = Join-Path $siteDir 'package.json'
  if (-not (Test-Path $pkgPath)) {
    throw "Missing package.json: $pkgPath"
  }
  Write-Host "=== Updating $site to $targetSpec ==="
  $content = Get-Content -Raw -Encoding UTF8 $pkgPath
  $updated = $content -replace '"vitepress-kit":\s*"(?:file:[^"]+|github:[^"]+)"', "`"vitepress-kit`": `"$targetSpec`""
  if ($updated -eq $content) {
    throw "Could not find vitepress-kit dependency in $pkgPath"
  }
  [System.IO.File]::WriteAllText($pkgPath, $updated, [System.Text.UTF8Encoding]::new($false))

  Push-Location $siteDir
  try {
    yarn install
    if ($LASTEXITCODE -ne 0) { throw "yarn install failed in $site" }
    yarn test
    if ($LASTEXITCODE -ne 0) { throw "yarn test failed in $site" }
    yarn docs:build
    if ($LASTEXITCODE -ne 0) { throw "yarn docs:build failed in $site" }
    git status -sb
  } finally {
    Pop-Location
  }
}

Write-Host "Done. Review git diff/status in each site repo and commit/push when ready."
