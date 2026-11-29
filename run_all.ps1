# Simple starter script for Scorely project
# Run this script from PowerShell (Windows)
# It launches the backend (FastAPI) and the frontend (Vite) simultaneously.

# Navigate to backend, activate venv, and start FastAPI
Start-Process -FilePath "powershell" -ArgumentList "-NoExit", "-Command", "Set-Location 'D:\ai_evaluation-main\backend'; if (-not (Test-Path .\\venv)) { python -m venv venv }; .\\venv\\Scripts\\Activate.ps1; uvicorn app.main:app --host 0.0.0.0 --port 8000" -WorkingDirectory "D:\ai_evaluation-main\backend"

# Navigate to frontend and start Vite dev server (exposed on host)
Start-Process -FilePath "powershell" -ArgumentList "-NoExit", "-Command", "Set-Location 'D:\ai_evaluation-main\frontend'; npm install; npm run dev -- --host" -WorkingDirectory "D:\ai_evaluation-main\frontend"

Write-Host "Both backend and frontend have been launched in separate windows."
