$ErrorActionPreference = 'Stop'
$version = '15.1.0'
$archiveName = "ripgrep-$version-x86_64-pc-windows-msvc.zip"
$expected = '124510b94b6baa3380d051fdf4650eaa80a302c876d611e9dba0b2e18d87493a'
$stage = Join-Path $PSScriptRoot '../src-tauri/resources/ripgrep'
$cache = Join-Path $PSScriptRoot '../src-tauri/target/meide-resources'
New-Item -ItemType Directory -Path $cache,$stage -Force | Out-Null
$archive = Join-Path $cache $archiveName
if (-not (Test-Path -LiteralPath $archive)) {
    Invoke-WebRequest "https://github.com/BurntSushi/ripgrep/releases/download/$version/$archiveName" -OutFile $archive
}
$checksum = [Security.Cryptography.SHA256]::Create()
$stream = [IO.File]::OpenRead($archive)
try { $actual = [BitConverter]::ToString($checksum.ComputeHash($stream)).Replace('-', '').ToLowerInvariant() }
finally { $stream.Dispose(); $checksum.Dispose() }
if ($actual -ne $expected) {
    throw "ripgrep archive hash mismatch. Remove the cached $archiveName and retry."
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead($archive)
try {
    foreach ($entry in $zip.Entries) {
        if ($entry.Name -in @('rg.exe', 'LICENSE-MIT', 'UNLICENSE', 'COPYING')) {
            [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path $stage $entry.Name), $true)
        }
    }
} finally { $zip.Dispose() }
if (-not (Test-Path -LiteralPath (Join-Path $stage 'rg.exe'))) { throw 'ripgrep executable missing.' }
