'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createSnookerWorkerPool, defaultWorkerCount } = require('../env/parallel_runner.cjs');
const { runCmaesEvolution } = require('./cmaes/run_cmaes.cjs');
const { collectSelfPlayData, DEFAULT_DATA_PATH } = require('./value_net/collect_data.cjs');
const { evaluateArena } = require('./arena/evaluate_arena.cjs');

const SNOOKER_DIR = __dirname;
const TRAINING_ROOT = path.resolve(SNOOKER_DIR, '..');
const PARAMS_BEST = path.join(SNOOKER_DIR, 'params', 'best.json');
const MODELS_DIR = path.join(SNOOKER_DIR, 'models');
const MODEL_BEST = path.join(MODELS_DIR, 'value_net.json');
const MODEL_CANDIDATE = path.join(MODELS_DIR, 'value_net_candidate.json');
const TRAIN_PY = path.join(TRAINING_ROOT, 'value_net', 'train_value_net.py');
const LOOP_LOG = path.join(SNOOKER_DIR, 'logs', 'train_loop.jsonl');
const LOOP_CHECKPOINT = path.join(SNOOKER_DIR, 'logs', 'loop_checkpoint.json');
const PAUSE_FLAG_PATH = path.join(SNOOKER_DIR, 'logs', 'PAUSE');

function readJsonOptional(filePath) {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function writeJsonSafe(filePath, data) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const content = JSON.stringify(data, null, 2) + '\n';
    const tmp = `${filePath}.tmp`;
    try {
        fs.writeFileSync(tmp, content, 'utf8');
        fs.renameSync(tmp, filePath);
    } catch (err) {
        fs.writeFileSync(filePath, content, 'utf8');
    }
}

