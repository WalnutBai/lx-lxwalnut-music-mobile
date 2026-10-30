#Requires -Version 5.1
# ---------------------------------------------------------------------------
# LX-X Music - one-click "build + install + launch" for the DEBUG build.
# Keeps ALL caches / temp files off the C: drive (redirected to D:\DevEnv).
# ---------------------------------------------------------------------------
$ErrorActionPreference = 'Stop'

# ---- Redirect every cache / temp location off the C: drive ----
$env:TEMP             = 'D:\DevEnv\temp'
$env:TMP              = 'D:\DevEnv\temp'
$env:GRADLE_USER_HOME = 'D:\DevEnv\gradle'
$env:ANDROID_HOME     = 'D:\DevEnv\android-sdk'
$env:ANDROID_SDK_ROOT = 'D:\DevEnv\android-sdk'

$ProjectRoot  = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$AndroidDir   = Join-Path $ProjectRoot 'android'
$Adb          = Join-Path $env:ANDROID_HOME 'platform-tools\adb.exe'
$AppId        = 'com.lxwalnut.music.mobile.dev'
$MetroPort    = 8081

Set-Location $ProjectRoot

function Info($m) { Write-Host "[LX-X] $m" -ForegroundColor Cyan }
function Ok($m)   { Write-Host "[LX-X] $m" -ForegroundColor Green }
function Fail($m) { Write-Host "[LX-X] ERROR: $m" -ForegroundColor Red; Read-Host 'Press Enter to close'; exit 1 }

# ---- 1. A connected, authorized device is required ----
Info 'Checking for a connected Android device...'
$devices = (& $Adb devices) | Select-String '\sdevice$'
if (-not $devices) {
    Fail 'No authorized device found. Plug the phone in via USB and tap "Allow USB debugging".'
}
$abi = (& $Adb shell getprop ro.product.cpu.abi).Trim()
Info "Device ABI: $abi"

# ---- 2. Make sure Metro is running ----
function Test-Metro {
    try { return (Test-NetConnection -ComputerName '127.0.0.1' -Port $MetroPort -WarningAction SilentlyContinue).TcpTestSucceeded }
    catch { return $false }
}

if (-not (Test-Metro)) {
    Info 'Starting Metro bundler in a separate window...'
    Start-Process -FilePath 'cmd.exe' -ArgumentList '/k', 'npm run start' -WorkingDirectory $ProjectRoot | Out-Null
    for ($i = 0; $i -lt 120; $i++) {
        if (Test-Metro) { break }
        Start-Sleep -Seconds 1
    }
    if (Test-Metro) { Ok 'Metro is up (port 8081).' } else { Info 'Metro not answering yet - continuing anyway.' }
} else {
    Ok 'Metro already running (port 8081).'
}

# Let the device reach Metro over USB.
& $Adb reverse "tcp:$MetroPort" "tcp:$MetroPort" | Out-Null

# ---- 3. Build + install the debug APK (only the device ABI to go fast) ----
Info "Building & installing debug APK (installDebug, $abi)..."
Push-Location $AndroidDir
try {
    & .\gradlew.bat installDebug "-PreactNativeArchitectures=$abi"
    if ($LASTEXITCODE -ne 0) { Fail 'Gradle installDebug failed. See the log above.' }
} finally {
    Pop-Location
}

# ---- 4. Launch ----
Info 'Launching the app on the device...'
& $Adb shell monkey -p $AppId -c android.intent.category.LAUNCHER 1 | Out-Null

Ok 'Done - the app should be opening on your phone.'
