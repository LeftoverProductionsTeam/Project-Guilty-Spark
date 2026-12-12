@echo off
setlocal
title Guilty Spark - Update Latest

pushd "%~dp0.." || exit /b 1
set "SPARK_UPDATE_EXIT=1"
if not exist "scripts\desktop.mjs" (
    echo Could not find the Guilty Spark source checkout.
    goto :done
)

set "SPARK_UPDATE_RUNTIME=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies"
if exist "%SPARK_UPDATE_RUNTIME%\node\bin\node.exe" set "PATH=%PATH%;%SPARK_UPDATE_RUNTIME%\node\bin"
if exist "%SPARK_UPDATE_RUNTIME%\native\git\cmd\git.exe" set "PATH=%PATH%;%SPARK_UPDATE_RUNTIME%\native\git\cmd"

where node.exe >nul 2>nul || (
    echo Node.js is required to build Guilty Spark.
    goto :done
)
where git.exe >nul 2>nul || (
    echo Git is required to verify the build source.
    goto :done
)

echo Building and checking Guilty Spark...
echo.
node.exe scripts\desktop.mjs playtest
set "SPARK_UPDATE_EXIT=%ERRORLEVEL%"
echo.
if "%SPARK_UPDATE_EXIT%"=="0" (
    echo Latest update complete.
) else (
    echo Latest update failed. See the build output above.
)

:done
popd
if /i not "%~1"=="--no-pause" pause
exit /b %SPARK_UPDATE_EXIT%
