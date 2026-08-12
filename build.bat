@echo off
setlocal enabledelayedexpansion
REM ============================================
REM  lxmusic-lx-x 构建脚本
REM  交互式选项，非自动循环选项
REM ============================================

REM 切换到项目目录（脚本所在目录）
cd /d "%~dp0"

echo.
echo ============================================
echo   lxmusic-lx-x 构建工具
echo ============================================

REM ---------------- 第一步：选择构建类型 ----------------
:q1
echo.
echo 第一步：选择构建类型
echo   1 = Debug 测试包
echo   2 = Release 正式版
set /p Q1=请选择 1 或 2：
set "Q1=%Q1: =%"
if "%Q1%"=="1" (
    set BUILD_TYPE=debug
    set BUILD_TASK=assembleDebug
) else if "%Q1%"=="2" (
    set BUILD_TYPE=release
    set BUILD_TASK=assembleRelease
) else (
    echo     [无效输入 "%Q1%"，请重新选择]
    goto q1
)

REM ---------------- 第二步：是否清缓存 ----------------
:q2
echo.
echo 第二步：是否清除构建缓存？
echo   1 = 是（执行 clean 后再构建）
echo   2 = 否（直接复用缓存构建）
set /p Q2_CLEAN=请选择1 或 2：
set "Q2_CLEAN=%Q2_CLEAN: =%"
if "%Q2_CLEAN%"=="1" (
    set DO_CLEAN=1
) else if "%Q2_CLEAN%"=="2" (
    set DO_CLEAN=0
) else (
    echo     [无效输入]，请重新选择
    goto q2
)

REM ---------------- 第三步：是否自动安装 ----------------
:q3
echo.
echo 第三步：构建完成后是否自动安装到设备？
echo   1 = 是（检测到设备后自动执行 adb install）
echo   2 = 否（仅输出 APK 路径，手动安装）
set /p Q3_INSTALL=请选择1 或 2：
set "Q3_INSTALL=%Q3_INSTALL: =%"
if "%Q3_INSTALL%"=="1" (
    set DO_INSTALL=1
) else if "%Q3_INSTALL%"=="2" (
    set DO_INSTALL=0
) else (
    echo     [无效输入]，请重新选择
    goto q3
)

REM ---------------- 第四步：确认 ----------------
echo.
echo ============================================
echo   构建确认：
echo     构建类型 : %BUILD_TYPE%  (%BUILD_TASK%)
if "%DO_CLEAN%"=="1" (
    echo     清除缓存 : 是
) else (
    echo     清除缓存 : 否
)
if "%DO_INSTALL%"=="1" (
    echo     自动安装 : 是
) else (
    echo     自动安装 : 否
)
echo ============================================
echo.

REM ---------------- 执行构建 ----------------
echo [步骤1] 打包 JS bundle ...
call npm run bundle-android
if errorlevel 1 (
    echo [错误] JS bundle 打包失败，终止构建
    goto :end
)

pushd android

if "%DO_CLEAN%"=="1" (
    echo [步骤2] 执行 gradlew clean ...
    call gradlew.bat clean
    if errorlevel 1 echo   [警告] clean 失败，继续构建
) else (
    echo [步骤2] 跳过 clean，直接构建
)

echo [步骤3] 开始 %BUILD_TASK% ...
call gradlew.bat %BUILD_TASK%
set BUILD_RESULT=%errorlevel%
popd

if not "%BUILD_RESULT%"=="0" (
    echo [错误] Gradle 构建失败，退出码：%BUILD_RESULT%
    goto :end
)

echo [成功] 构建完成！

REM ---------------- 自动安装 ----------------
if "%DO_INSTALL%"=="1" (
    echo.
    echo [步骤4] 检测连接设备 ...
    adb devices > "%TEMP%\adb_devices.txt" 2>&1
    
    findstr /i "device" "%TEMP%\adb_devices.txt" > nul
    if errorlevel 1 (
        echo [错误] 未检测到已连接的设备，请检查：
        echo   1. USB 线是否连接
        echo   2. 设备是否开启「开发者模式」和「USB 调试」
        echo   3. 是否在电脑上授权了此电脑
        echo.
        echo 当前 adb 状态：
        type "%TEMP%\adb_devices.txt"
        goto :end
    )
    
    echo [设备] 检测到设备，开始安装 ...
    
    REM 获取设备 ABI
    for /f "delims=" %%A in ('adb shell getprop ro.product.cpu.abi 2^>nul') do set DEV_ABI=%%A
    if not defined DEV_ABI (
        set DEV_ABI=unknown
    )
    
    REM APK 文件名（按 ABI 命名）
    set APK_NAME=lx-lxwalnut-music-mobile-v26.08.05.Beta-%DEV_ABI%.apk
    
    REM 检查 APK 是否存在
    if not exist "android\app\build\outputs\apk\%BUILD_TYPE%\%APK_NAME%" (
        REM 尝试通用包名
        set APK_NAME=lx-lxwalnut-music-mobile-v26.08.05.Beta-universal.apk
        if not exist "android\app\build\outputs\apk\%BUILD_TYPE%\%APK_NAME%" (
            echo [错误] 找不到生成的 APK 文件
            echo       期望路径: android\app\build\outputs\apk\%BUILD_TYPE%\
            dir /s /b "android\app\build\outputs\apk\*.apk" 2>nul
            goto :end
        )
    )
    
    echo [安装] 正在推送 APK 到设备 ...
    adb install -r "android\app\build\outputs\apk\%BUILD_TYPE%\%APK_NAME%"
    if errorlevel 1 (
        echo [错误] adb install 失败，可能原因：
        echo   1. 设备存储空间不足
        echo   2. 应用签名不一致（旧版本与新版本签名不同）
        echo   3. 设备系统限制（部分手机禁止非市场安装）
        echo.
        echo 可手动安装：
        echo   adb push "android\app\build\outputs\apk\%BUILD_TYPE%\%APK_NAME%" /sdcard/Download/
        echo   然后在手机上用文件管理器打开 /sdcard/Download/%APK_NAME% 安装
        goto :end
    )
    echo [成功] 已安装: %APK_NAME%
) else (
    echo.
    echo [提示] 已选择跳过自动安装，请手动安装以下 APK：
)

echo.
echo ============ 构建结果 ============
echo   APK 路径: android\app\build\outputs\apk\%BUILD_TYPE%\%APK_NAME%
echo.
if "%DO_INSTALL%"=="0" (
    echo   手动安装方式：
    echo     1. USB 连接手机并开启 USB 调试
    echo     2. 运行: adb install -r "android\app\build\outputs\apk\%BUILD_TYPE%\%APK_NAME%"
    echo     或
    echo     3. 运行: adb push "android\app\build\outputs\apk\%BUILD_TYPE%\%APK_NAME%" /sdcard/Download/
    echo        然后在手机文件管理器中打开 /sdcard/Download/ 下的 APK 安装
)
echo ================================

:end
echo.
pause
endlocal
