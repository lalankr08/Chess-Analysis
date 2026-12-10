$ErrorActionPreference = "Stop"

$backend = Start-Process -FilePath "uv" -ArgumentList "run", "uvicorn", "server:app", "--reload", "--port", "8000" -PassThru -NoNewWindow
try {
    Push-Location "$PSScriptRoot\web"
    npm run dev
} finally {
    Pop-Location
    if ($backend -and -not $backend.HasExited) {
        Stop-Process -Id $backend.Id -Force -ErrorAction SilentlyContinue
    }
}
