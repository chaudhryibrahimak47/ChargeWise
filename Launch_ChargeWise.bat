@echo off
cd /d "%~dp0"
if exist ".venv\Scripts\python.exe" (
    ".venv\Scripts\python.exe" -c "import streamlit" >nul 2>&1
    if not errorlevel 1 (
        ".venv\Scripts\python.exe" -m streamlit run app.py --server.headless=false --server.address 127.0.0.1 --server.port 8516
        goto end
    )
)
python -m streamlit run app.py --server.headless=false --server.address 127.0.0.1 --server.port 8516
:end
pause
