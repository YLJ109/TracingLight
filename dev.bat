@echo off
setlocal EnableExtensions
cd /d "%~dp0" || exit /b 1
node -e "if(+process.versions.node.split('.')[0]<22)process.exit(1)" || goto fail
set "NODE_ENV=development"
node --watch --import tsx src/server.ts || goto fail
exit /b 0
:fail
echo [ERROR] dev failed. Check Node 22+, pnpm and the errors above. Run setup.bat for initial deployment.
exit /b 1
