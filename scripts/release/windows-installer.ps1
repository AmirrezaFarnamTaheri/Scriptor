# Run only on a fresh disposable Windows runner, one installer per VM.
param([Parameter(Mandatory)][string]$Installer)
$ErrorActionPreference = 'Stop'
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or !$IsWindows) {
    throw 'This installation test requires a GitHub-hosted Windows runner.'
}
$msi = $Installer.EndsWith('.msi')
$start = Get-Date
$log = Join-Path $env:RUNNER_TEMP 'install.log'
$exe = if ($msi) { "$env:SystemRoot\System32\msiexec.exe" } else { $Installer }
$common = if ($msi) { "/i `"$Installer`" /norestart /L*v `"$log`"" } else { '' }
$wizard = if ($msi) { Start-Process $exe $common -PassThru } else { Start-Process $exe -PassThru }
try {
    for ($i = 0; $i -lt 60; $i++) {
        $ui = Get-Process | Where-Object { $_.MainWindowHandle -and $_.MainWindowTitle -match 'Scriptor' -and $_.StartTime -ge $start } | Select-Object -First 1
        if ($ui) { break }
        Start-Sleep 1
    }
    if (!$ui) { throw "No Scriptor setup window. Exit: $($wizard.ExitCode)" }
    Write-Host "Setup visible: $($ui.MainWindowTitle)"
} finally {
    if (!$wizard.HasExited) { $wizard.Kill($true); $wizard.WaitForExit() }
}
Start-Sleep 4
$argsForInstall = if ($msi) { "$common /qn" } else { '/S' }
$install = Start-Process $exe $argsForInstall -PassThru
if (!$install.WaitForExit(180000)) { throw 'Installation timed out' }
if ($install.ExitCode -ne 0) {
    if ($msi) { Select-String -Path $log -Pattern 'Return value 3' -Context 6,1 }
    throw "Installation failed: $($install.ExitCode)"
}
$roots = @("$env:LOCALAPPDATA\Scriptor", "$env:ProgramFiles\Scriptor")
$app = Get-ChildItem $roots -Filter '*.exe' -ErrorAction SilentlyContinue | Where-Object Name -Match '^scriptor(-desktop)?\.exe$'
if (@($app).Count -ne 1) { throw 'Expected exactly one installed Scriptor desktop executable' }
Write-Host "Installed $($app.FullName)"
$p = Start-Process $app.FullName -PassThru
try {
    for ($i = 0; $i -lt 60; $i++) {
        $p.Refresh()
        if ($p.HasExited) { throw "Desktop exited with code $($p.ExitCode)" }
        if ($p.MainWindowHandle -and $p.Responding -and $p.MainWindowTitle -match 'Scriptor') {
            if (++$stable -ge 5) { Write-Host "Responsive: $($p.MainWindowTitle)"; return }
        } else { $stable = 0 }
        Start-Sleep 1
    }
    throw 'No responsive Scriptor desktop window'
} finally {
    if (!$p.HasExited) { $p.Kill($true) }
}
