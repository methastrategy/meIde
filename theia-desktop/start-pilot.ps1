param(
  [switch]$OpenAI,
  [switch]$RememberKey
)

$ErrorActionPreference = 'Stop'
if ($RememberKey -and -not $OpenAI) {
  throw 'Use -RememberKey with -OpenAI to save a key for future opt-in sessions.'
}

$previousKey = [Environment]::GetEnvironmentVariable('OPENAI_API_KEY', 'Process')
$previousOllama = [Environment]::GetEnvironmentVariable('OLLAMA_HOST', 'Process')

try {
  Remove-Item Env:OPENAI_API_KEY -ErrorAction SilentlyContinue
  $env:OLLAMA_HOST = 'http://127.0.0.1:11434'
  if ($OpenAI) {
    Write-Host 'OpenAI can receive your prompts and any editor context or files you include.'
    Write-Host 'OpenAI account charges may apply. Ollama remains the default model.'
    if ((Read-Host 'Type OPENAI to allow an OpenAI key in this session') -cne 'OPENAI') {
      exit 0
    }
    $vaultDirectory = Join-Path $env:LOCALAPPDATA 'meIDE-pilot'
    $credentialPath = Join-Path $vaultDirectory 'openai-key.dpapi'
    if (-not $RememberKey -and (Test-Path -LiteralPath $credentialPath)) {
      $secret = Get-Content -LiteralPath $credentialPath -Raw | ConvertTo-SecureString
    } else {
      $secret = Read-Host 'Enter your OpenAI API key' -AsSecureString
      if ($secret.Length -eq 0) { throw 'No API key was provided.' }
      if ($RememberKey) {
        New-Item -ItemType Directory -Path $vaultDirectory -Force | Out-Null
        $secret | ConvertFrom-SecureString | Set-Content -LiteralPath $credentialPath -Encoding ascii -NoNewline
      }
    }
    $env:OPENAI_API_KEY = [System.Net.NetworkCredential]::new('', $secret).Password
  } else {
    try {
      $status = Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/tags' -TimeoutSec 3
      if ('qwen2.5-coder:0.5b' -notin @($status.models.name)) {
        Write-Host 'To enable local chat, run ollama pull qwen2.5-coder:0.5b.'
      }
    } catch {
      Write-Host 'Ollama is unavailable. You can use the editor and start Ollama later.'
    }
  }

  & (Join-Path $PSScriptRoot 'node_modules/.bin/theia.cmd') start '--plugins=local-dir:builtin-plugins,local-dir:plugins'
  exit $LASTEXITCODE
} finally {
  [Environment]::SetEnvironmentVariable('OPENAI_API_KEY', $previousKey, 'Process')
  [Environment]::SetEnvironmentVariable('OLLAMA_HOST', $previousOllama, 'Process')
}