async function runTrainingLoop(options = {}) {
    const workers = options.workers || defaultWorkerCount();
    const skipPhaseA = !!options.skipPhaseA;
    const resume = !!options.resume;
    const openBreak = !!options.openBreak;
    const humanNoise = !!options.humanNoise;
    const phaseBIters = options.phaseBIters !== undefined ? options.phaseBIters : 3;
    const collectGames = options.collectGames || 120;
    const arenaGames = options.arenaGames || 120;
    const promoteThreshold = options.promoteThreshold || 0.55;
    const valueWeight = options.valueWeight || 2800;
    const valueBlend = options.valueBlend || 0.50;
    const noiseRepeats = options.noiseRepeats || 2;
    const seed = options.seed || 2026;

    const pool = createSnookerWorkerPool(workers);
    fs.mkdirSync(path.dirname(LOOP_LOG), { recursive: true });
    fs.mkdirSync(MODELS_DIR, { recursive: true });

    const loopState = (resume && readJsonOptional(LOOP_CHECKPOINT)) || {
        phaseADone: skipPhaseA,
        completedPhaseBIters: 0
    };
    if (resume && fs.existsSync(LOOP_CHECKPOINT)) {
        console.log(`[Loop] Resuming from checkpoint: phaseADone=${loopState.phaseADone}, completedPhaseBIters=${loopState.completedPhaseBIters}/${phaseBIters}`);
    }

    try {
        if (!skipPhaseA && !loopState.phaseADone) {
            console.log('\n=== Phase A: Snooker CMA-ES Parameter Evolution ===');
            const cmaRes = await runCmaesEvolution({
                pool,
                generations: options.cmaGens || 12,
                popSize: options.cmaPop || 12,
                sigma: options.cmaSigma !== undefined ? options.cmaSigma : 0.6,
                drillCount: options.drillCount || 32,
                arenaGames,
                promoteThreshold,
                humanNoise,
                noiseRepeats,
                valueModel: readJsonOptional(MODEL_BEST),
                seed,
                resume
            });
            if (cmaRes && cmaRes.paused) {
                writeJsonSafe(LOOP_CHECKPOINT, { ...loopState, updatedAt: new Date().toISOString() });
                console.log('[Loop] Paused cleanly during Phase A. Resume later with --resume.');
                return { paused: true, stage: 'phaseA' };
            }
            loopState.phaseADone = true;
            writeJsonSafe(LOOP_CHECKPOINT, { ...loopState, updatedAt: new Date().toISOString() });
        }

        const startIter = (resume ? loopState.completedPhaseBIters : 0) + 1;
        for (let iter = startIter; iter <= phaseBIters; iter++) {
            if (fs.existsSync(PAUSE_FLAG_PATH)) {
                console.log(`[Loop] PAUSE requested before Phase B iter ${iter}/${phaseBIters}. Resume later with --resume.`);
                return { paused: true, stage: 'phaseB', nextIter: iter };
            }
            console.log(`\n=== Phase B Iteration ${iter}/${phaseBIters}: Snooker Self-Play -> Value Net -> Arena ===`);
            const bestParams = readJsonOptional(PARAMS_BEST);
            const currentModel = readJsonOptional(MODEL_BEST);

            const collectInfo = await collectSelfPlayData({
                pool,
                games: collectGames,
                seedBase: seed * 1000 + iter * 5000,
                outPath: DEFAULT_DATA_PATH,
                append: true,
                openBreak,
                humanNoise,
                playerCfg: { params: bestParams, valueModel: currentModel },
                onProgress(done, total) {
                    if (done % Math.max(1, Math.floor(total / 10)) === 0 || done === total) {
                        process.stdout.write(`\r[Phase B.${iter} Collect] ${done}/${total}`);
                    }
                }
            });
            process.stdout.write('\n');
            console.log(`[Phase B.${iter}] Collected ${collectInfo.samplesAdded} samples from ${collectInfo.decisiveGames}/${collectInfo.games} games.`);

            const pyRes = spawnSync('python', [
                TRAIN_PY,
                '--data', DEFAULT_DATA_PATH,
                '--out', MODEL_CANDIDATE,
                '--value-weight', String(valueWeight),
                '--value-blend', String(valueBlend),
                '--seed', String(seed + iter)
            ], { encoding: 'utf8' });

            if (pyRes.status !== 0) {
                throw new Error(`Snooker value net training failed:\n${pyRes.stderr || pyRes.stdout}`);
            }
            console.log(`[Phase B.${iter}] Trainer output:\n${pyRes.stdout.trim()}`);
            const candidateModel = readJsonOptional(MODEL_CANDIDATE);

            console.log(`[Phase B.${iter}] Running Arena Gate (${arenaGames} same-board visits, promote >= ${(promoteThreshold * 100).toFixed(1)}%)...`);
            const arena = await evaluateArena(
                { params: bestParams, valueModel: candidateModel },
                { params: bestParams, valueModel: currentModel },
                {
                    pool,
                    games: arenaGames,
                    seedBase: seed * 2000 + iter * 1000,
                    openBreak,
                    humanNoise,
                    enforceStyleGate: true,
                    styleGateMode: humanNoise ? 'relative' : 'absolute',
                    maxFlukeDelta: 0.02,
                    maxCleanDrop: 0.04,
                    enforceFoulGate: true,
                    promoteThreshold,
                    onProgress(done, total, _idx, _res, d) {
                        if (d) {
                            console.log(`[Phase B.${iter} Arena] ${done}/${total} | 台面=${d.seed} -> ${d.outcome} (${d.reason}, ${d.score}, ${d.shots}) | 累计 ${d.w}W-${d.l}L-${d.d}D (${d.winRatePct.toFixed(1)}%)`);
                        } else if (done % Math.max(1, Math.floor(total / 10)) === 0 || done === total) {
                            process.stdout.write(`\r[Phase B.${iter} Arena] ${done}/${total}`);
                        }
                    }
                }
            );
            process.stdout.write('\n');
            console.log(`[Phase B.${iter} Arena] ${arena.challengerWins}W - ${arena.championWins}L - ${arena.draws}D (winRate=${(arena.winRate * 100).toFixed(2)}% ± ${(arena.ci95 * 100).toFixed(2)}%)`);

            if (humanNoise && arena.promoted) {
                const exactGames = Math.min(36, arenaGames);
                const exactArena = await evaluateArena(
                    { params: bestParams, valueModel: candidateModel },
                    { params: bestParams, valueModel: currentModel },
                    {
                        pool,
                        games: exactGames,
                        seedBase: seed * 2000 + iter * 1000 + 50000,
                        openBreak,
                        humanNoise: false,
                        enforceStyleGate: true,
                        styleGateMode: 'absolute',
                        enforceFoulGate: true,
                        promoteMode: 'raw',
                        promoteThreshold: 0.485
                    }
                );
                const scoreOk = exactArena.championAvgScore <= 0 || exactArena.challengerAvgScore >= exactArena.championAvgScore * 0.97;
                console.log(`[Phase B.${iter} Exact Anchor] Exact ${exactArena.totalGames}g check: ${exactArena.challengerWins}W - ${exactArena.championWins}L - ${exactArena.draws}D (winRate=${(exactArena.winRate * 100).toFixed(2)}%, avgScore=${exactArena.challengerAvgScore.toFixed(1)} vs ${exactArena.championAvgScore.toFixed(1)}, fluke=${(exactArena.challengerStyle.flukeRate * 100).toFixed(1)}%)`);
                arena.exactCheck = exactArena;
                if (!exactArena.promoted || !scoreOk) {
                    arena.promoted = false;
                    arena.promoteReason = exactArena.promoteReason === 'style-gate-rejected'
                        ? 'exact-style-rejected'
                        : 'exact-anchor-rejected';
                }
            }

            if (arena.promoted) {
                fs.copyFileSync(MODEL_CANDIDATE, MODEL_BEST);
                console.log(`[Phase B.${iter}] PROMOTED new value model -> ${MODEL_BEST}`);
            } else {
                console.log(`[Phase B.${iter}] Kept previous champion model. [reason=${arena.promoteReason}]`);
            }

            fs.appendFileSync(LOOP_LOG, JSON.stringify({
                ts: new Date().toISOString(),
                phase: 'B',
                iter,
                collect: collectInfo,
                trainerMetrics: candidateModel ? candidateModel.metrics : null,
                arena
            }) + '\n', 'utf8');

            loopState.completedPhaseBIters = iter;
            writeJsonSafe(LOOP_CHECKPOINT, { ...loopState, updatedAt: new Date().toISOString() });

            if (fs.existsSync(PAUSE_FLAG_PATH)) {
                console.log(`[Loop] PAUSED cleanly after Phase B iter ${iter}/${phaseBIters}. Resume later with --resume.`);
                return { paused: true, stage: 'phaseB', completedPhaseBIters: iter };
            }
        }
        if (fs.existsSync(LOOP_CHECKPOINT)) {
            try { fs.unlinkSync(LOOP_CHECKPOINT); } catch (ignored) {}
        }
        return { paused: false };
    } finally {
        await pool.close();
    }
}

