<#
.SYNOPSIS
    Starts SalonAI ngrok tunnel, updates BACKEND_URL in .env, syncs all salon AI assistants to Vapi,
    and starts backend + frontend if they are not already running.
#>
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

function Find-Ngrok {
    $cmd = Get-Command ngrok -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $candidates = @(
        "$env:USERPROFILE\Downloads\ngrok.exe",
        "$env:LOCALAPPDATA\ngrok\ngrok.exe",
        "$env:ProgramFiles\ngrok\ngrok.exe"
    )
    foreach ($c in $candidates) {
        if (Test-Path $c) { return $c }
    }
    return $null
}

$ngrokBin = Find-Ngrok
if (-not $ngrokBin) {
    Write-Warning "ngrok.exe not found in PATH or Downloads. Please install ngrok and run 'ngrok http 8000'."
} else {
    $existingTunnel = $null
    try {
        $resp = Invoke-RestMethod -Uri "http://127.0.0.1:4040/api/tunnels" -TimeoutSec 2
        $existingTunnel = ($resp.tunnels | Where-Object { $_.public_url -like "https://*" } | Select-Object -First 1).public_url
    } catch {}

    if (-not $existingTunnel) {
        Write-Host "Starting ngrok tunnel for port 8000..." -ForegroundColor Cyan
        Start-Process -FilePath $ngrokBin -ArgumentList "http", "8000" -WindowStyle Minimized
        for ($i = 0; $i -lt 20; $i++) {
            Start-Sleep -Milliseconds 500
            try {
                $resp = Invoke-RestMethod -Uri "http://127.0.0.1:4040/api/tunnels" -TimeoutSec 2
                $existingTunnel = ($resp.tunnels | Where-Object { $_.public_url -like "https://*" } | Select-Object -First 1).public_url
                if ($existingTunnel) { break }
            } catch {}
        }
    }

    if ($existingTunnel) {
        Write-Host "Live ngrok URL: $existingTunnel" -ForegroundColor Green
        $env:PYTHONPATH = "$Root\backend"
        & "$Root\backend\venv\Scripts\python.exe" -c "
import asyncio
from app.core.database import AsyncSessionLocal
from app.voice.tunnel_sync import update_backend_url, sync_salons_to_vapi

async def main():
    update_backend_url('$existingTunnel')
    async with AsyncSessionLocal() as db:
        res = await sync_salons_to_vapi(db, include_drafts=True)
        await db.commit()
        print('Synced:', res)

asyncio.run(main())
"
    } else {
        Write-Warning "Timed out waiting for ngrok tunnel API at http://127.0.0.1:4040"
    }
}

$port8000 = Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue
if (-not $port8000) {
    Write-Host "Starting FastAPI backend on port 8000..." -ForegroundColor Cyan
    Start-Process -FilePath "$Root\backend\venv\Scripts\uvicorn.exe" -ArgumentList "app.main:app", "--reload", "--port", "8000" -WorkingDirectory "$Root\backend"
}

$port5173 = Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue
if (-not $port5173) {
    Write-Host "Starting Vite frontend on port 5173..." -ForegroundColor Cyan
    Start-Process -FilePath "npm.cmd" -ArgumentList "run", "dev" -WorkingDirectory "$Root\frontend"
}

Write-Host "SalonAI is ready! Frontend: http://localhost:5173 | Backend: http://localhost:8000" -ForegroundColor Green
