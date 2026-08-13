@echo off
chcp 936 >nul 2>&1
setlocal EnableExtensions EnableDelayedExpansion

REM ============================================================
REM  lxmusic-lx-x 构建工具
REM
REM  功能：
REM    1. 无限循环构建
REM    2. Debug / Release
REM    3. 可选 Clean
REM    4. npm run bundle-android
REM    5. Gradle 构建
REM    6. 自动扫描实际生成的 APK
REM    7. 用户自行选择 APK
REM    8. 多 ADB 设备时选择安装目标
REM    9. 安装完成后自动进入下一轮
REM
REM  退出方式：
REM    Ctrl + C
REM ============================================================

cd /d "%~dp0"

REM ============================================================
REM 全局路径
REM ============================================================

set "PROJECT_ROOT=%~dp0"
set "APK_ROOT=%PROJECT_ROOT%android\app\build\outputs\apk"

REM ============================================================
REM 检查基础环境
REM ============================================================

:CHECK_ENV

cls
echo.
echo ============================================================
echo              lxmusic-lx-x 构建工具
echo ============================================================
echo.
echo [环境检查]
echo.

where npm >nul 2>&1
if errorlevel 1 (
    echo [错误] 未找到 npm。
    echo       请确认 Node.js 已正确安装并加入 PATH。
    echo.
    pause
    goto CHECK_ENV
)

where adb >nul 2>&1
if errorlevel 1 (
    echo [警告] 未找到 adb。
    echo       如果你选择自动安装，将无法使用 ADB。
    echo.
)

if not exist "%PROJECT_ROOT%android\gradlew.bat" (
    echo [错误] 找不到：
    echo       %PROJECT_ROOT%android\gradlew.bat
    echo.
    pause
    goto CHECK_ENV
)

echo [OK] npm
echo [OK] Gradle Wrapper
echo.
echo ============================================================
echo.

REM ============================================================
REM 无限循环开始
REM ============================================================

:MAIN_LOOP

echo.
echo.
echo ############################################################
echo #                    新的构建轮回                          #
echo ############################################################
echo.

REM ============================================================
REM 第一阶段：选择构建类型
REM ============================================================

:Q1

echo.
echo ------------------------------------------------------------
echo 第一步：选择构建类型
echo ------------------------------------------------------------
echo   1 = Debug 测试包
echo   2 = Release 正式版
echo.

set "Q1="
set /p "Q1=请选择 1 或 2："
set "Q1=%Q1: =%"

if "%Q1%"=="1" (
    set "BUILD_TYPE=debug"
    set "BUILD_TASK=assembleDebug"
    goto Q1_OK
)

if "%Q1%"=="2" (
    set "BUILD_TYPE=release"
    set "BUILD_TASK=assembleRelease"
    goto Q1_OK
)

echo.
echo [无效输入] 请输入 1 或 2。
goto Q1


:Q1_OK

REM ============================================================
REM 第二阶段：是否 Clean
REM ============================================================

:Q2

echo.
echo ------------------------------------------------------------
echo 第二步：是否清除构建缓存？
echo ------------------------------------------------------------
echo   1 = 是（gradlew clean）
echo   2 = 否（直接复用缓存）
echo.

set "Q2_CLEAN="
set /p "Q2_CLEAN=请选择 1 或 2："
set "Q2_CLEAN=%Q2_CLEAN: =%"

if "%Q2_CLEAN%"=="1" (
    set "DO_CLEAN=1"
    goto Q2_OK
)

if "%Q2_CLEAN%"=="2" (
    set "DO_CLEAN=0"
    goto Q2_OK
)

echo.
echo [无效输入] 请输入 1 或 2。
goto Q2


:Q2_OK

REM ============================================================
REM 第三阶段：是否自动安装
REM ============================================================

:Q3

echo.
echo ------------------------------------------------------------
echo 第三步：构建完成后是否安装 APK？
echo ------------------------------------------------------------
echo   1 = 是（构建完成后选择 APK 并安装）
echo   2 = 否（仅构建，不安装）
echo.

set "Q3_INSTALL="
set /p "Q3_INSTALL=请选择 1 或 2："
set "Q3_INSTALL=%Q3_INSTALL: =%"

if "%Q3_INSTALL%"=="1" (
    set "DO_INSTALL=1"
    goto Q3_OK
)

if "%Q3_INSTALL%"=="2" (
    set "DO_INSTALL=0"
    goto Q3_OK
)

