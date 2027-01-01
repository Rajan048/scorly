# Simple local development starter for Scorely.
# Starts FastAPI AI, Node primary business API, and Vite frontend.

Start-Process -FilePath "powershell" -ArgumentList "-NoExit", "-Command", "Set-Location 'D:\ai_evaluation-main\backend'; if (-not (Test-Path .\venv)) { python -m venv venv }; .\venv\Scripts\Activate.ps1; uvicorn app.main:app --host 127.0.0.1 --port 8000" -WorkingDirectory "D:\ai_evaluation-main\backend"

Start-Process -FilePath "powershell" -ArgumentList "-NoExit", "-Command", "Set-Location 'D:\ai_evaluation-main\backend-node'; npm install; npm run dev" -WorkingDirectory "D:\ai_evaluation-main\backend-node"

Start-Process -FilePath "powershell" -ArgumentList "-NoExit", "-Command", "Set-Location 'D:\ai_evaluation-main\frontend'; npm install; npm run dev -- --host" -WorkingDirectory "D:\ai_evaluation-main\frontend"

Write-Host "FastAPI (8000), Node API (8001), and Vite frontend have been launched."
