@echo off
setlocal EnableExtensions
cd /d "%~dp0" || exit /b 1
node -e "if(+process.versions.node.split('.')[0]<22)process.exit(1)" || goto fail
set "UV_THREADPOOL_SIZE=1"
where pnpm >nul 2>&1 || goto fail
call pnpm install --frozen-lockfile || goto fail
if /i "%TL_INSTALL_PYTHON%"=="true" (
    if not exist ".venv\Scripts\python.exe" python -m venv .venv || goto fail
    .venv\Scripts\python.exe -m pip install --no-cache-dir -e ./services/ai -r services/embedding/requirements.txt || goto fail
)
node --import tsx src/storage/database/seed.ts --if-missing || goto fail
call pnpm build || goto fail
echo Ready. Run start.bat
exit /b 0
:fail
echo [ERROR] setup failed. Check Node 22+, pnpm and the errors above. Run setup.bat for initial deployment.
exit /b 1
