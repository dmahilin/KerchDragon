@echo off
title Kerch Dragon
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install it from https://nodejs.org and run this file again.
  pause
  exit /b 1
)
node server.mjs 8779 --open
if errorlevel 1 pause
