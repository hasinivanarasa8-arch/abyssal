@echo off
setlocal
set "HASH=#tasks"
if not "%~1"=="" set "HASH=%~1"
start "" wscript.exe "%~dp0scripts\launch-abyssal-app.vbs" "%HASH%"
endlocal
