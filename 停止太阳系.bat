@echo off
setlocal
cd /d "%~dp0"
node.exe scripts\dev.mjs --stop
if errorlevel 1 pause
