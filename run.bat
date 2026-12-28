@echo off
title File Converter Tool
cd /d "%~dp0"
echo ======================================================
echo    Dang khoi dong File Converter Tool...
echo ======================================================
python main.py
if errorlevel 1 (
    echo.
    echo [Loi] Khong the chay tool. Vui long kiem tra Python da duoc cai dat.
    pause
)
