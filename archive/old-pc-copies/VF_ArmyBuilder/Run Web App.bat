@echo off
cd /d "%~dp0"
title Valour and Fortitude - Army Builder
echo.
echo Starting Army Builder...
echo.

where py >nul 2>&1
if errorlevel 1 (
  echo ERROR: Python not found.
  goto done
)

py web_server.py
if errorlevel 1 echo ERROR: Server exited.

:done
echo.
pause