echo.
echo [无效输入] 请输入 1 或 2。
goto Q3


:Q3_OK

REM ============================================================
REM 构建确认
REM ============================================================

echo.
echo ============================================================
echo                      构建确认
echo ============================================================
echo.
echo   构建类型 : %BUILD_TYPE%
echo   Gradle   : %BUILD_TASK%

if "%DO_CLEAN%"=="1" (
    echo   清除缓存 : 是
) else (
    echo   清除缓存 : 否
)

if "%DO_INSTALL%"=="1" (
    echo   自动安装 : 是
) else (
    echo   自动安装 : 否
)

echo.
echo ============================================================
echo.

:CONFIRM

set "Q_CONFIRM="
set /p "Q_CONFIRM=确认开始构建？(Y/N)："
set "Q_CONFIRM=%Q_CONFIRM: =%"

if /i "%Q_CONFIRM%"=="Y" goto START_BUILD
if /i "%Q_CONFIRM%"=="N" goto MAIN_LOOP

echo [无效输入] 请输入 Y 或 N。
goto CONFIRM


REM ============================================================
REM 开始构建
REM ============================================================

:START_BUILD

echo.
echo ============================================================
echo                     开始构建
echo ============================================================
echo.

REM ------------------------------------------------------------
REM Step 1：Bundle
REM ------------------------------------------------------------

echo.
echo [步骤 1/4] 正在打包 JS Bundle ...
echo.

call npm run bundle-android

if errorlevel 1 (
    echo.
    echo ============================================================
    echo [错误] JS Bundle 打包失败！
    echo ============================================================
    echo.
    echo 本轮构建终止。
    echo 即将进入下一轮...
    timeout /t 3 /nobreak >nul
    goto MAIN_LOOP
)

echo.
echo [成功] JS Bundle 打包完成。


REM ------------------------------------------------------------
REM Step 2：进入 Android
REM ------------------------------------------------------------

pushd "%PROJECT_ROOT%android"

if errorlevel 1 (
    echo.
    echo [错误] 无法进入 android 目录。
    echo.
    goto BUILD_FAILED
)


REM ------------------------------------------------------------
REM Step 3：Clean
REM ------------------------------------------------------------

if "%DO_CLEAN%"=="1" (

    echo.
    echo [步骤 2/4] 正在执行 Gradle Clean ...
    echo.

    call gradlew.bat clean

    if errorlevel 1 (
        echo.
        echo [警告] Gradle clean 执行失败！
        echo [警告] 按照原脚本策略，继续进行构建。
        echo.
    ) else (
        echo.
        echo [成功] Clean 完成。
    )

) else (

    echo.
    echo [步骤 2/4] 跳过 Clean，复用现有缓存。
    echo.

)


REM ------------------------------------------------------------
REM Step 4：Gradle Build
REM ------------------------------------------------------------

echo.
echo [步骤 3/4] 正在执行：
echo.
echo     gradlew.bat %BUILD_TASK%
echo.

call gradlew.bat %BUILD_TASK%

set "BUILD_RESULT=%errorlevel%"

popd

if not "%BUILD_RESULT%"=="0" (
    echo.
    echo ============================================================
    echo [错误] Gradle 构建失败！
    echo       退出码：%BUILD_RESULT%
    echo ============================================================
    echo.

    echo 本轮构建终止。
    echo 即将进入下一轮...
    timeout /t 3 /nobreak >nul
    goto MAIN_LOOP
)

echo.
echo ============================================================
echo [成功] Gradle 构建完成！
echo ============================================================
echo.


REM ============================================================
REM 扫描 APK
REM ============================================================

echo [步骤 4/4] 正在扫描生成的 APK ...
echo.

if not exist "%APK_ROOT%\%BUILD_TYPE%" (
    echo.
    echo [错误] 找不到 APK 输出目录：
    echo.
    echo   %APK_ROOT%\%BUILD_TYPE%
    echo.
    echo 本轮构建终止。
    timeout /t 3 /nobreak >nul
    goto MAIN_LOOP
)


REM ------------------------------------------------------------
REM 清理旧的临时列表
REM ------------------------------------------------------------

set "APK_LIST=%TEMP%\lxmusic_apk_list_%RANDOM%.txt"

if exist "%APK_LIST%" del /q "%APK_LIST%" >nul 2>&1


REM ------------------------------------------------------------
REM 获取当前构建类型目录下所有 APK
REM ------------------------------------------------------------

