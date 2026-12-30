@echo off
setlocal
title RailLock - local startup
pushd "%~dp0" || exit /b 1
if not exist "docker-compose.yml" goto extract
if not exist "backend\Dockerfile" goto extract
if not exist "frontend\package-lock.json" goto extract
where docker.exe >nul 2>&1
if errorlevel 1 goto missing
docker compose version
if errorlevel 1 goto missing
echo Checking Docker Desktop...
docker info --format "{{.OSType}}" 2>nul | findstr /i /x linux >nul
if errorlevel 1 goto engine
echo Starting the database, API and web console. The first build can take several minutes.
docker compose up --build --detach
if errorlevel 1 goto failed
echo Checking the web console and PostgreSQL...
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; $url='http://127.0.0.1:3000'; for($i=0; $i -lt 90; $i++){try{$page=Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 3; $health=Invoke-RestMethod -Uri ($url+'/api/v1/readiness') -TimeoutSec 3; if (($page.Content -match 'RailLock') -and $health.ready) {exit 0}}catch{}; Start-Sleep -Seconds 2}; exit 1"
if errorlevel 1 goto failed
echo RailLock is ready at http://127.0.0.1:3000
start "" "http://127.0.0.1:3000"
popd
exit /b 0
:extract
echo Extract the entire ZIP before running Start-RailLock.cmd.
goto done
:missing
echo This full version needs Docker Desktop and its Compose plugin.
echo Install Docker Desktop for Windows, start it and try again.
echo For a browser-only demo, see "Build the offline preview" in docs\RUNBOOK.md.
goto done
:engine
echo Open Docker Desktop in Linux container mode. Wait for the engine to finish starting.
echo Then double-click Start-RailLock.cmd again.
goto done
:failed
echo Startup did not finish. Check the first error above and the status below.
docker compose ps -a
docker compose logs --tail 20 db api web
echo If a port is in use, free ports 3000 and 8080 before starting again.
echo Keep this window open to copy the error. Your database volumes have not been removed.
:done
pause
popd
exit /b 1
