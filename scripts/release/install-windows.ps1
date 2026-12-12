param(
  [Parameter(Mandatory=$true)][string]$Installer,
  [Parameter(Mandatory=$true)][string]$ExpectedExecutable,
  [Parameter(Mandatory=$true)][string]$TestRoot,
  [switch]$Uninstall,
  [switch]$Repair
)
$ErrorActionPreference = 'Stop'
if ($Repair -and $Uninstall) { throw 'Choose either repair or uninstall.' }
$root = [IO.Path]::GetFullPath($TestRoot)
if ($root.Split([IO.Path]::DirectorySeparatorChar) -contains '.local') { throw 'The obsolete .local output tree is disabled.' }
$allowed = if ($env:RUNNER_TEMP) { [IO.Path]::GetFullPath($env:RUNNER_TEMP) } else { [IO.Path]::GetFullPath((Join-Path (Get-Location) 'artifacts\qa')) }
if (!$root.StartsWith($allowed.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) {
  throw 'Installation test must stay inside the runner temp or this workspace artifacts\qa directory.'
}
$install = Join-Path $root 'installed'
$receipt = Join-Path $root 'installation.json'
$keys = @('HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall', 'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall')
$shortcutDirectories = @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))
function Find-SparkShortcut {
  foreach ($directory in $shortcutDirectories) {
    if ($directory -and ((Test-Path -LiteralPath (Join-Path $directory 'Project Guilty Spark.lnk')) -or (Test-Path -LiteralPath (Join-Path $directory 'Project Guilty Spark')))) {
      return $true
    }
  }
  return $false
}
function Get-TestRegistration {
  $keys | ForEach-Object {
    Get-ChildItem -LiteralPath $_ -ErrorAction SilentlyContinue | Get-ItemProperty | Where-Object {
      $_.InstallLocation -and $_.InstallLocation.Trim('"').TrimEnd('\') -eq $install.TrimEnd('\')
    }
  }
}
function Get-OwnedUninstaller {
  $uninstallers = @(Get-ChildItem -LiteralPath $install -File | Where-Object { $_.Name -like '*Uninstall*.exe' })
  if ($uninstallers.Count -ne 1) { throw 'Expected one owned NSIS uninstaller.' }
  $registration = @(Get-TestRegistration)
  if ($registration.Count -ne 1 -or $registration[0].UninstallString.Trim('"') -ne $uninstallers[0].FullName) {
    throw 'The registered uninstaller does not belong to this test.'
  }
  return $uninstallers[0]
}
function Remove-TestInstallation([string]$ReceiptName) {
  $app = Join-Path $install 'GuiltySpark.exe'
  $uninstaller = Get-OwnedUninstaller
  $process = Start-Process -FilePath $uninstaller.FullName -ArgumentList '/S' -WindowStyle Hidden -PassThru
  if (!$process.WaitForExit(120000) -or $process.ExitCode -ne 0) { throw 'Owned NSIS uninstaller failed.' }
  # The NSIS launcher may exit before its temporary uninstaller finishes.
  # Accept removal only after the owned payload and registration disappear.
  $wait = [Diagnostics.Stopwatch]::StartNew()
  do {
    $remainingRegistration = @(Get-TestRegistration)
    $removed = !(Test-Path -LiteralPath $app) -and !(Test-Path -LiteralPath $uninstaller.FullName) -and !$remainingRegistration.Count -and !(Find-SparkShortcut)
    if ($removed) { break }
    if ($wait.ElapsedMilliseconds -ge 120000) { throw 'Owned NSIS uninstall returned before payload, registration and shortcut removal completed.' }
    Start-Sleep -Milliseconds 100
  } while ($true)
  $result = @{schemaVersion=1;complete=$true;payloadRemoved=$true;registrationRemoved=$true;shortcutsRemoved=$true;removalWaitMs=$wait.ElapsedMilliseconds}
  [IO.File]::WriteAllText((Join-Path $root $ReceiptName), ($result | ConvertTo-Json), [Text.UTF8Encoding]::new($false))
}
function Read-OwnedInstallation {
  if (!(Test-Path -LiteralPath $receipt)) { throw 'No owned installation receipt.' }
  foreach ($path in @($root, $install, $receipt)) {
    if ((Get-Item -LiteralPath $path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Owned installer path is a link.' }
  }
  $saved = Get-Content -LiteralPath $receipt -Raw | ConvertFrom-Json
  $app = Join-Path $install 'GuiltySpark.exe'
  if (!$saved.complete -or (Get-FileHash -LiteralPath $app -Algorithm SHA256).Hash.ToLowerInvariant() -ne $saved.installedExecutableSha256) { throw 'Owned installed application differs.' }
  return $saved
}
function Invoke-TestInstaller([string]$Setup) {
  # NSIS requires /D to be the final, unquoted remainder, including any spaces.
  $priorSparkData = $env:GUILTY_SPARK_DATA_DIR
  try {
    $env:GUILTY_SPARK_DATA_DIR = Join-Path $root 'installer-library'
    $process = Start-Process -FilePath $Setup -ArgumentList ('/S /D=' + $install) -WindowStyle Hidden -PassThru
  } finally {
    $env:GUILTY_SPARK_DATA_DIR = $priorSparkData
  }
  if (!$process.WaitForExit(180000) -or $process.ExitCode -ne 0) { throw 'NSIS installation failed or timed out.' }
  return $process.ExitCode
}
if ($Uninstall) {
  $null = Read-OwnedInstallation
  Remove-TestInstallation 'uninstall.json'
  exit
}
if ($Repair) {
  $saved = Read-OwnedInstallation
  $null = Get-OwnedUninstaller
  $setup = (Resolve-Path -LiteralPath $Installer).Path
  if ((Get-FileHash -LiteralPath $setup -Algorithm SHA256).Hash -ne $saved.installerSha256 -or
      (Get-FileHash -LiteralPath $ExpectedExecutable -Algorithm SHA256).Hash -ne $saved.portableExecutableSha256) {
    throw 'Repair requires the same verified installer and portable payload.'
  }
  $resource = Join-Path $install 'THIRD_PARTY_NOTICES.md'
  $heldCopy = Join-Path $root 'repair-held-notices.md'
  if ((Test-Path -LiteralPath $heldCopy) -or (Test-Path -LiteralPath (Join-Path $root 'repair.json'))) {
    throw 'Use a fresh repair test installation.'
  }
  $entry = Get-Item -LiteralPath $resource
  if ($entry.PSIsContainer -or ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Expected an owned installed resource.' }
  $resourceHash = (Get-FileHash -LiteralPath $resource -Algorithm SHA256).Hash
  Move-Item -LiteralPath $resource -Destination $heldCopy
  try {
    $exitCode = Invoke-TestInstaller $setup
    $repaired = Read-OwnedInstallation
    $null = Get-OwnedUninstaller
    if ((Get-FileHash -LiteralPath $resource -Algorithm SHA256).Hash -ne $resourceHash) {
      throw 'Reinstall did not restore the expected resource.'
    }
  } finally {
    if (!(Test-Path -LiteralPath $resource)) { Move-Item -LiteralPath $heldCopy -Destination $resource }
  }
  $result = @{schemaVersion=1;complete=$true;installerExitCode=$exitCode;installerSha256=$repaired.installerSha256;installedExecutableSha256=$repaired.installedExecutableSha256;missingResourceRestored=$true}
  [IO.File]::WriteAllText((Join-Path $root 'repair.json'), ($result | ConvertTo-Json), [Text.UTF8Encoding]::new($false))
  $result | ConvertTo-Json
  exit
}
if (Test-Path -LiteralPath $root) { throw 'Use a fresh installation-test directory.' }
# Never overwrite an existing user installation or its shortcuts during acceptance.
foreach ($key in $keys) {
  $existing = @(Get-ChildItem -LiteralPath $key -ErrorAction SilentlyContinue | Get-ItemProperty | Where-Object { $_.DisplayName -match 'Guilty.*Spark' -or $_.PSChildName -match 'studio\.guiltyspark\.editor' })
  if ($existing.Count) { throw 'An existing Spark installation must be preserved. Use a clean test runner.' }
}
if (Find-SparkShortcut) {
  throw 'An existing Spark shortcut must be preserved. Use a clean test runner.'
}
$setup = (Resolve-Path -LiteralPath $Installer).Path
$expected = (Get-FileHash -LiteralPath $ExpectedExecutable -Algorithm SHA256).Hash.ToLowerInvariant()
New-Item -ItemType Directory -Path $root | Out-Null
$exitCode = Invoke-TestInstaller $setup
$python = if ($env:SPARK_RELEASE_PYTHON) { $env:SPARK_RELEASE_PYTHON } else { 'python' }
try {
  $payloadJson = & $python -B (Join-Path $PSScriptRoot 'package.py') windows-payload $ExpectedExecutable (Join-Path $install 'GuiltySpark.exe')
  if ($LASTEXITCODE -ne 0) { throw 'NSIS installed payload failed exact verification.' }
  $payload = $payloadJson | ConvertFrom-Json
  if ($payload.portableExecutableSha256 -ne $expected) { throw 'Expected application changed during installation.' }
} catch {
  Remove-TestInstallation 'rejected-install-cleanup.json'
  throw
}
$result = @{schemaVersion=1;complete=$true;installerExitCode=$exitCode;installerSha256=(Get-FileHash -LiteralPath $setup -Algorithm SHA256).Hash.ToLowerInvariant();portableExecutableSha256=$expected;installedExecutableSha256=$payload.installedExecutableSha256;bundleMarkerRewrite=$payload.bundleMarkerRewrite;rewrittenBytes=$payload.rewrittenBytes;otherPayloadBytesIdentical=$payload.otherPayloadBytesIdentical;cleanMachineTested=$false;hostedRunnerTested=($env:GITHUB_ACTIONS -eq 'true' -and [bool]$env:RUNNER_TEMP)}
[IO.File]::WriteAllText($receipt, ($result | ConvertTo-Json), [Text.UTF8Encoding]::new($false))
$result | ConvertTo-Json
