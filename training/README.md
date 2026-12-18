# 8-Ball Strategy Self-Training & Evolution

Offline headless self-play, CMA-ES parameter evolution (Phase A), and position value network training (Phase B) for `eight_ball_auto.js`.

## Directory Layout

- `params/default.json` — Baseline 59 scoring weights & thresholds extracted from `eight_ball_auto.js`.
- `params/schema.json` — Bounds (`min`, `max`) and initial step scales (`sigma`) for CMA-ES.
- `params/best.json` — Current champion parameters (only updated when Arena win rate ≥ 55%).
- `env/eight_ball_env.cjs` — Headless Chinese 8-Ball referee & physics simulator (open/closed table, group assignment, fouls, ball-in-hand, 8-ball win/loss, solo runout drills).
- `env/worker.cjs` & `env/parallel_runner.cjs` — Multi-core `worker_threads` pool.
- `drills/generate_drills.cjs` — Generates realistic midgame runout drills (`drills/midgame_drills.json`).
- `cmaes/cmaes.cjs` & `cmaes/run_cmaes.cjs` — Phase A CMA-ES evolution + 400-game paired Arena gate.
- `arena/evaluate_arena.cjs` — Paired (mirrored-break) head-to-head Arena evaluator.
- `value_net/collect_data.cjs` — Multi-core self-play data collector (`data/selfplay_dataset.jsonl`).
- `value_net/train_value_net.py` — NumPy MLP trainer (`32 -> 48 -> 24 -> 1`) exporting pure-JSON weights (`models/value_net_candidate.json`) executable in ES5 `eight_ball_auto.js`.
- `train_loop.cjs` — End-to-end iterative Phase A + Phase B self-training loop.
- `apply_best.cjs` — Bakes `params/best.json` (and optionally `models/value_net.json`) back into `eight_ball_auto.js` for Android deployment.

## Quick Commands

```powershell
# 1. Generate 60 realistic midgame drills (multi-core)
node training/drills/generate_drills.cjs --count 60

# 2. Phase A: CMA-ES evolution on drills + 400-game Arena gate (55% threshold)
node training/cmaes/run_cmaes.cjs --gens 12 --pop 12 --drills 32 --arena-games 400 --threshold 0.55

# 3. Standalone Arena evaluation (paired mirrored breaks)
node training/arena/evaluate_arena.cjs --challenger training/params/candidate.json --champion training/params/best.json --games 400 --promote

# 4. Phase B: Collect self-play data -> train MLP value net -> Arena gate
node training/value_net/collect_data.cjs --games 200
python training/value_net/train_value_net.py --data training/data/selfplay_dataset.jsonl --out training/models/value_net_candidate.json
node training/arena/evaluate_arena.cjs --challenger training/params/best.json --challenger-model training/models/value_net_candidate.json --champion training/params/best.json --games 400

# 5. Full iterative loop (Phase A + 3 rounds of Phase B)
node training/train_loop.cjs --cma-gens 12 --cma-pop 12 --iters 3 --collect-games 200 --arena-games 400

# 6. Bake evolved champion back into eight_ball_auto.js (strict ES5)
node training/apply_best.cjs
# Or include Phase B value network:
node training/apply_best.cjs --with-model
```

## Snooker Training (`training/snooker/`)

A matching Snooker self-training suite for `snooker_auto.js` is available under `training/snooker/` (see [training/snooker/README.md](snooker/README.md)):

```powershell
node training/snooker/drills/generate_drills.cjs --count 40
node training/snooker/train_loop.cjs --cma-gens 12 --cma-pop 12 --iters 3 --collect-games 120 --arena-games 120
node training/snooker/apply_best.cjs --with-model
```