dir /b /a-d "%APK_ROOT%\%BUILD_TYPE%\*.apk" > "%APK_LIST%" 2>nul


if not exist "%APK_LIST%" (
    echo.
    echo [错误] 当前目录没有找到 APK：
    echo.
    echo   %APK_ROOT%\%BUILD_TYPE%
    echo.
    echo 当前目录内容：
    dir /b "%APK_ROOT%\%BUILD_TYPE%" 2>nul
    echo.
    echo 本轮构建终止。
    timeout /t 3 /nobreak >nul
    goto MAIN_LOOP
)


REM ============================================================
REM 统计 APK 数量
REM ============================================================

set "APK_COUNT=0"

for /f "usebackq delims=" %%A in ("%APK_LIST%") do (
    set /a APK_COUNT+=1
)


echo.
echo ============================================================
echo                    APK 构建结果
echo ============================================================
echo.
echo 构建类型：
echo   %BUILD_TYPE%
echo.
echo APK 输出目录：
echo   %APK_ROOT%\%BUILD_TYPE%
echo.
echo 共发现 %APK_COUNT% 个 APK：
echo.


REM ============================================================
REM 显示 APK 列表
REM ============================================================

set "APK_INDEX=0"

for /f "usebackq delims=" %%A in ("%APK_LIST%") do (
    set /a APK_INDEX+=1

    echo   [!APK_INDEX!] %%A
)

echo.
echo ============================================================
echo.


REM ============================================================
REM 如果不安装
REM ============================================================

if "%DO_INSTALL%"=="0" (

    echo [提示] 本轮选择了不自动安装。
    echo.
    echo APK 文件如下：
    echo.

    for /f "usebackq delims=" %%A in ("%APK_LIST%") do (
        echo   %APK_ROOT%\%BUILD_TYPE%\%%A
    )

    echo.
    echo ============================================================
    echo 本轮构建完成。
    echo 3 秒后自动进入下一轮...
    echo ============================================================

    del /q "%APK_LIST%" >nul 2>&1

    timeout /t 3 /nobreak >nul

    goto MAIN_LOOP
)


REM ============================================================
REM 用户选择 APK
REM ============================================================

:SELECT_APK

echo.
echo ------------------------------------------------------------
echo 请选择要安装的 APK
echo ------------------------------------------------------------
echo.

set "APK_INDEX=0"

for /f "usebackq delims=" %%A in ("%APK_LIST%") do (
    set /a APK_INDEX+=1
    set "APK_FILE_!APK_INDEX!=%%A"
    echo   [!APK_INDEX!] %%A
)

echo.
echo   [R] 重新扫描 APK
echo   [Q] 取消安装并进入下一轮
echo.

set "APK_CHOICE="
set /p "APK_CHOICE=请选择 APK 编号："
set "APK_CHOICE=%APK_CHOICE: =%"

if /i "%APK_CHOICE%"=="R" (
    echo.
    echo [操作] 重新扫描 APK...
    timeout /t 1 /nobreak >nul
    goto SELECT_APK
)

if /i "%APK_CHOICE%"=="Q" (
    echo.
    echo [操作] 取消本轮安装。
    del /q "%APK_LIST%" >nul 2>&1
    timeout /t 2 /nobreak >nul
    goto MAIN_LOOP
)


REM ------------------------------------------------------------
REM 验证选择是不是数字
REM ------------------------------------------------------------

set "SELECTED_APK="

for /l %%N in (1,1,%APK_COUNT%) do (
    if "%APK_CHOICE%"=="%%N" (
        set "SELECTED_APK=!APK_FILE_%%N!"
    )
)

if not defined SELECTED_APK (
    echo.
    echo [错误] 无效的 APK 编号。
    goto SELECT_APK
)


set "SELECTED_APK_PATH=%APK_ROOT%\%BUILD_TYPE%\%SELECTED_APK%"


echo.
echo ============================================================
echo                     已选择 APK
echo ============================================================
echo.
echo   文件名：
echo     %SELECTED_APK%
echo.
echo   完整路径：
echo     %SELECTED_APK_PATH%
echo.
echo ============================================================
echo.


REM ============================================================
REM 确认 APK
REM ============================================================

:CONFIRM_APK

set "CONFIRM_APK="
set /p "CONFIRM_APK=确认安装这个 APK？(Y/N)："
set "CONFIRM_APK=%CONFIRM_APK: =%"

