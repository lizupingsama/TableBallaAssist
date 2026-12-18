# Snooker Strategy Self-Training & Evolution

Offline headless self-play, CMA-ES parameter evolution (Phase A), and position value network training (Phase B) for `snooker_auto.js`.

## Directory Layout

- `params/default.json` — Baseline 58 scoring weights & thresholds extracted from `snooker_auto.js`.
- `params/schema.json` — Bounds (`min`, `max`) and initial step scales (`sigma`) for CMA-ES (56 tunable weights).
- `params/best.json` — Current champion parameters (only updated when Arena win rate ≥ 55% and style/foul gates pass).
- `../env/snooker_env.cjs` — Headless Snooker referee & physics simulator (`createSnookerHeadlessEngine`: 15 reds + 6 colors, D-zone placement, respot colors, fouls, re-spotted black, solo break-building & safety drills).
- `../env/snooker_worker.cjs` & `../env/parallel_runner.cjs` — Multi-core Snooker `worker_threads` pool (`createSnookerWorkerPool`).
- `drills/generate_drills.cjs` — Generates stratified Snooker drills (`redBlack`, `cluster`, `endgame`, `safety` -> `drills/snooker_drills.json`).
- `drills/import_live_drills.cjs` — Imports failed mobile Snooker runouts exported from the in-game drill recorder (`drills/live_drills.json`).
- `cmaes/run_cmaes.cjs` — Phase A CMA-ES evolution + same-board single-visit Snooker Arena gate.
- `arena/evaluate_arena.cjs` — Same-board single-visit ("上手") break-off evaluator (challenger vs champion play independently from identical layouts; higher net break score wins).
- `value_net/collect_data.cjs` — Multi-core Snooker self-play data collector (`data/selfplay_dataset.jsonl`).
- `../value_net/train_value_net.py` — Shared NumPy MLP trainer (`32 -> 48 -> 24 -> 1`) exporting pure-JSON weights (`models/value_net_candidate.json`) executable in ES5 `snooker_auto.js`.
- `train_loop.cjs` — End-to-end iterative Phase A + Phase B Snooker self-training loop.
- `apply_best.cjs` — Bakes `params/best.json` (and optionally `models/value_net.json`) back into `snooker_auto.js` for Android deployment.
- `audit_human_style.cjs` — Multi-core style & break audit (clean direct/plant/bank %, fluke %, safety smash %, avg max break, 50+/100+ breaks).
- `control.cjs` — Pause / resume / status helper for Snooker training checkpoints.
- `monitor/run_pipeline.cjs` — Full pipeline wrapper reporting to `logs/training_status.json` for `training/monitor/server.cjs` (mode `snooker`).

## Quick Commands

```powershell
# 1. Generate 40 stratified Snooker drills (multi-core)
node training/snooker/drills/generate_drills.cjs --count 40

# 2. Phase A: CMA-ES evolution on drills + 120-frame Arena gate (55% threshold)
node training/snooker/cmaes/run_cmaes.cjs --gens 12 --pop 12 --drills 32 --arena-games 120 --threshold 0.55

# 3. Standalone Arena evaluation (same-board single-visit break-off scoring)
node training/snooker/arena/evaluate_arena.cjs --challenger training/snooker/params/candidate.json --champion training/snooker/params/best.json --games 60 --promote

# 4. Phase B: Collect self-play data -> train MLP value net -> Arena gate
node training/snooker/value_net/collect_data.cjs --games 120
python training/value_net/train_value_net.py --data training/snooker/data/selfplay_dataset.jsonl --out training/snooker/models/value_net_candidate.json
node training/snooker/arena/evaluate_arena.cjs --challenger training/snooker/params/best.json --challenger-model training/snooker/models/value_net_candidate.json --champion training/snooker/params/best.json --games 120

# 5. Full iterative loop (Phase A + 3 rounds of Phase B)
node training/snooker/train_loop.cjs --cma-gens 12 --cma-pop 12 --iters 3 --collect-games 120 --arena-games 120

# 6. Live Monitor Dashboard + Snooker Pipeline
Start-Process node -ArgumentList "training/monitor/server.cjs --snooker" -WorkingDirectory "<repo>" -WindowStyle Hidden
Start-Process node -ArgumentList "training/snooker/monitor/run_pipeline.cjs" -WorkingDirectory "<repo>" -WindowStyle Hidden

# 7. Bake evolved champion back into snooker_auto.js (strict ES5)
node training/snooker/apply_best.cjs
# Or include Phase B value network:
node training/snooker/apply_best.cjs --with-model
```
