#Requires -Version 5.1
# ---------------------------------------------------------------------------
# LX-X Music - one-click "build + install + launch" for the RELEASE build.
# Standalone APK (JS bundled inside) -> no Metro required.
# Keeps ALL caches / temp files off the C: drive (redirected to D:\DevEnv).
# ---------------------------------------------------------------------------
$ErrorActionPreference = 'Stop'

# ---- Redirect every cache / temp location off the C: drive ----
$env:TEMP             = 'D:\DevEnv\temp'
$env:TMP              = 'D:\DevEnv\temp'
$env:GRADLE_USER_HOME = 'D:\DevEnv\gradle'
$env:ANDROID_HOME     = 'D:\DevEnv\android-sdk'
$env:ANDROID_SDK_ROOT = 'D:\DevEnv\android-sdk'

$ProjectRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$AndroidDir  = Join-Path $ProjectRoot 'android'
$Adb         = Join-Path $env:ANDROID_HOME 'platform-tools\adb.exe'
$AppId       = 'com.lxwalnut.music.mobile'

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

# ---- 2. Build the release APK (bundles JS + assets, Proguard on) ----
Info 'Building release APK (assembleRelease)... this can take a while.'
Push-Location $AndroidDir
try {
    & .\gradlew.bat assembleRelease
    if ($LASTEXITCODE -ne 0) { Fail 'Gradle assembleRelease failed. See the log above.' }
} finally {
    Pop-Location
}

# ---- 3. Locate the universal APK ----
$outDir = Join-Path $AndroidDir 'app\build\outputs\apk\release'
$apk = Get-ChildItem -Path $outDir -Filter '*-universal.apk' -ErrorAction SilentlyContinue |
       Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $apk) {
    $apk = Get-ChildItem -Path $outDir -Filter '*.apk' -ErrorAction SilentlyContinue |
           Sort-Object LastWriteTime -Descending | Select-Object -First 1
}
if (-not $apk) { Fail "No release APK found in $outDir" }
Info "APK: $($apk.Name)"

# ---- 4. Install + launch ----
Info 'Installing APK on the device...'
& $Adb install -r $apk.FullName
if ($LASTEXITCODE -ne 0) { Fail 'adb install failed. See the log above.' }

Info 'Launching the app on the device...'
& $Adb shell monkey -p $AppId -c android.intent.category.LAUNCHER 1 | Out-Null

Ok 'Done - the app should be opening on your phone.'
