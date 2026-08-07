@echo off
setlocal enabledelayedexpansion
REM ============================================
REM  lxmusic-lx-x 一键构建脚本
REM  分步交互式问答，非法输入自动循环重选
REM ============================================

REM 切换到项目根目录（本脚本所在目录）
cd /d "%~dp0"

echo.
echo ============================================
echo   lxmusic-lx-x 构建向导
echo ============================================

REM ---------------- 第一问：构建类型 ----------------
:q1
echo.
echo 第一问：选择打包构建类型
echo   1 = Debug 调试包
echo   2 = Release 正式包
set /p Q1=请选择（输入 1 或 2）：
set "Q1=%Q1: =%"
if "%Q1%"=="1" (
    set BUILD_TYPE=debug
    set BUILD_TASK=assembleDebug
) else if "%Q1%"=="2" (
    set BUILD_TYPE=release
    set BUILD_TASK=assembleRelease
) else (
    echo     [非法输入 ^"%Q1%^" 无效，请重新选择]
    goto q1
)

REM ---------------- 第二问：是否清空缓存 ----------------
:q2
echo.
echo 第二问：是否清空构建缓存
echo   1 = 是，执行 clean 清理缓存
echo   2 = 否，直接复用缓存编译
set /p Q2_CLEAN=请选择（1 或 2）：
set "Q2_CLEAN=%Q2_CLEAN: =%"
if "%Q2_CLEAN%"=="1" (
    set DO_CLEAN=1
) else if "%Q2_CLEAN%"=="2" (
    set DO_CLEAN=0
) else (
    echo     [非法输入]，请重新选择
    goto q2
)

REM ---------------- 第三问：是否自动安装 ----------------
:q3
echo.
echo 第三问：打包完成后是否自动安装至设备
echo   1 = 是，打包完成执行 adb 安装
echo   2 = 否，仅生成安装包，跳过安装操作
set /p Q3_INSTALL=请选择（1 或 2）：
set "Q3_INSTALL=%Q3_INSTALL: =%"
if "%Q3_INSTALL%"=="1" (
    set DO_INSTALL=1
) else if "%Q3_INSTALL%"=="2" (
    set DO_INSTALL=0
) else (
    echo     [非法输入]，请重新选择
    goto q3
)

REM ---------------- 回显确认 ----------------
echo.
echo ============================================
echo   配置确认：
echo     构建类型 : %BUILD_TYPE%  ^(%BUILD_TASK%^)
if "%DO_CLEAN%"=="1" (
    echo     清理缓存 : 是
) else (
    echo     清理缓存 : 否
)
if "%DO_INSTALL%"=="1" (
    echo     自动安装 : 是
) else (
    echo     自动安装 : 否
)
echo ============================================
echo.

REM ---------------- 执行打包 ----------------
call npm run bundle-android
if errorlevel 1 (
    echo [错误] JS bundle 打包失败，已终止
    goto :end
)

pushd android

if "%DO_CLEAN%"=="1" (
    echo [步骤] 执行 gradlew clean ...
    call gradlew.bat clean
    if errorlevel 1 echo   clean 失败
) else (
    echo [步骤] 复用缓存，跳过 clean
)

echo [步骤] 开始 %BUILD_TASK% ...
call gradlew.bat %BUILD_TASK%
set BUILD_RESULT=%errorlevel%
popd

if not "%BUILD_RESULT%"=="0" (
    echo [错误] Gradle 构建失败
    goto :end
)

REM ---------------- 自动安装 ----------------
if "%DO_INSTALL%"=="1" (
    adb devices

    for /f "delims=" %%A in ('adb shell getprop ro.product.cpu.abi') do set DEV_ABI=%%A
    if not defined DEV_ABI (
        echo [错误] 无法获取设备 ABI，跳过安装
        goto :end
    )

    set APK_NAME=lx-lxwalnut-music-mobile-v26.08.05.Beta-%DEV_ABI%.apk
    if not exist "android\app\build\outputs\apk\%BUILD_TYPE%\%APK_NAME%" (
        set APK_NAME=lx-lxwalnut-music-mobile-v26.08.05.Beta-universal.apk
    )

    echo [步骤] 安装 APK ...
    adb install -r "android\app\build\outputs\apk\%BUILD_TYPE%\%APK_NAME%"
    if errorlevel 1 (
        echo [错误] adb 安装失败（可能未连接设备）
        goto :end
    )
    echo [步骤] 已安装: %APK_NAME%
) else (
    echo [步骤] 按选择跳过安装，仅生成安装包
)

echo.
echo ============ 构建完成 ============
echo   APK 路径: android\app\build\outputs\apk\%BUILD_TYPE%\%APK_NAME%

:end
echo.
pause
endlocal