if /i "%CONFIRM_APK%"=="Y" goto CHECK_ADB
if /i "%CONFIRM_APK%"=="N" goto SELECT_APK

echo [无效输入] 请输入 Y 或 N。
goto CONFIRM_APK


REM ============================================================
REM 检查 ADB
REM ============================================================

:CHECK_ADB

where adb >nul 2>&1

if errorlevel 1 (
    echo.
    echo ============================================================
    echo [错误] 找不到 adb 命令。
    echo ============================================================
    echo.
    echo 请确认 Android SDK Platform-Tools 已加入 PATH。
    echo.
    echo 本轮安装终止。
    del /q "%APK_LIST%" >nul 2>&1
    timeout /t 3 /nobreak >nul
    goto MAIN_LOOP
)


REM ============================================================
REM 获取 ADB 设备列表
REM ============================================================

:SCAN_DEVICES

echo.
echo ------------------------------------------------------------
echo 正在检测 ADB 设备...
echo ------------------------------------------------------------
echo.

set "DEVICE_LIST=%TEMP%\lxmusic_device_list_%RANDOM%.txt"

if exist "%DEVICE_LIST%" del /q "%DEVICE_LIST%" >nul 2>&1


REM
REM adb devices 输出格式：
REM
REM List of devices attached
REM SERIAL    device
REM SERIAL2   device
REM
REM 只提取真正处于 device 状态的设备
REM

for /f "skip=1 tokens=1,2" %%A in ('adb devices 2^>nul') do (

    if "%%B"=="device" (
        echo %%A>>"%DEVICE_LIST%"
    )
)


REM ============================================================
REM 统计设备数量
REM ============================================================

set "DEVICE_COUNT=0"

if exist "%DEVICE_LIST%" (
    for /f "usebackq delims=" %%A in ("%DEVICE_LIST%") do (
        set /a DEVICE_COUNT+=1
    )
)


if "%DEVICE_COUNT%"=="0" (

    echo.
    echo ============================================================
    echo [错误] 当前没有检测到可用 ADB 设备。
    echo ============================================================
    echo.
    echo 请检查：
    echo.
    echo   1. USB 数据线是否正常
    echo   2. 手机是否开启 USB 调试
    echo   3. 是否已经允许此电脑进行 USB 调试
    echo   4. adb 是否正常运行
    echo.
    echo 当前 adb devices 输出：
    echo ------------------------------------------------------------
    adb devices
    echo ------------------------------------------------------------
    echo.
    echo   [R] 重新检测
    echo   [Q] 取消安装
    echo.

    set "DEVICE_RETRY="
    set /p "DEVICE_RETRY=请选择："
    set "DEVICE_RETRY=%DEVICE_RETRY: =%"

    if /i "%DEVICE_RETRY%"=="R" goto SCAN_DEVICES
    if /i "%DEVICE_RETRY%"=="Q" goto CANCEL_INSTALL

    echo [无效输入]
    goto SCAN_DEVICES
)


REM ============================================================
REM 单设备
REM ============================================================

if "%DEVICE_COUNT%"=="1" (

    set "DEVICE_SERIAL="

    for /f "usebackq delims=" %%A in ("%DEVICE_LIST%") do (
        set "DEVICE_SERIAL=%%A"
    )

    echo.
    echo [设备] 检测到 1 台设备：
    echo.
    echo   %DEVICE_SERIAL%
    echo.

    goto CONFIRM_DEVICE
)


REM ============================================================
REM 多设备
REM ============================================================

echo.
echo ============================================================
echo              检测到 %DEVICE_COUNT% 台设备
echo ============================================================
echo.

set "DEVICE_INDEX=0"

for /f "usebackq delims=" %%A in ("%DEVICE_LIST%") do (
    set /a DEVICE_INDEX+=1
    set "DEVICE_SERIAL_!DEVICE_INDEX!=%%A"
    echo   [!DEVICE_INDEX!] %%A
)

echo.
echo   [R] 重新检测设备
echo   [Q] 取消安装
echo.
echo ============================================================
echo.


:SELECT_DEVICE

set "DEVICE_CHOICE="
set /p "DEVICE_CHOICE=请选择安装设备编号："
set "DEVICE_CHOICE=%DEVICE_CHOICE: =%"

if /i "%DEVICE_CHOICE%"=="R" goto SCAN_DEVICES
if /i "%DEVICE_CHOICE%"=="Q" goto CANCEL_INSTALL

