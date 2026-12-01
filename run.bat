@echo off
setlocal
pushd "%~dp0" || exit /b 1

where npm.cmd >nul 2>&1
if errorlevel 1 (
    echo Install 64-bit Node.js 24 LTS, version 24.13 or later in the 24.x series.
    goto :failed
)

if not exist "node_modules\.bin\electron.cmd" (
    call npm.cmd ci
    if errorlevel 1 goto :failed
)
call npm.cmd start
if errorlevel 1 goto :failed
popd
exit /b 0

:failed
echo audioCompanion could not start. Check the message above.
pause
popd
exit /b 1
