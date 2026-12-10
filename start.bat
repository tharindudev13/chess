@echo off
title CheckMate.ai — Desktop Launcher
echo.
echo  ========================================
echo    CheckMate.ai — Starting Desktop App
echo  ========================================
echo.

:: Navigate to project root
cd /d "%~dp0"

:: Check Python is available
python --version >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Python is not installed or not in PATH.
    echo Please install Python 3.10+ from https://www.python.org
    pause
    exit /b 1
)

:: Check Node.js is available
node --version >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js is not installed or not in PATH.
    echo Please install Node.js 18+ from https://nodejs.org
    pause
    exit /b 1
)

:: Install Python dependencies if needed
echo [1/4] Checking Python dependencies...
pip show flask >nul 2>&1
if errorlevel 1 (
    echo       Installing Python dependencies...
    pip install -r requirements.txt
)

:: Install Node dependencies if needed
echo [2/4] Checking Node.js dependencies...
if not exist "frontend\node_modules" (
    echo       Installing Node.js dependencies...
    cd frontend
    npm install
    cd ..
)

:: Start Flask backend (port 5000)
echo [3/4] Starting backend server on port 5000...
start "CheckMate-Backend" /min cmd /c "cd /d "%~dp0" && python app.py"

:: Wait for backend to be ready (check if port 5000 is listening)
echo       Waiting for backend to start...
:wait_backend
timeout /t 1 /nobreak >nul
powershell -Command "try { $c = New-Object Net.Sockets.TcpClient('127.0.0.1', 5000); $c.Close(); exit 0 } catch { exit 1 }" >nul 2>&1
if errorlevel 1 goto wait_backend
echo       Backend is ready!

:: Start Vite frontend (port 5173)
echo [4/4] Starting frontend on port 5173...
start "CheckMate-Frontend" /min cmd /c "cd /d "%~dp0frontend" && npm run dev"

:: Wait for frontend to be ready (check if port 5173 is listening)
echo       Waiting for frontend to start...
:wait_frontend
timeout /t 1 /nobreak >nul
powershell -Command "try { $c = New-Object Net.Sockets.TcpClient('127.0.0.1', 5173); $c.Close(); exit 0 } catch { exit 1 }" >nul 2>&1
if errorlevel 1 goto wait_frontend
echo       Frontend is ready!

:: Open in default browser
echo.
echo  ========================================
echo    CheckMate.ai is running!
echo    http://localhost:5173
echo.
echo    Press any key to STOP the application.
echo  ========================================
echo.
start "" http://localhost:5173

:: Wait for user to press a key to stop
pause >nul

:: Cleanup — kill both server processes
echo.
echo  Shutting down servers...
taskkill /fi "WINDOWTITLE eq CheckMate-Backend*" /f >nul 2>&1
taskkill /fi "WINDOWTITLE eq CheckMate-Frontend*" /f >nul 2>&1
:: Also kill any lingering processes on those ports
for /f "tokens=5" %%p in ('netstat -aon ^| findstr :5000 ^| findstr LISTENING') do taskkill /pid %%p /f >nul 2>&1
for /f "tokens=5" %%p in ('netstat -aon ^| findstr :5173 ^| findstr LISTENING') do taskkill /pid %%p /f >nul 2>&1
echo  Servers stopped. Goodbye!
timeout /t 2 >nul