set "DEVICE_SERIAL="

for /l %%N in (1,1,%DEVICE_COUNT%) do (
    if "%DEVICE_CHOICE%"=="%%N" (
        set "DEVICE_SERIAL=!DEVICE_SERIAL_%%N!"
    )
)

if not defined DEVICE_SERIAL (
    echo.
    echo [错误] 无效的设备编号。
    goto SELECT_DEVICE
)


:CONFIRM_DEVICE

echo.
echo ============================================================
echo                    安装确认
echo ============================================================
echo.
echo   APK：
echo     %SELECTED_APK%
echo.
echo   设备：
echo     %DEVICE_SERIAL%
echo.
echo   Serial：
echo     %DEVICE_SERIAL%
echo.
echo ============================================================
echo.


:DEVICE_CONFIRM

set "DEVICE_CONFIRM="
set /p "DEVICE_CONFIRM=确认安装到此设备？(Y/N)："
set "DEVICE_CONFIRM=%DEVICE_CONFIRM: =%"

if /i "%DEVICE_CONFIRM%"=="Y" goto INSTALL_APK
if /i "%DEVICE_CONFIRM%"=="N" goto SCAN_DEVICES

echo [无效输入] 请输入 Y 或 N。
goto DEVICE_CONFIRM


REM ============================================================
REM 安装 APK
REM ============================================================

:INSTALL_APK

echo.
echo ============================================================
echo                      开始安装
echo ============================================================
echo.
echo APK：
echo   %SELECTED_APK_PATH%
echo.
echo 设备：
echo   %DEVICE_SERIAL%
echo.
echo ------------------------------------------------------------
echo.

adb -s "%DEVICE_SERIAL%" install -r "%SELECTED_APK_PATH%"

set "INSTALL_RESULT=%errorlevel%"

echo.
echo ------------------------------------------------------------

if not "%INSTALL_RESULT%"=="0" (

    echo.
    echo ============================================================
    echo [错误] APK 安装失败！
    echo       ADB 退出码：%INSTALL_RESULT%
    echo ============================================================
    echo.
    echo 常见原因：
    echo.
    echo   1. 手机存储空间不足
    echo   2. APK 与现有应用签名不一致
    echo   3. 当前 APK 与设备 ABI 不匹配
    echo   4. 应用正在运行且系统拒绝覆盖安装
    echo   5. 手机未允许通过 USB 安装应用
    echo   6. 设备连接过程中断
    echo.
    echo 本次实际安装文件：
    echo   %SELECTED_APK_PATH%
    echo.
    echo 目标设备：
    echo   %DEVICE_SERIAL%
    echo.
    echo ============================================================
    echo.

) else (

    echo.
    echo ============================================================
    echo [成功] APK 安装完成！
    echo ============================================================
    echo.
    echo   APK：
    echo     %SELECTED_APK%
    echo.
    echo   设备：
    echo     %DEVICE_SERIAL%
    echo.
    echo ============================================================
    echo.

)


REM ============================================================
REM 清理临时文件
REM ============================================================

if exist "%APK_LIST%" del /q "%APK_LIST%" >nul 2>&1
if exist "%DEVICE_LIST%" del /q "%DEVICE_LIST%" >nul 2>&1


REM ============================================================
REM 下一轮
REM ============================================================

echo.
echo ############################################################
echo #                     本轮操作完成                         #
echo ############################################################
echo.
echo 3 秒后进入下一轮构建。
echo.
echo 提示：按 Ctrl+C 可以退出整个构建工具。
echo.

timeout /t 3 /nobreak >nul

goto MAIN_LOOP


REM ============================================================
REM 取消安装
REM ============================================================

:CANCEL_INSTALL

echo.
echo [操作] 已取消安装。
echo.
echo 本轮构建已经完成，但没有安装 APK。
echo.
echo 3 秒后进入下一轮...
echo.

if exist "%APK_LIST%" del /q "%APK_LIST%" >nul 2>&1
if exist "%DEVICE_LIST%" del /q "%DEVICE_LIST%" >nul 2>&1

timeout /t 3 /nobreak >nul

goto MAIN_LOOP


REM ============================================================
REM 构建失败
REM ============================================================

:BUILD_FAILED

popd >nul 2>&1

echo.
echo [错误] 构建过程发生错误。
echo.
echo 3 秒后进入下一轮...
echo.

timeout /t 3 /nobreak >nul

goto MAIN_LOOP