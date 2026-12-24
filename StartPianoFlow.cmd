@echo off
setlocal
cd /d "%~dp0"
set "PYTHON=python"
if exist ".venv\Scripts\python.exe" set "PYTHON=.venv\Scripts\python.exe"
"%PYTHON%" -c "import fastapi,uvicorn" >nul 2>&1
if errorlevel 1 (
  echo Python with FastAPI and Uvicorn is required. Run SetupPDF.cmd.
  pause
  exit /b 1
)
echo Opening PianoFlow at http://127.0.0.1:8765
echo Keep this window open while practising. Press Ctrl+C to stop.
"%PYTHON%" -m backend.main --open
if errorlevel 1 pause

