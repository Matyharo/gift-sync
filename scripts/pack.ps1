$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$manifest = Get-Content (Join-Path $root 'manifest.json') -Raw | ConvertFrom-Json
$version = $manifest.version

$distDir = Join-Path $root 'dist'
if (!(Test-Path $distDir)) {
  New-Item -ItemType Directory -Path $distDir | Out-Null
}

$outZip = Join-Path $distDir "gift-sync-$version.zip"
if (Test-Path $outZip) {
  Remove-Item $outZip -Force
}

$files = @(
  'manifest.json',
  'popup.html',
  'popup.js',
  'core.js',
  'page.js',
  'style.css',
  'icon16.png',
  'icon32.png',
  'icon48.png',
  'icon128.png'
)

$paths = $files | ForEach-Object {
  $p = Join-Path $root $_
  if (!(Test-Path $p)) { throw "Missing required extension file: $_" }
  $p
}

Compress-Archive -Path $paths -DestinationPath $outZip -CompressionLevel Optimal
Write-Host "Created clean Chrome Web Store package: $outZip"