if (require.main === module) {
    const args = process.argv.slice(2);
    const getArg = (flag, fallback) => {
        const idx = args.indexOf(flag);
        return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : fallback;
    };
    runTrainingLoop({
        workers: parseInt(getArg('--workers', String(defaultWorkerCount())), 10),
        skipPhaseA: args.includes('--skip-phase-a'),
        resume: args.includes('--resume'),
        openBreak: args.includes('--open-break'),
        humanNoise: args.includes('--human-noise'),
        cmaGens: parseInt(getArg('--cma-gens', '12'), 10),
        cmaPop: parseInt(getArg('--cma-pop', '12'), 10),
        cmaSigma: parseFloat(getArg('--cma-sigma', '0.6')),
        drillCount: parseInt(getArg('--drills', '32'), 10),
        phaseBIters: parseInt(getArg('--iters', '3'), 10),
        collectGames: parseInt(getArg('--collect-games', '120'), 10),
        arenaGames: parseInt(getArg('--arena-games', '120'), 10),
        promoteThreshold: parseFloat(getArg('--threshold', '0.55')),
        valueWeight: parseFloat(getArg('--value-weight', '2800')),
        valueBlend: parseFloat(getArg('--value-blend', '0.50')),
        noiseRepeats: parseInt(getArg('--noise-repeats', '2'), 10),
        seed: parseInt(getArg('--seed', '2026'), 10)
    }).catch((err) => {
        console.error(err);
        process.exit(1);
    });
}

module.exports = { runTrainingLoop };
