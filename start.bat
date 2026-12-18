@echo off
setlocal EnableExtensions
cd /d "%~dp0" || exit /b 1
node -e "if(+process.versions.node.split('.')[0]<22)process.exit(1)" || goto fail
if not exist ".next\BUILD_ID" goto fail
echo Starting TracingLight. Keep this window open.
set "NODE_ENV=production"
node --import tsx src/server.ts || goto fail
exit /b 0
:fail
echo [ERROR] start failed. Check Node 22+, pnpm and the errors above. Run setup.bat for initial deployment.
exit /b 1
