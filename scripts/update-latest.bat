@echo off
setlocal EnableExtensions DisableDelayedExpansion
title Guilty Spark - Build Latest
set "SPARK_PAUSE=1"
set "SPARK_CHECK="
:args
if "%~1"=="" goto :start
if /i "%~1"=="--no-pause" (
    set "SPARK_PAUSE="
) else if /i "%~1"=="--verify-only" (
    set "SPARK_CHECK=--verify-only"
) else (
    echo Usage: Build Latest.bat [--verify-only] [--no-pause]
    exit /b 2
)
shift /1
goto :args

:start
pushd "%~dp0.." || exit /b 1
if not exist "scripts\desktop.mjs" (
    echo Could not find the Guilty Spark source checkout.
    goto :failed
)
set "TOOLS=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies"
if exist "%TOOLS%\node\bin\node.exe" set "PATH=%TOOLS%\node\bin;%PATH%"
if exist "%TOOLS%\native\git\cmd\git.exe" set "PATH=%TOOLS%\native\git\cmd;%PATH%"
where node.exe >nul 2>nul || (
    echo Node.js is required to build Guilty Spark.
    goto :failed
)
where git.exe >nul 2>nul || (
    echo Git is required to verify the build source.
    goto :failed
)
if not exist "node_modules\@tauri-apps\cli\tauri.js" (
    echo Install the project's frontend dependencies before building.
    goto :failed
)
echo Building and checking Guilty Spark...
if defined SPARK_CHECK echo Verification only. Latest will stay installed.
rem Read the entire finish block before the installer swaps this batch file.
(
    node.exe scripts\desktop.mjs playtest %SPARK_CHECK%
    if errorlevel 1 (
        echo Latest build failed. See the build output above.
        popd
        if defined SPARK_PAUSE pause
        exit /b 1
    )
    if defined SPARK_CHECK (echo Verification complete.) else (echo Latest update complete.)
    popd
    if defined SPARK_PAUSE pause
    exit /b 0
)
:failed
popd
if defined SPARK_PAUSE pause
exit /b 1
