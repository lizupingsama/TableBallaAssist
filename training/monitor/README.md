# Training Monitor

Local live dashboard for the offline 8-ball self-training pipeline.

## Start

```powershell
Start-Process node -ArgumentList "training/monitor/server.cjs" -WorkingDirectory "<repo>" -WindowStyle Hidden
Start-Process node -ArgumentList "training/monitor/run_pipeline.cjs" -WorkingDirectory "<repo>" -WindowStyle Hidden
```

Open <http://127.0.0.1:4173>.

The dashboard polls `training/logs/training_status.json` every two seconds. The
pipeline wrapper runs the requested 40-drill generation followed by the complete
12-generation Phase A and three-round Phase B training loop.
