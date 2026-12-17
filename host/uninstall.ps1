# Conversation Archivist — retire la base centrale des navigateurs.
# Le dossier des archives et ses fichiers restent sur le disque.
$ErrorActionPreference = "Stop"
$name = "com.conversation_archivist.host"
foreach ($path in "Software\Google\Chrome", "Software\Chromium", "Software\Microsoft\Edge", "Software\BraveSoftware\Brave-Browser", "Software\Vivaldi") {
  Remove-Item -Path "HKCU:\$path\NativeMessagingHosts\$name" -Force -ErrorAction SilentlyContinue
}
Remove-Item -Path (Join-Path $env:LOCALAPPDATA "ConversationArchivist\host") -Recurse -Force -ErrorAction SilentlyContinue
Write-Host "Base centrale retirée. Vos archives restent dans leur dossier."
