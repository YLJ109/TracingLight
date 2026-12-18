@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
node -e "if(+process.versions.node.split('.')[0]<22)process.exit(1)" || goto fail
if not "%~4"=="" goto usage
if /i "%~1"=="empty" goto empty
if not "%~3"=="" goto usage
if "%~1"=="" if not "%~2"=="" goto usage
if "%~1"=="" goto default
if /i "%~1"=="scenarios" goto scenarios
if /i not "%~1"=="demo" goto usage
if "%~2"=="" goto fresh
node --import tsx src/storage/database/seed.ts --output "%~2" || goto fail
exit /b 0

:scenarios
if "%~2"=="" (
  node --import tsx src/storage/database/seed.ts --scenarios || goto fail
) else (
  node --import tsx src/storage/database/seed.ts --scenarios --output "%~2" || goto fail
)
exit /b 0

:fresh
node --import tsx src/storage/database/seed.ts --fresh || goto fail
exit /b 0

:default
node --import tsx src/storage/database/seed.ts || goto fail
exit /b 0

:empty
if "%~2"=="--admin" goto admin
if not "%~3"=="" if not "%~3"=="--admin" goto usage
if "%~2"=="" goto blank
node --import tsx src/storage/database/empty.ts --output "%~2" %~3 || goto fail
exit /b 0

:admin
if not "%~3"=="" goto usage
node --import tsx src/storage/database/empty.ts --admin || goto fail
exit /b 0

:blank
if not "%~3"=="" goto usage
node --import tsx src/storage/database/empty.ts || goto fail
exit /b 0

:usage
echo Usage: init-db.bat [demo [new-file] ^| scenarios [new-file] ^| empty [new-file] [--admin]]
echo Set TL_ADMIN_USERNAME and TL_ADMIN_PASSWORD for --admin. TL_ADMIN_NAME is optional.
exit /b 1

:fail
echo [ERROR] init-db failed. Check Node 22+, pnpm and the errors above. Run setup.bat for initial deployment.
exit /b 1
