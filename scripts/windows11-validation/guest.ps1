$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$share = '\\host.lan\Data'
$job = Join-Path $env:LOCALAPPDATA 'meIDE-validation'
New-Item -ItemType Directory -Force -Path $job | Out-Null
$log = Join-Path $job 'test.log'
$fixture = Join-Path $job ('Project ' + [char]0x0E44 + [char]0x0E17 + [char]0x0E22)
$final = 'FAIL'
function Run-Native {
  param([string]$Executable, [string[]]$Arguments)
  & $Executable @Arguments
  if ($LASTEXITCODE -ne 0) { throw "$Executable exited $LASTEXITCODE" }
}
function Fetch([string]$Url, [string]$File) {
  Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $File
}
Start-Transcript -Path $log
try {
  Set-Location $job
  $os = Get-CimInstance Win32_OperatingSystem
  $version = $os | Select-Object Caption, BuildNumber, OSArchitecture | ConvertTo-Json
  Write-Host $version
  if ($os.Caption -notlike '*Windows 11*' -or $env:PROCESSOR_ARCHITECTURE -ne 'AMD64' -or $os.ProductType -ne 1) { throw 'Expected Windows 11 x64 client.' }
  $session = [Diagnostics.Process]::GetCurrentProcess().SessionId
  $desktop = $null
  for ($attempt = 0; $attempt -lt 50 -and -not $desktop; $attempt++) {
    $desktop = Get-Process explorer -ErrorAction SilentlyContinue | Where-Object SessionId -EQ $session | Select-Object -First 1
    if (-not $desktop) { Start-Sleep -Seconds 3 }
  }
  if (-not $desktop -or $session -eq 0) { throw "Windows Explorer did not start in interactive session $session." }
  Write-Host "Windows Explorer is running in session $session."
  $ready = $false
  for ($attempt = 0; $attempt -lt 35 -and -not $ready; $attempt++) {
    try {
      Set-Content -LiteralPath (Join-Path $share 'windows-ready.json') -Value $version -Encoding ascii -ErrorAction Stop
      $ready = $true
    } catch {
      Start-Sleep -Seconds 3
    }
  }
  if (-not $ready) { throw 'The Windows guest could not write to its shared evidence directory.' }
  $inputFolder = Join-Path $share 'input'
  $available = Join-Path $inputFolder 'ready'
  for ($attempt = 0; $attempt -lt 160 -and -not (Test-Path -LiteralPath $available); $attempt++) {
    Start-Sleep -Seconds 5
  }
  if (-not (Test-Path -LiteralPath $available)) { throw 'The host did not deliver the CI artifact.' }
  $installer = Join-Path $job 'meide-setup.exe'
  Copy-Item -LiteralPath (Join-Path $inputFolder 'meide-setup.exe') -Destination $installer
  $expected = (Get-Content (Join-Path $inputFolder 'meide-setup.exe.sha256')).Split(' ')[0]
  if ((Get-FileHash -LiteralPath $installer).Hash.ToLowerInvariant() -ne $expected) { throw 'Installer checksum mismatch.' }
  $install = Join-Path $job 'app'
  $setup = Start-Process -FilePath $installer -ArgumentList "/S /currentuser /D=$install" -Wait -PassThru -WindowStyle Hidden
  if ($setup.ExitCode -ne 0 -or -not (Test-Path "$install\meide.exe")) { throw 'The clean NSIS install failed.' }
  Run-Native "$install\bin\rg.exe" @('--version')
  $webview = Join-Path ${env:ProgramFiles(x86)} 'Microsoft\EdgeWebView\Application'
  Get-ChildItem -LiteralPath $webview -ErrorAction SilentlyContinue | Select-Object Name
  Copy-Item -LiteralPath $log -Destination (Join-Path $share 'test.log') -Force

  Fetch 'https://nodejs.org/dist/v24.13.0/node-v24.13.0-win-x64.zip' 'node.zip'
  Expand-Archive -LiteralPath 'node.zip' -DestinationPath 'tools'
  $env:Path = "$job\tools\node-v24.13.0-win-x64;$env:Path"
  Fetch 'https://www.python.org/ftp/python/3.12.10/python-3.12.10-amd64.exe' 'python.exe'
  $py = Start-Process -FilePath "$job\python.exe" -ArgumentList "/quiet InstallAllUsers=0 TargetDir=$job\python Include_test=0 PrependPath=0" -Wait -PassThru -WindowStyle Hidden
  if ($py.ExitCode -ne 0) { throw "Python installer exited $($py.ExitCode)" }
  $env:Path = "$job\python;$env:Path"
  Fetch 'https://github.com/git-for-windows/git/releases/download/v2.53.0.windows.1/MinGit-2.53.0-64-bit.zip' 'git.zip'
  Expand-Archive -LiteralPath 'git.zip' -DestinationPath 'git'
  $env:Path = "$job\git\cmd;$env:Path"
  Fetch 'https://static.rust-lang.org/rustup/dist/x86_64-pc-windows-gnu/rustup-init.exe' 'rustup-init.exe'
  $env:CARGO_HOME = "$job\cargo"
  $env:RUSTUP_HOME = "$job\rustup"
  Run-Native "$job\rustup-init.exe" @('-y','--no-modify-path','--profile','minimal','--default-host','x86_64-pc-windows-gnu','--component','rust-analyzer','--component','rust-src')
  $env:Path = "$env:CARGO_HOME\bin;$env:Path"
  $probe = Join-Path $job 'rust-link-probe'
  New-Item -ItemType Directory -Force -Path (Join-Path $probe 'src') | Out-Null
  Set-Content -LiteralPath (Join-Path $probe 'Cargo.toml') -Encoding ascii -Value @('[package]','name = "link_probe"','version = "0.1.0"','edition = "2024"')
  Set-Content -LiteralPath (Join-Path $probe 'src\main.rs') -Encoding ascii -Value 'fn main() { println!("LINK_PROBE_OK"); }'
  $manifest = Join-Path $probe 'Cargo.toml'
  & cargo.exe run --manifest-path $manifest
  if ($LASTEXITCODE -ne 0) {
    $llvmToolchain = 'stable-x86_64-pc-windows-gnullvm'
    Run-Native 'rustup.exe' @('toolchain','install',$llvmToolchain,'--profile','minimal','--component','rust-mingw','--component','rust-src')
    $env:RUSTUP_TOOLCHAIN = $llvmToolchain
    $rustRoot = & rustc --print sysroot
    $env:CARGO_TARGET_X86_64_PC_WINDOWS_GNULLVM_LINKER = Join-Path $rustRoot 'lib\rustlib\x86_64-pc-windows-gnullvm\bin\rust-lld.exe'
    & cargo.exe run --manifest-path $manifest
    if ($LASTEXITCODE -ne 0) {
      Fetch 'https://github.com/mstorsjo/llvm-mingw/releases/download/20261202/llvm-mingw-20261202-ucrt-x86_64.zip' 'llvm-mingw.zip'
      if ((Get-FileHash -LiteralPath 'llvm-mingw.zip').Hash.ToLowerInvariant() -ne '89853ceeae5863c9e69b13576d0da910b586aff5b250a3a4c2951cd71b497158') {
        throw 'The LLVM MinGW checksum does not match its published release.'
      }
      Expand-Archive -LiteralPath 'llvm-mingw.zip' -DestinationPath 'llvm-mingw'
      $clang = Get-ChildItem -LiteralPath 'llvm-mingw' -Recurse -Filter 'x86_64-w64-mingw32-clang.exe' | Select-Object -First 1
      if (-not $clang) { throw 'LLVM MinGW compiler is missing.' }
      $env:CARGO_TARGET_X86_64_PC_WINDOWS_GNULLVM_LINKER = $clang.FullName
      Run-Native 'cargo.exe' @('run','--manifest-path',$manifest)
    }
  }
  Fetch 'https://github.com/rust-lang/rust-analyzer/releases/download/2026-12-07/rust-analyzer-x86_64-pc-windows-msvc.zip' 'rust-analyzer.zip'
  if ((Get-FileHash -LiteralPath 'rust-analyzer.zip').Hash.ToLowerInvariant() -ne 'd64c934956b50792f121edc8286c1995c8d54ab127de6c061b6e5ded99a18fe5') {
    throw 'The rust-analyzer tool checksum does not match its published release.'
  }
  Expand-Archive -LiteralPath 'rust-analyzer.zip' -DestinationPath 'rust-analyzer'
  $env:Path = "$job\rust-analyzer;$env:Path"
  Run-Native 'node.exe' @('--version')
  Run-Native 'python.exe' @('--version')
  Run-Native 'cargo.exe' @('--version')
  Run-Native 'rust-analyzer.exe' @('--version')
  Run-Native 'git.exe' @('--version')
  Run-Native 'npm.cmd' @('install','--global','--prefix',"$job\npm-tools",'typescript@5.9.3','typescript-language-server@5.1.3')
  $env:Path = "$job\npm-tools;$env:Path"
  Run-Native 'python.exe' @('-m','pip','install','python-lsp-server[pyflakes]','pytest==8.4.2')
  Run-Native 'npm.cmd' @('install','--no-audit','--no-fund','playwright-core@1.60.0')
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'acceptance.mjs') -Destination $job
  Fetch 'https://github.com/gerardog/gsudo/releases/download/v2.6.1/gsudo.portable.zip' 'gsudo.zip'
  if ((Get-FileHash -LiteralPath 'gsudo.zip').Hash.ToLowerInvariant() -ne '21130bf178d7b9891207f00bff56f05b6b363ce9cec7b2d084e45fb12ee51f44') {
    throw 'The gsudo tool checksum does not match its published release.'
  }
  Expand-Archive -LiteralPath 'gsudo.zip' -DestinationPath 'gsudo'
  $gsudo = Get-ChildItem -Path 'gsudo' -Recurse -Filter gsudo.exe | Where-Object { $_.Directory.Name -eq 'x64' } | Select-Object -First 1
  if (-not $gsudo) { throw 'Could not find the x64 gsudo executable.' }
  $integrity = & $gsudo.FullName --integrity Medium whoami.exe /groups
  if ($LASTEXITCODE -ne 0 -or -not ($integrity -match 'S-1-16-8192')) { throw 'The test runner could not start at medium integrity.' }
  Write-Host 'Desktop acceptance is running at medium integrity.'
  $toolEnv = Join-Path $job 'test-environment.json'
  @{
    Path = $env:Path
    CARGO_HOME = $env:CARGO_HOME
    RUSTUP_HOME = $env:RUSTUP_HOME
    RUSTUP_TOOLCHAIN = $env:RUSTUP_TOOLCHAIN
    CARGO_TARGET_X86_64_PC_WINDOWS_GNULLVM_LINKER = $env:CARGO_TARGET_X86_64_PC_WINDOWS_GNULLVM_LINKER
  } | ConvertTo-Json | Set-Content -LiteralPath $toolEnv -Encoding ascii
  $node = (Get-Command node.exe).Source
  Run-Native $gsudo.FullName @('--integrity','Medium',$node,(Join-Path $job 'acceptance.mjs'),"$install\meide.exe",$fixture,$toolEnv)
  $final = 'PASS'
} catch {
  Write-Host ($_ | Out-String)
  Get-Process meide,msedgewebview2,explorer -ErrorAction SilentlyContinue |
    Select-Object Id,ProcessName,SessionId,MainWindowTitle | Format-Table
} finally {
  Stop-Transcript
  for ($attempt = 0; $attempt -lt 20; $attempt++) {
    try {
      Copy-Item -LiteralPath $log -Destination (Join-Path $share 'test.log') -Force -ErrorAction Stop
      Set-Content -LiteralPath (Join-Path $share 'result.txt') -Value $final -Encoding ascii -ErrorAction Stop
      break
    } catch {
      Start-Sleep -Seconds 3
    }
  }
}
