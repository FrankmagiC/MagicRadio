@echo off
setlocal

where php >nul 2>nul
if errorlevel 1 (
    echo PHP CLI was not found. Install PHP and make sure php.exe is on PATH.
    pause
    exit /b 1
)

start "MagicRadio PHP server" /D "%~dp0" cmd /k "php -S 127.0.0.1:8766 -t ."
timeout /t 2 /nobreak >nul
start "" "http://127.0.0.1:8766/"
