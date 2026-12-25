# Brinfolio — installe la base centrale partagée par vos navigateurs.
#
#   powershell -ExecutionPolicy Bypass -File host\install.ps1 -ExtensionId <identifiant>
#
# L'identifiant s'affiche dans la page « Archives » de l'extension. Une extension chargée
# « non empaquetée » peut avoir un identifiant différent dans chaque navigateur : relancez
# le script avec chacun (ou passez-les tous : -ExtensionId id1,id2). Les identifiants déjà
# autorisés sont conservés.
param(
  [Parameter(Mandatory = $true)][string[]]$ExtensionId,
  [string]$Root = (Join-Path ([Environment]::GetFolderPath("MyDocuments")) "Conversation Archivist")
)
$ErrorActionPreference = "Stop"
$name = "com.conversation_archivist.host"
$utf8 = New-Object System.Text.UTF8Encoding $false

$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { throw "Node.js est introuvable. Installez-le depuis https://nodejs.org puis relancez ce script." }
foreach ($id in $ExtensionId) {
  if ($id -notmatch '^[a-p]{32}$') { throw "Identifiant d'extension invalide : $id (32 lettres de a à p)." }
}

$dir = Join-Path $env:LOCALAPPDATA "ConversationArchivist\host"
New-Item -ItemType Directory -Force -Path $dir | Out-Null
Copy-Item (Join-Path $PSScriptRoot "archivist-host.mjs") $dir -Force
Copy-Item (Join-Path $PSScriptRoot "agent-runner.mjs") $dir -Force
# Le serveur MCP (kit d'outils pour Claude Code ou un autre agent) et ses contrôles déterministes.
Copy-Item (Join-Path $PSScriptRoot "brinfolio-mcp.mjs") $dir -Force
Copy-Item (Join-Path $PSScriptRoot "mcp-checks.mjs") $dir -Force
# Le dossier choisi depuis l'extension est conservé, sauf -Root explicite.
$configPath = Join-Path $dir "config.json"
if (-not $PSBoundParameters.ContainsKey("Root") -and (Test-Path $configPath)) {
  $previous = (Get-Content $configPath -Raw -Encoding UTF8 | ConvertFrom-Json).root
  if ($previous) { $Root = $previous }
}
New-Item -ItemType Directory -Force -Path $Root | Out-Null
$documents = [Environment]::GetFolderPath("MyDocuments")
[IO.File]::WriteAllText($configPath, (@{ root = $Root; documents = $documents } | ConvertTo-Json), $utf8)
$launcher = Join-Path $dir "archivist-host.bat"
[IO.File]::WriteAllText($launcher, "@echo off`r`n`"$node`" `"%~dp0archivist-host.mjs`" %*`r`n", $utf8)

$manifestPath = Join-Path $dir "$name.json"
$origins = @()
if (Test-Path $manifestPath) { $origins = @((Get-Content $manifestPath -Raw | ConvertFrom-Json).allowed_origins) }
$origins = @(@($origins) + @($ExtensionId | ForEach-Object { "chrome-extension://$_/" }) | Where-Object { $_ } | Select-Object -Unique)
$manifest = [ordered]@{
  name = $name
  description = "Brinfolio : base centrale des archives"
  path = $launcher
  type = "stdio"
  allowed_origins = $origins
}
[IO.File]::WriteAllText($manifestPath, ($manifest | ConvertTo-Json), $utf8)

$browsers = [ordered]@{
  "Chrome" = "Software\Google\Chrome"
  "Chromium" = "Software\Chromium"
  "Edge" = "Software\Microsoft\Edge"
  "Brave" = "Software\BraveSoftware\Brave-Browser"
  "Vivaldi" = "Software\Vivaldi"
}
foreach ($browser in $browsers.Keys) {
  $key = "HKCU:\$($browsers[$browser])\NativeMessagingHosts\$name"
  New-Item -Path $key -Force | Out-Null
  Set-Item -Path $key -Value $manifestPath
}

Write-Host "Base centrale installée."
Write-Host "  Dossier des archives : $Root"
Write-Host "  Extensions autorisées : $($origins -join ', ')"
Write-Host "Rechargez la page « Archives » de l'extension dans chaque navigateur."
$mcp = Join-Path $dir "brinfolio-mcp.mjs"
Write-Host ""
Write-Host "Serveur MCP Brinfolio (contexte, sources et propositions contrôlées ; ajoutez --read-only pour la lecture seule) :"
Write-Host "  claude mcp add --scope user brinfolio -- `"$node`" `"$mcp`""
Write-Host "Pour un autre client MCP : commande `"$node`", argument `"$mcp`"."
