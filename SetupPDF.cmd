@echo off
setlocal
cd /d "%~dp0"
echo PianoFlow PDF setup for Windows
echo This checks Python packages, Poppler and Audiveris. Missing tools need internet.
echo Windows may ask you to approve the installation.
where python >nul 2>&1
if errorlevel 1 (
  echo Install Python 3.11 or newer first.
  goto failed
)
set "PYTHON=python"
if exist ".venv\Scripts\python.exe" set "PYTHON=.venv\Scripts\python.exe"
"%PYTHON%" -c "import fastapi,uvicorn" >nul 2>&1
if errorlevel 1 (
  python -m venv .venv
  if errorlevel 1 goto failed
  ".venv\Scripts\python.exe" -m pip install -r backend\requirements.txt
  if errorlevel 1 goto failed
  set "PYTHON=.venv\Scripts\python.exe"
)
"%PYTHON%" -c "from backend.recognition import capabilities; c=capabilities();exit(0 if c['audiveris'] else 1)"
if errorlevel 1 (
  winget install --exact --id audiveris.org.Audiveris --source winget
  if errorlevel 1 goto failed
)
"%PYTHON%" -c "from backend.recognition import capabilities; c=capabilities();exit(0 if c['pdfinfo'] and c['pdftoppm'] else 1)"
if errorlevel 1 (
  winget install --exact --id oschwartz10612.Poppler --source winget
  if errorlevel 1 goto failed
)
echo Setup finished. Open StartPianoFlow.cmd in a new window.
pause
exit /b 0
:failed
echo Setup could not finish. See README.md for manual installation instructions.
pause
exit /b 1

