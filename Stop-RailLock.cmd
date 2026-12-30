@echo off
setlocal
pushd "%~dp0" || exit /b 1
if not exist "docker-compose.yml" exit /b 1
docker compose stop
if errorlevel 1 pause
popd
